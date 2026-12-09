import { ORPCError } from '@orpc/server'
import { assertWholeSlice, levelOver } from '#core/auth/scope'
import { reportFile, reportSheet } from '#core/excel/report'
import { readSheetGrid } from '#core/excel/workbook'
import { prisma, type ActorId, type DbClient, type PayrollComparisonFigure, type SalaryComponentKind } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { deleteFile, readStoredFile, saveFile } from '#core/storage/file-storage'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { salaryComponentsService } from '#modules/organization'
import { fromPaise, toPaise } from '#shared/utils/money'
import { amountOf, cellText, daysOf, isNameHeading, isNumberHeading, numberMatcher, plainHeading, sameName } from '#shared/utils/sheets'
import * as payslipsRepository from '../payslips/payslips.repository.js'
import * as peopleService from '../people/people.service.js'
import * as registerRepository from '../register/register.repository.js'
import * as comparisonRepository from './comparison.repository.js'
import { MAX_REGISTER_ROWS, type CompareInput, type CompareUse, type ExplainInput, type ReadInput, type SavedInput } from './comparison.schema.js'

// The cut-over's register comparison (the user, 2026-12-08). Before this system pays anyone, a month is worked out here
// as a DRAFT (a practice month is never approved - the user, 2026-12-08) and compared with the old payroll's salary
// register of the same month: one row per employee with the days, each earning, the gross, each deduction and the net.
// - The register is read as it is, by column position; HR says what each column is. Every column with values needs a
//   use, or "not used"; nothing of its layout, no tolerance and no list of causes is written here (the old project's
//   were - they are not carried over).
// - A register row is matched to a person OF THE RUN by the employee number as written (the run's own copy of the code,
//   or the person's code today), else with the leading zeros apart when exactly one person of the run fits AND the name
//   agrees (shared/utils/sheets.ts - the same rule as the opening salaries). A number that matches nobody of the run
//   reads "not in this pay run" - nobody outside the run is looked up.
// - For each matched person every figure the register gives is set against the run's own lines: each component (the
//   arrears of earlier months added in), the gross (the earnings), the total deductions, the net, the paid and unpaid
//   days. Money differs beyond the tolerance HR types for this comparison (0 = to the paisa); days differ at all. A
//   figure the run has not worked out - someone whose pay is held has no deductions and no net - is a difference of its
//   own, never a zero. A deduction the register writes with a minus sign is read without it.
// - Never silently: people only in the register, people only in the run, rows to correct, and the components the run
//   paid that the register has no column for are all listed.
// Comparing stores nothing. KEEPING a comparison (approved by the user 2026-12-09 - PayrollComparison and its items):
// - HR saves what a comparison found, with the register file itself (file storage - the evidence, and what it holds is
//   everyone's salary: opened only with Payroll and Salary View over the whole company). The run's current comparison is
//   replaced in place each time it is saved again until it is signed off; a signed-off one is never changed and
//   saving again makes a new one. Either way the reasons already given stay on the differences that are still the same
//   (the same person, figure and two values).
// - Each kept difference gets HR's reason, one at a time or many at once; it is sent for sign-off only when every row
//   has one, through the one approval service (kind REGISTER_COMPARISON, feature PAYROLL, about the whole company -
//   role steps with Payroll and Salary View, the sender never approves, no chain = refused). While it waits nothing in
//   it changes; rejected or withdrawn it can be explained, compared and sent again.
// - A practice run stays a draft, so its pay can be worked out again: the kept comparison is then OUTDATED (the run's
//   `computedAt` is no longer the one it compared) - shown, never stored. An outdated one cannot be sent or approved;
//   a signed-off one stays as the record and a fresh comparison is saved and signed off (the user, 2026-12-09).
// Keeping, explaining and sending need Payroll Edit over the whole company as well.
// Salary figures throughout: the run inside the viewer's whole-company Payroll scope, and Salary View over the company.

const bad = (message: string) => new ORPCError('BAD_REQUEST', { message })
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const STAMP = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const USE_NAME: Record<CompareUse, string> = { EMPLOYEE_CODE: 'employee number', EMPLOYEE_NAME: 'employee name', PAID_DAYS: 'paid days', UNPAID_DAYS: 'unpaid days', COMPONENT: 'salary component', GROSS: 'gross', TOTAL_DEDUCTIONS: 'total deductions', NET_PAY: 'net pay', IGNORE: 'not used' }
const TOTAL_LABEL = { PAID_DAYS: 'Paid days', UNPAID_DAYS: 'Unpaid days', GROSS: 'Gross (earnings)', TOTAL_DEDUCTIONS: 'Total deductions', NET_PAY: 'Net pay' } as const
type TotalUse = keyof typeof TOTAL_LABEL
const KIND_NAME: Record<SalaryComponentKind, string> = { EARNING: 'earning', DEDUCTION: 'deduction', EMPLOYER_CONTRIBUTION: 'paid by the employer' }

export const STATUS_NAME = { DIFFERENT: 'Differs', NOT_IN_RUN: 'Not in this pay run', NOT_IN_REGISTER: 'Not in the register', TO_CORRECT: 'To correct', SAME: 'The same' } as const
export type Status = keyof typeof STATUS_NAME

// --- Pure rules (unit tested) ---

// One figure of one person on both sides: money in paise, days as they are; null = not given (register) / not worked out (run)
export type Figure = { key: string; label: string; unit: 'MONEY' | 'DAYS'; register: number | null; run: number | null }

// What differs: a figure the register gives against the run's - money beyond the tolerance, days at all; a figure the
// run has not worked out is a difference of its own (`difference` null), never a zero
export type Difference = Figure & { difference: number | null }
export function differencesOf(figures: Figure[], tolerancePaise: number): Difference[] {
  const differences: Difference[] = []
  for (const figure of figures) {
    if (figure.register === null) continue
    if (figure.run === null) differences.push({ ...figure, difference: null })
    else {
      const difference = figure.run - figure.register
      if (figure.unit === 'DAYS' ? difference !== 0 : Math.abs(difference) > tolerancePaise) differences.push({ ...figure, difference })
    }
  }
  return differences
}

// What a column probably is, from its heading and what is in it - for HR to confirm or change. A component only by
// exactly its name; the totals and days by the plain words registers use; a column of text, or an empty one, not used.
export function suggestUse(heading: string, column: { filled: number; numeric: number }, components: { id: number; name: string }[]): { use: CompareUse; salaryComponentId?: number } | null {
  const plain = plainHeading(heading)
  if (isNumberHeading(heading)) return { use: 'EMPLOYEE_CODE' }
  if (isNameHeading(heading) && column.filled > 0 && column.numeric === 0) return { use: 'EMPLOYEE_NAME' }
  if (column.numeric > 0) {
    const component = components.filter((c) => plainHeading(c.name) === plain)
    if (component.length === 1) return { use: 'COMPONENT', salaryComponentId: component[0]!.id }
    if (/^(paid|payable|pay) days$/.test(plain)) return { use: 'PAID_DAYS' }
    if (/^(lop|lwp|unpaid|loss of pay)( days)?$/.test(plain)) return { use: 'UNPAID_DAYS' }
    if (/^(gross|gross pay|gross salary|gross earnings|total earnings)$/.test(plain)) return { use: 'GROSS' }
    if (/^total deductions?$/.test(plain)) return { use: 'TOTAL_DEDUCTIONS' }
    if (/^(net|net pay|net salary|net payable|net amount)$/.test(plain)) return { use: 'NET_PAY' }
    return null
  }
  return { use: 'IGNORE' }
}

// --- Reading the register ---

async function gridOf(file: File, sheet: string | undefined) {
  try {
    return await readSheetGrid(new Uint8Array(await file.arrayBuffer()), sheet)
  } catch (error) {
    throw bad(error instanceof Error ? error.message : 'The file cannot be read')
  }
}
type Grid = Awaited<ReturnType<typeof gridOf>>

function columnsOf(grid: Grid) {
  const width = Math.max(grid.headings.length, ...grid.rows.map((row) => row.cells.length))
  return Array.from({ length: width }, (_, index) => {
    const cells = grid.rows.map((row) => row.cells[index] ?? null).filter((cell) => cell !== null)
    return { index, heading: grid.headings[index] || `Column ${index + 1}`, filled: cells.length, numeric: cells.filter((cell) => typeof cell === 'number').length }
  })
}

// The run as the viewer may compare it: found in whole-company Payroll scope (else NOT_FOUND), with Salary View over the
// company (the comparison is all amounts), and its pay worked out
async function runToCompare(viewer: CurrentUser, runId: number) {
  const run = await peopleService.runFor(viewer, runId)
  if (!peopleService.seesSalaries(viewer, run.company.id)) throw new ORPCError('FORBIDDEN', { message: 'The comparison shows salaries - it needs Salary View covering the whole company as well as Payroll' })
  if (!run.computedAt) throw bad('Work out the pay first - the register is compared with it')
  return run
}

// The register's columns with what each probably is - nobody is looked up
export async function read(viewer: CurrentUser, input: ReadInput) {
  const run = await runToCompare(viewer, input.runId)
  const grid = await gridOf(input.file, input.sheet)
  const components = await salaryComponentsService.listSalaryComponents(true)
  return {
    run: { id: run.id, payMonth: run.payMonth, company: run.company, status: run.status },
    sheets: grid.sheets,
    sheet: grid.sheet,
    headingRow: grid.headingRow,
    rows: grid.rows.length,
    columns: columnsOf(grid).map((column) => ({ ...column, suggested: suggestUse(column.heading, column, components) })),
    components: components.map((c) => ({ id: c.id, name: c.name, kind: c.kind, isActive: c.isActive })),
    maxRows: MAX_REGISTER_ROWS,
  }
}

// --- Comparing ---

function columnProblems(grid: Grid, columns: CompareInput['columns'], components: Map<number, { name: string }>) {
  const problems: string[] = []
  const all = columnsOf(grid)
  const headingOf = (index: number) => all[index]?.heading ?? `Column ${index + 1}`
  const count = (use: CompareUse) => columns.filter((c) => c.use === use).length
  if (columns.some((c) => c.index >= all.length)) problems.push('A chosen column is not in this sheet - read the file again')
  if (new Set(columns.map((c) => c.index)).size !== columns.length) problems.push('A column is given two uses')
  if (count('EMPLOYEE_CODE') !== 1) problems.push('Choose exactly one column as the employee number')
  for (const use of ['EMPLOYEE_NAME', 'PAID_DAYS', 'UNPAID_DAYS', 'GROSS', 'TOTAL_DEDUCTIONS', 'NET_PAY'] as const) if (count(use) > 1) problems.push(`Only one column can be the ${USE_NAME[use]}`)
  if (!columns.some((c) => c.use !== 'EMPLOYEE_CODE' && c.use !== 'EMPLOYEE_NAME' && c.use !== 'IGNORE')) problems.push('Choose at least one column to compare - a salary component, the gross, the deductions, the net or the days')
  const seen = new Set<number>()
  for (const c of columns.filter((x) => x.use === 'COMPONENT')) {
    const component = components.get(c.salaryComponentId!)
    if (!component) problems.push(`"${headingOf(c.index)}": no such salary component`)
    else if (seen.has(c.salaryComponentId!)) problems.push(`Two columns are set to ${component.name} - a component has one column`)
    seen.add(c.salaryComponentId!)
  }
  const used = new Set(columns.map((c) => c.index))
  for (const column of all) if (column.filled > 0 && !used.has(column.index)) problems.push(`"${column.heading}" has values in ${column.filled} ${column.filled === 1 ? 'row' : 'rows'} and no use - say what it is, or mark it "Not used"`)
  return problems
}

type Item = { rowNumber: number | null; typed: string; employeeId: number | null; employee: { employeeCode: string; name: string } | null; status: Status; notes: string[]; differences: Difference[]; byNumber: boolean }

async function work(viewer: CurrentUser, input: CompareInput) {
  const run = await runToCompare(viewer, input.runId)
  const grid = await gridOf(input.file, input.sheet)
  if (!grid.rows.length) throw bad('The sheet has no rows below its headings')
  if (grid.rows.length > MAX_REGISTER_ROWS) throw bad(`Compare at most ${MAX_REGISTER_ROWS} rows per file - this sheet has ${grid.rows.length}`)
  const components = new Map((await salaryComponentsService.listSalaryComponents(true)).map((c) => [c.id, c]))
  const tolerancePaise = toPaise(input.tolerance)
  const empty = { run, grid, tolerance: input.tolerance, items: [] as Item[], measures: [] as Measure[], runOnly: [] as RunOnly[], signRead: 0, inRun: 0 }
  const fileProblems = columnProblems(grid, input.columns, components)
  if (fileProblems.length) return { ...empty, fileProblems }

  // --- the run's side: each person's days and worked-out lines ---
  const [runPeople, rawLines, days] = [await registerRepository.listPeople(run.id), await payslipsRepository.listLines(run.id, undefined), await peopleService.dayTotalsOf(run.id)]
  const lines = peopleService.classifiedLines(rawLines)
  const person = await employeesService.lookupPeople(runPeople.map((p) => p.employeeId))
  const ofPerson = new Map<number, { byComponent: Map<number, number>; earned: number; deducted: number; workedOut: boolean }>()
  for (const line of lines) {
    const mine = ofPerson.get(line.personId) ?? ofPerson.set(line.personId, { byComponent: new Map(), earned: 0, deducted: 0, workedOut: false }).get(line.personId)!
    const paise = toPaise(line.amount)
    mine.byComponent.set(line.component.id, (mine.byComponent.get(line.component.id) ?? 0) + paise)
    if (line.component.kind === 'EARNING') [mine.earned, mine.workedOut] = [mine.earned + paise, true]
    if (line.component.kind === 'DEDUCTION') mine.deducted += paise
  }
  const candidates = runPeople.map((p) => ({ ...p, name: person(p.employeeId)?.name ?? '', codeToday: person(p.employeeId)?.employeeCode ?? p.employeeCode }))
  const whom = numberMatcher(candidates, candidates.filter((p) => p.codeToday !== p.employeeCode).map((p) => ({ employeeCode: p.codeToday, person: p })))

  // --- the register's side ---
  const at = (use: CompareUse) => input.columns.find((c) => c.use === use)?.index
  const [codeAt, nameAt] = [at('EMPLOYEE_CODE')!, at('EMPLOYEE_NAME')]
  const totalAt = { PAID_DAYS: at('PAID_DAYS'), UNPAID_DAYS: at('UNPAID_DAYS'), GROSS: at('GROSS'), TOTAL_DEDUCTIONS: at('TOTAL_DEDUCTIONS'), NET_PAY: at('NET_PAY') }
  const componentColumns = input.columns.filter((c) => c.use === 'COMPONENT').map((c) => ({ index: c.index, component: components.get(c.salaryComponentId!)! }))
  const matches = grid.rows.map((row) => ({ row, typed: cellText(row.cells[codeAt]), match: whom(cellText(row.cells[codeAt])) }))
  const byNumber = matches.filter((m) => m.match.found && m.match.byNumber).length
  if (byNumber && nameAt === undefined) {
    return { ...empty, fileProblems: [`${byNumber} employee ${byNumber === 1 ? 'number is' : 'numbers are'} found only with the leading zeros apart - choose the "Employee name" column, so that each is confirmed by the name`] }
  }
  const rowsOf = new Map<number, number[]>()
  for (const m of matches) if (m.match.found) rowsOf.set(m.match.found.id, [...(rowsOf.get(m.match.found.id) ?? []), m.row.rowNumber])

  let signRead = 0
  const totals = new Map<string, { key: string; label: string; unit: 'MONEY' | 'DAYS'; register: number; run: number; people: number }>()
  const items: Item[] = []
  for (const { row, typed, match } of matches) {
    const item: Item = { rowNumber: row.rowNumber, typed, employeeId: null, employee: null, status: 'NOT_IN_RUN', notes: [], differences: [], byNumber: false }
    items.push(item)
    if (!typed) {
      Object.assign(item, { status: 'TO_CORRECT' as const, notes: ['No employee number in this row (a total row is marked so too)'] })
      continue
    }
    if (!match.found) {
      if (match.several) Object.assign(item, { status: 'TO_CORRECT' as const, notes: ['More than one person of the run has this number with its zeros apart - write the full employee code'] })
      else item.notes.push('Nobody of this pay run has this number')
      continue
    }
    const found = match.found
    Object.assign(item, { employeeId: found.employeeId, employee: { employeeCode: found.codeToday, name: found.name }, byNumber: match.byNumber })
    const toCorrect = (note: string) => Object.assign(item, { status: 'TO_CORRECT' as const }).notes.push(note)
    if (rowsOf.get(found.id)!.length > 1) toCorrect(`The same person is in rows ${rowsOf.get(found.id)!.join(' and ')}`)
    else if (match.byNumber && !sameName(cellText(row.cells[nameAt!]), found.name)) toCorrect(`Found as ${found.codeToday} only with the zeros apart, and the name in the register is not the name on record - write the full employee code if this is the same person`)
    // (`toCorrect` above may have marked the row)
    if ((item.status as Status) === 'TO_CORRECT') continue

    // every figure the register gives, against the run's
    const mine = ofPerson.get(found.id)
    const held = found.heldFor.length > 0
    const workedOut = !!mine?.workedOut
    const figures: Figure[] = []
    const money = (cell: Parameters<typeof amountOf>[0], withoutSign: boolean, what: string) => {
      const amount = amountOf(cell, true)
      if ('problem' in amount) return void toCorrect(`${what} ${amount.problem}`)
      if (cell === null) return null
      if (withoutSign && amount.paise < 0) signRead++
      return withoutSign ? Math.abs(amount.paise) : amount.paise
    }
    for (const column of componentColumns) {
      const kind = column.component.kind
      const register = money(row.cells[column.index] ?? null, kind === 'DEDUCTION', column.component.name)
      if (register === undefined) continue
      // (a person whose pay is held has earnings only: their deductions and employer's share are not worked out)
      const run = !workedOut || (held && kind !== 'EARNING') ? null : (mine!.byComponent.get(column.component.id) ?? 0)
      figures.push({ key: `c:${column.component.id}`, label: column.component.name, unit: 'MONEY', register: register ?? 0, run })
    }
    const runTotal: Record<TotalUse, number | null> = {
      PAID_DAYS: days.get(found.id)?.paidDays ?? null,
      UNPAID_DAYS: days.get(found.id)?.unpaidDays ?? null,
      GROSS: workedOut ? mine!.earned : null,
      TOTAL_DEDUCTIONS: workedOut && !held ? mine!.deducted : null,
      NET_PAY: workedOut && !held ? mine!.earned - mine!.deducted : null,
    }
    for (const use of Object.keys(TOTAL_LABEL) as TotalUse[]) {
      const index = totalAt[use]
      if (index === undefined) continue
      const cell = row.cells[index] ?? null
      if (use === 'PAID_DAYS' || use === 'UNPAID_DAYS') {
        const given = daysOf(cell)
        if ('problem' in given) toCorrect(`${TOTAL_LABEL[use]}: ${given.problem}`)
        else figures.push({ key: use, label: TOTAL_LABEL[use], unit: 'DAYS', register: given.days, run: runTotal[use] })
      } else {
        const register = money(cell, use === 'TOTAL_DEDUCTIONS', TOTAL_LABEL[use])
        if (register !== undefined) figures.push({ key: use, label: TOTAL_LABEL[use], unit: 'MONEY', register, run: runTotal[use] })
      }
    }
    // (`toCorrect` above may have marked the row)
    if ((item.status as Status) === 'TO_CORRECT') continue
    item.differences = differencesOf(figures, tolerancePaise)
    item.status = item.differences.length ? 'DIFFERENT' : 'SAME'
    if (held) item.notes.push('Their pay is held in the run - deductions and net are not worked out')
    else if (!workedOut) item.notes.push('Their pay is not worked out in the run')
    for (const figure of figures) {
      if (figure.register === null) continue
      const total = totals.get(figure.key) ?? totals.set(figure.key, { key: figure.key, label: figure.label, unit: figure.unit, register: 0, run: 0, people: 0 }).get(figure.key)!
      // (both sides only where the run has a figure - the others are counted as differing people)
      if (figure.run !== null) [total.register, total.run] = [total.register + figure.register, total.run + figure.run]
      if (item.differences.some((d) => d.key === figure.key)) total.people++
    }
  }
  // the people of the run the register does not have
  for (const p of candidates) {
    if (rowsOf.has(p.id)) continue
    items.push({ rowNumber: null, typed: p.employeeCode, employeeId: p.employeeId, employee: { employeeCode: p.codeToday, name: p.name }, status: 'NOT_IN_REGISTER', notes: [p.heldFor.length ? 'In the run with their pay held' : 'In the run, not in the register'], differences: [], byNumber: false })
  }
  // what the run paid that the register has no column for - it explains a gross or net that differs
  const mapped = new Set(componentColumns.map((c) => c.component.id))
  const onlyOf = new Map<number, RunOnly>()
  for (const line of lines) {
    if (mapped.has(line.component.id) || line.amount === 0) continue
    const only = onlyOf.get(line.component.id) ?? onlyOf.set(line.component.id, { component: line.component.name, kind: KIND_NAME[line.component.kind], people: 0, total: 0, seen: new Set<number>() }).get(line.component.id)!
    only.total += toPaise(line.amount)
    only.seen.add(line.personId)
    only.people = only.seen.size
  }
  const measures: Measure[] = [...totals.values()].map((t) => ({ ...t, difference: t.run - t.register }))
  return { ...empty, fileProblems, items, measures, runOnly: [...onlyOf.values()], signRead, inRun: candidates.length }
}
type Measure = { key: string; label: string; unit: 'MONEY' | 'DAYS'; register: number; run: number; difference: number; people: number }
type RunOnly = { component: string; kind: string; people: number; total: number; seen: Set<number> }
type Done = Awaited<ReturnType<typeof work>>

// a figure as shown: money in rupees, days as they are
const shown = (unit: 'MONEY' | 'DAYS', value: number | null) => (value === null ? null : unit === 'MONEY' ? fromPaise(value) : value)
const differenceShown = (d: Difference) => ({ label: d.label, unit: d.unit, register: shown(d.unit, d.register), run: shown(d.unit, d.run), difference: shown(d.unit, d.difference) })
const ORDER: Status[] = ['TO_CORRECT', 'DIFFERENT', 'NOT_IN_RUN', 'NOT_IN_REGISTER', 'SAME']
// the biggest difference of a person, for the order of the list
const weight = (item: Item) => Math.max(0, ...item.differences.map((d) => (d.unit === 'MONEY' ? Math.abs(d.difference ?? Infinity) : 0)))
const sorted = (items: Item[]) => [...items].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || weight(b) - weight(a) || (a.rowNumber ?? Infinity) - (b.rowNumber ?? Infinity))
const LISTED = 500

function summaryOf(done: Done) {
  const count = (status: Status) => done.items.filter((item) => item.status === status).length
  return {
    run: { id: done.run.id, payMonth: done.run.payMonth, company: done.run.company, status: done.run.status, computedAt: done.run.computedAt },
    sheet: done.grid.sheet,
    rows: done.grid.rows.length,
    fileProblems: done.fileProblems,
    tolerance: done.tolerance,
    people: { inRegister: done.grid.rows.length, inRun: done.inRun, compared: count('SAME') + count('DIFFERENT'), same: count('SAME'), different: count('DIFFERENT'), notInRun: count('NOT_IN_RUN'), notInRegister: count('NOT_IN_REGISTER'), toCorrect: count('TO_CORRECT') },
    // how many numbers were found with their leading zeros apart (each confirmed by the name), and how many deduction
    // amounts the register writes with a minus sign (read without it)
    matchedByNumber: done.items.filter((item) => item.byNumber && item.status !== 'TO_CORRECT').length,
    signRead: done.signRead,
    measures: done.measures.map((m) => ({ key: m.key, label: m.label, unit: m.unit, register: shown(m.unit, m.register)!, run: shown(m.unit, m.run)!, difference: shown(m.unit, m.difference)!, people: m.people })),
    runOnly: done.runOnly.map(({ seen: _seen, ...only }) => ({ ...only, total: fromPaise(only.total) })),
  }
}

// Compares the register with the run: the figures that differ, measure by measure, and the people to look at (up to
// 500 - everyone is in the Excel)
export async function compare(viewer: CurrentUser, input: CompareInput) {
  const done = await work(viewer, input)
  const listed = sorted(done.items.filter((item) => item.status !== 'SAME'))
  return {
    ...summaryOf(done),
    items: listed.slice(0, LISTED).map((item) => ({ rowNumber: item.rowNumber, typed: item.typed, employee: item.employee, status: item.status, notes: item.notes, differences: item.differences.map(differenceShown) })),
    itemsLeftOut: Math.max(0, listed.length - LISTED),
  }
}

// Every difference as Excel: a row per person and figure that differs, everyone of the register and of the run with
// where they stand, the totals measure by measure, and what the run paid that the register has no column for
export async function report(viewer: CurrentUser, input: CompareInput) {
  const done = await work(viewer, input)
  if (done.fileProblems.length) throw bad(`Say what the columns are first: ${done.fileProblems.join('; ')}`)
  const summary = summaryOf(done)
  const final = done.run.status === 'FINALISED'
  const draft = final ? '' : 'DRAFT '
  const month = MONTH.format(done.run.payMonth)
  const everyone = sorted(done.items)
  const rows = everyone.flatMap((item) => item.differences.map((d) => ({ item, ...differenceShown(d) })))
  return reportFile(
    [
      reportSheet(`${draft}Differences`, rows, [
        { header: 'Employee code', text: true, width: 14, value: (r) => r.item.employee?.employeeCode ?? '' },
        { header: 'Name', width: 26, value: (r) => r.item.employee?.name ?? '' },
        { header: 'Row in the register', width: 10, value: (r) => r.item.rowNumber },
        { header: 'Figure', width: 30, value: (r) => r.label },
        { header: 'In the register', width: 14, value: (r) => r.register },
        { header: 'In this run', width: 14, value: (r) => r.run },
        { header: 'Difference (run less register)', width: 16, value: (r) => r.difference },
        { header: 'Note', width: 44, value: (r) => (r.run === null ? 'Not worked out in the run' : r.item.notes.join('\n')) },
      ]),
      reportSheet(`${draft}People`, everyone, [
        { header: 'Employee code', text: true, width: 14, value: (i) => i.employee?.employeeCode ?? '' },
        { header: 'Name', width: 26, value: (i) => i.employee?.name ?? '' },
        { header: 'Number in the register', text: true, width: 16, value: (i) => (i.rowNumber === null ? '' : i.typed) },
        { header: 'Row in the register', width: 10, value: (i) => i.rowNumber },
        { header: 'Number found', width: 20, value: (i) => (!i.employee || i.rowNumber === null ? '' : i.byNumber ? 'With the zeros apart' : 'As written') },
        { header: 'Where it stands', width: 20, value: (i) => STATUS_NAME[i.status] },
        { header: 'Figures that differ', width: 10, value: (i) => i.differences.length || null },
        { header: 'Note', width: 60, value: (i) => i.notes.join('\n') },
      ]),
      reportSheet(`${draft}Totals`, summary.measures, [
        { header: 'Figure', width: 30, value: (m) => m.label },
        { header: 'In the register', width: 16, value: (m) => m.register },
        { header: 'In this run', width: 16, value: (m) => m.run },
        { header: 'Difference (run less register)', width: 16, value: (m) => m.difference },
        { header: 'People who differ', width: 10, value: (m) => m.people },
      ]),
      reportSheet(`${draft}In the run only`, summary.runOnly, [
        { header: 'Component', width: 34, value: (o) => o.component },
        { header: 'Kind', width: 22, value: (o) => o.kind },
        { header: 'People', width: 9, value: (o) => o.people },
        { header: 'Total in the run', width: 16, value: (o) => o.total },
      ]),
    ],
    {
      title: `${final ? '' : 'DRAFT - not final · '}Register comparison · ${done.run.company.code} · ${month}`,
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: `The old payroll's salary register of the month set against what this pay run worked out - each person the register and the run both have, figure by figure. Totals count the people compared, where the run has a figure. "In the run only": components the run paid that the register has no column for. Nothing here changes a record.`,
      filters: [
        { label: 'Company', value: `${done.run.company.code} · ${done.run.company.name}` },
        { label: 'Pay month', value: month },
        { label: 'Run', value: final ? 'Final - approved' : `DRAFT - not final; pay worked out ${done.run.computedAt ? STAMP.format(done.run.computedAt) : ''}` },
        { label: 'Register', value: `Sheet "${done.grid.sheet}" · ${done.grid.rows.length} rows` },
        { label: 'Money differs beyond', value: `₹${done.tolerance.toFixed(2)} (days: at all)` },
        { label: 'People', value: `${summary.people.compared} compared - ${summary.people.same} the same, ${summary.people.different} differ; ${summary.people.notInRun} only in the register; ${summary.people.notInRegister} only in the run; ${summary.people.toCorrect} rows to correct` },
      ],
    },
    `register-comparison-${done.run.company.code}-${done.run.payMonth.toISOString().slice(0, 7)}${final ? '' : '-DRAFT'}`,
  )
}

// --- Keeping a comparison, its reasons and its sign-off (approved by the user 2026-12-09) ---

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const MAX_KEPT = 20_000
const companySlice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })
const notFound = () => new ORPCError('NOT_FOUND', { message: 'No kept comparison found' })
const conflict = (message: string) => new ORPCError('CONFLICT', { message })
const needsSalary = () => new ORPCError('FORBIDDEN', { message: 'The comparison shows salaries - it needs Salary View covering the whole company as well as Payroll' })
const numberOf = (value: unknown) => (value === null || value === undefined ? null : Number(value))
const DAY_FIGURES = new Set<PayrollComparisonFigure>(['PAID_DAYS', 'UNPAID_DAYS'])

// Where a kept comparison stands: saved (to explain and send), waiting for its sign-off, or signed off
type Kept = comparisonRepository.ComparisonHeader
const stateOf = (kept: Kept) => (kept.signedOffAt ? ('SIGNED_OFF' as const) : kept.approvalRequest?.status === 'PENDING' ? ('IN_APPROVAL' as const) : ('SAVED' as const))
const outdated = (kept: { runComputedAt: Date }, run: { computedAt: Date | null }) => run.computedAt?.getTime() !== kept.runComputedAt.getTime()

// A kept comparison as the viewer may see it: its run found in whole-company Payroll scope (else NOT_FOUND - the same
// as a comparison that is not there) and Salary View over the company. `change`: Payroll Edit over the whole company.
async function keptFor(viewer: CurrentUser, comparisonId: number, change?: string) {
  const kept = await comparisonRepository.findById(comparisonId)
  const run = kept && (await peopleService.runFor(viewer, kept.payrollRunId).catch(() => null))
  if (!kept || !run) throw notFound()
  if (!peopleService.seesSalaries(viewer, run.company.id)) throw needsSalary()
  if (change) assertWholeSlice(viewer, 'PAYROLL', companySlice(run.company.id), change)
  return { kept, run }
}

// The run's current comparison, to change it: this very one, and neither waiting for its sign-off nor signed off
async function currentToChange(runId: number, comparisonId: number, tx: DbClient) {
  await comparisonRepository.holdRun(runId, tx)
  const [current] = await comparisonRepository.listOfRun(runId, tx)
  if (!current || current.id !== comparisonId) throw conflict('This is an earlier comparison of the run - it is only a record now')
  if (stateOf(current) === 'SIGNED_OFF') throw conflict('This comparison is signed off - it does not change any more')
  if (stateOf(current) === 'IN_APPROVAL') throw conflict('This comparison is waiting for its sign-off - withdraw it first (Approvals)')
  return current
}

type KeptRow = Omit<comparisonRepository.ItemData, 'reason' | 'reasonAt' | 'reasonById'>
// What is kept of a comparison: for someone who differs a row per figure, for the others one row with why
function rowsToKeep(done: Done): KeptRow[] {
  const rows: KeptRow[] = []
  for (const item of sorted(done.items)) {
    if (item.status === 'SAME') continue
    const person = { employeeId: item.employeeId, typedCode: item.status === 'NOT_IN_REGISTER' ? null : item.typed || null, rowNumber: item.rowNumber, status: item.status, note: item.notes.join(' · ') || null }
    if (item.status !== 'DIFFERENT') rows.push({ ...person, salaryComponentId: null, figure: null, label: null, registerValue: null, runValue: null })
    else {
      for (const d of item.differences) {
        const componentId = d.key.startsWith('c:') ? Number(d.key.slice(2)) : null
        rows.push({ ...person, salaryComponentId: componentId, figure: componentId === null ? (d.key as PayrollComparisonFigure) : null, label: d.label, registerValue: shown(d.unit, d.register), runValue: shown(d.unit, d.run) })
      }
    }
  }
  return rows
}
// The same difference as before (the same person, figure and two values; for a row without figures, the same note):
// its reason is carried over when the comparison is saved again
const carryKey = (r: { employeeId: number | null; typedCode: string | null; status: string; salaryComponentId: number | null; figure: string | null; registerValue: number | null; runValue: number | null; note: string | null }) =>
  [r.employeeId ?? `#${r.typedCode}`, r.status, r.salaryComponentId ?? r.figure ?? '', r.registerValue ?? '', r.runValue ?? '', r.status === 'DIFFERENT' ? '' : (r.note ?? '')].join('|')

// Keeps the comparison: the register file in file storage, the counts, and every difference - replacing the run's
// current one (its reasons stay on the differences that are still the same), or a new one after a sign-off
export async function save(viewer: CurrentUser, input: CompareInput) {
  const done = await work(viewer, input)
  const run = done.run
  assertWholeSlice(viewer, 'PAYROLL', companySlice(run.company.id), 'Keeping a register comparison')
  // (a register is one company's month: a leaver's final settlement is a run of its own - and can be removed)
  if (run.kind !== 'REGULAR') throw bad("A final settlement is not compared with a register - keep the comparison of the company's regular run")
  if (done.fileProblems.length) throw bad('Say what each column is first - nothing is compared yet')
  const rows = rowsToKeep(done)
  if (rows.length > MAX_KEPT) throw bad(`${rows.length} differences are too many to keep - check the columns and the tolerance first (at most ${MAX_KEPT})`)
  const { people } = summaryOf(done)
  const storageKey = await saveFile({ area: 'payroll-comparisons', owner: [run.company.code, run.payMonth.toISOString().slice(0, 7)], what: 'REGISTER' }, XLSX, new Uint8Array(await input.file.arrayBuffer()))
  const actorId = viewer.employeeId
  let replacedKey: string | null = null
  try {
    await prisma.$transaction(
      async (tx) => {
        await comparisonRepository.holdRun(run.id, tx)
        const [current] = await comparisonRepository.listOfRun(run.id, tx)
        if (current && stateOf(current) === 'IN_APPROVAL') throw conflict("This run's comparison is waiting for its sign-off - withdraw it first (Approvals), then compare again")
        const data = {
          fileName: input.file.name.slice(0, 200),
          fileStorageKey: storageKey,
          sheetName: done.grid.sheet,
          columns: input.columns,
          tolerance: input.tolerance,
          runComputedAt: run.computedAt!,
          comparedAt: new Date(),
          comparedById: actorId,
          inRegister: people.inRegister,
          inRun: people.inRun,
          same: people.same,
          different: people.different,
          notInRun: people.notInRun,
          notInRegister: people.notInRegister,
          toCorrect: people.toCorrect,
        }
        const open = current && stateOf(current) === 'SAVED' ? current : null
        // (the reasons of the comparison before it - also of a signed-off one a fresh comparison follows)
        const reasons = new Map((current ? await comparisonRepository.listReasons(current.id, tx) : []).map((r) => [carryKey({ ...r, registerValue: numberOf(r.registerValue), runValue: numberOf(r.runValue) }), r]))
        if (open && !(await comparisonRepository.replace(open.id, data, actorId, tx))) throw conflict('This comparison was signed off a moment ago - reload it')
        const id = open ? open.id : (await comparisonRepository.create(run.id, data, actorId, tx)).id
        if (open) replacedKey = open.fileStorageKey
        const withReasons = rows.map((r) => {
          const had = reasons.get(carryKey(r))
          return { ...r, reason: had?.reason ?? null, reasonAt: had?.reasonAt ?? null, reasonById: had?.reasonById ?? null }
        })
        await comparisonRepository.replaceItems(id, withReasons, actorId, tx)
      },
      { timeout: 120_000 },
    )
  } catch (error) {
    // (nothing was kept - the file stored for it goes too)
    await deleteFile(storageKey).catch(() => undefined)
    throw error
  }
  // the register file of the comparison this one replaced is no longer anybody's
  if (replacedKey) await deleteFile(replacedKey).catch(() => undefined)
  return saved(viewer, { runId: run.id, page: 1, pageSize: 50 })
}

// The run's kept comparison - its current one, or an earlier one of the run - with a page of its differences
export async function saved(viewer: CurrentUser, input: SavedInput) {
  const run = await peopleService.runFor(viewer, input.runId)
  if (!peopleService.seesSalaries(viewer, run.company.id)) throw needsSalary()
  const all = await comparisonRepository.listOfRun(run.id)
  const shownOne = input.comparisonId === undefined ? all[0] : all.find((c) => c.id === input.comparisonId)
  if (input.comparisonId !== undefined && !shownOne) throw notFound()
  const top = {
    run: { id: run.id, payMonth: run.payMonth, company: run.company, status: run.status, computedAt: run.computedAt },
    // may keep, explain and send: Payroll Edit over the whole company
    canChange: levelOver(viewer, 'PAYROLL', companySlice(run.company.id)) === 'WRITE',
  }
  if (!shownOne) return { ...top, comparison: null, counts: null, items: [], total: 0, page: 1, pageSize: input.pageSize, others: [] }
  const filter = { status: input.status, salaryComponentId: input.salaryComponentId, figure: input.figure, withoutReason: input.withoutReason }
  const [{ rows, total }, counts] = await Promise.all([comparisonRepository.listItems(shownOne.id, filter, { skip: (input.page - 1) * input.pageSize, take: input.pageSize }), comparisonRepository.countItems(shownOne.id)])
  const person = await employeesService.lookupPeople([...rows.flatMap((r) => [r.employeeId, r.reasonById]), ...all.flatMap((c) => [c.comparedById, c.signedOffById])])
  const headerOf = (kept: Kept) => ({
    id: kept.id,
    isCurrent: kept.id === all[0]!.id,
    state: stateOf(kept),
    // the pay was worked out again since it was compared
    outdated: outdated(kept, run),
    fileName: kept.fileName,
    sheetName: kept.sheetName,
    tolerance: Number(kept.tolerance),
    runComputedAt: kept.runComputedAt,
    comparedAt: kept.comparedAt,
    comparedBy: person(kept.comparedById),
    people: { inRegister: kept.inRegister, inRun: kept.inRun, compared: kept.same + kept.different, same: kept.same, different: kept.different, notInRun: kept.notInRun, notInRegister: kept.notInRegister, toCorrect: kept.toCorrect },
    // the request it was last sent with, and how that ended when it is not waiting any more (rejected, withdrawn...)
    approvalRequestId: kept.approvalRequestId,
    lastRequest: kept.approvalRequest?.status ?? null,
    signedOffAt: kept.signedOffAt,
    signedOffBy: kept.signedOffAt ? person(kept.signedOffById) : null,
  })
  return {
    ...top,
    comparison: headerOf(shownOne),
    counts,
    items: rows.map((r) => {
      const [register, runValue] = [numberOf(r.registerValue), numberOf(r.runValue)]
      return {
        id: r.id,
        rowNumber: r.rowNumber,
        typed: r.typedCode,
        employee: r.employeeId === null ? null : person(r.employeeId),
        status: r.status,
        label: r.label,
        unit: r.status !== 'DIFFERENT' ? null : r.figure && DAY_FIGURES.has(r.figure) ? ('DAYS' as const) : ('MONEY' as const),
        register,
        run: runValue,
        // the run less the register (none where the run has not worked the figure out)
        difference: register === null || runValue === null ? null : Math.round((runValue - register) * 100) / 100,
        note: r.note,
        reason: r.reason,
        reasonAt: r.reasonAt,
        reasonBy: r.reason === null ? null : person(r.reasonById),
      }
    }),
    total,
    page: input.page,
    pageSize: input.pageSize,
    // the run's other kept comparisons (the signed-off ones before the current one stay as records)
    others: all.filter((c) => c.id !== shownOne.id).map(headerOf),
  }
}

// HR's reason on the chosen differences of the run's current comparison (null takes it away)
export async function explain(viewer: CurrentUser, { comparisonId, itemIds, all, reason }: ExplainInput) {
  const { run } = await keptFor(viewer, comparisonId, 'Explaining a register comparison')
  const changed = await prisma.$transaction(async (tx) => {
    await currentToChange(run.id, comparisonId, tx)
    return comparisonRepository.setReason(comparisonId, itemIds ? { ids: itemIds } : { filter: all! }, reason, viewer.employeeId, tx)
  })
  return { changed }
}

// "Send for sign-off": the run's current comparison - not outdated, every difference with its reason - goes to the
// approval service as a request about the whole company; nothing in it changes until it is decided
export async function send(viewer: CurrentUser, { comparisonId }: { comparisonId: number }) {
  const { run } = await keptFor(viewer, comparisonId, 'Sending a register comparison for sign-off')
  const sent = await prisma.$transaction(async (tx) => {
    const current = await currentToChange(run.id, comparisonId, tx)
    const now = await peopleService.runFor(viewer, run.id, tx)
    if (outdated(current, now)) throw conflict('The pay was worked out again since this comparison - compare and save it again first')
    const { withoutReason } = await comparisonRepository.countItems(comparisonId, tx)
    if (withoutReason) throw conflict(`${withoutReason} ${withoutReason === 1 ? 'difference has' : 'differences have'} no reason yet - give each one its reason first`)
    const oneSide = current.notInRun + current.notInRegister
    const summary = `Register comparison ${MONTH.format(run.payMonth)} · ${run.company.code} · ${current.same + current.different} compared, ${current.different} differ${oneSide ? `, ${oneSide} on one side only` : ''}`
    const { id, outcome } = await approvalsService.raiseRequest({ feature: 'PAYROLL', kinds: ['REGISTER_COMPARISON'], companyId: run.company.id, requestedById: viewer.employeeId, summary }, tx)
    if (!(await comparisonRepository.markSent(comparisonId, id, viewer.employeeId, tx))) throw conflict('This comparison was signed off a moment ago - reload it')
    return { id, outcome }
  })
  await approvalsService.finishAndNotify(sent.id, sent.outcome)
  return saved(viewer, { runId: run.id, page: 1, pageSize: 50 })
}

// The kept register file - the run's current comparison's or an earlier one's
export async function file(viewer: CurrentUser, { comparisonId }: { comparisonId: number }) {
  const { kept } = await keptFor(viewer, comparisonId)
  return new File([new Uint8Array(await readStoredFile(kept.fileStorageKey))], kept.fileName, { type: XLSX })
}

// --- The approval service's side (the PAYROLL feature's handler in payroll.service.ts passes these on) ---

// The last approval of a comparison's request: it is signed off - unless the pay was worked out again since it was
// sent (the approval is then refused: what would be signed is no longer what the run says)
export async function signOffByRequest(approvalRequestId: number, actorId: ActorId, tx: DbClient) {
  const kept = await comparisonRepository.findByRequest(approvalRequestId, tx)
  if (!kept || kept.signedOffAt) return
  if (outdated(kept, kept.run)) throw conflict('The pay was worked out again since this comparison was sent - it has to be withdrawn, compared again and sent again')
  await comparisonRepository.signOff(approvalRequestId, actorId, tx)
}

// Where a comparison's request opens: the run's Compare tab (null: not a comparison's current request)
export async function linkOfRequest(approvalRequestId: number) {
  const kept = await comparisonRepository.findByRequest(approvalRequestId)
  return kept ? `/manage/payroll/${kept.payrollRunId}?tab=compare` : null
}
