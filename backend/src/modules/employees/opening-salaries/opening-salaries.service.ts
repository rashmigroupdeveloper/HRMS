import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { prisma, type DbClient } from '#core/db/prisma'
import { reportFile, reportSheet } from '#core/excel/report'
import { readSheetGrid, type CellValue } from '#core/excel/workbook'
import type { CurrentUser } from '#core/rpc/procedures'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { formatDate } from '#shared/utils/dates'
import { fromPaise, hasPaiseOnly } from '#shared/utils/money'
import * as employeesRepository from '../employees.repository.js'
import * as employeesService from '../employees.service.js'
import { MAX_OPENING_ROWS, type CheckInput, type ColumnUse, type ReadInput, type ReportInput } from './opening-salaries.schema.js'

// Opening salaries at the cut-over (decided by the user 2026-12-08: "one-time import, no approval per person"). Almost
// nobody has a salary in the system when it starts paying; HR uploads its own salary sheet - one row per employee with the
// monthly breakup - says what each column is, sees every row checked, and saves: each person's OPENING salary, what they
// already earn. Every later change still goes through a job change request and its approval.
// - The sheet is read as it is, by column position; nothing of its layout is written here. HR chooses for every column
//   with values what it is - none is dropped unless HR marks it "not used" - and must point at the sheet's OWN total
//   (the monthly total of the breakup, or the annual fixed CTC), which every row is compared with: a column left out by
//   mistake shows as a difference.
// - An employee number is matched as written, by a code retired by a company transfer, or - HR's sheets write RML12345
//   for RML012345 - by the same letters and the same number with the leading zeros apart, when exactly one employee
//   has it AND the name in the sheet agrees with the name on record (checked against HR's sheet 2026-12-08: most such
//   matches agree by name, some dozens do not - those rows are to correct: HR writes the full code). A sheet with such
//   numbers therefore needs its name column marked.
// - Every row ends as one of: loaded; replaces the opening salary an earlier upload loaded (only while no pay run sent
//   for approval or approved has copied it - practice months are drafts and do not count); already loaded with the same
//   figures; LEFT OUT and listed (no such employee or outside the uploader's access - the two read the same; the
//   uploader's own row; someone who has left; someone who already has a salary from an offer or an approved change -
//   never overwritten); or TO CORRECT (an amount that is not a number or has more than 2 decimals, a breakup that fails
//   the rule every salary must pass, a difference from the sheet's own total, the same employee twice). While any row is
//   to correct nothing is saved; otherwise all the rows that can be loaded are saved together, or none.
// - A salary counts from the day HR gives, or from the day of joining when that is later. The annual fixed CTC is
//   12 x the monthly breakup. The amounts are never rounded here - HR rounds in the sheet.
// - Who: Salary Edit and Employee View covering each row's person (checked row by row); nobody loads their own. The
//   file itself is not kept: every salary saved is in the change history.
// An opening salary has no value of its own in `SalaryReason` yet (a schema change waits for the user's approval -
// BACKLOG): it is saved as OTHER with no job change request and no approval, which nothing else writes.

const bad = (message: string) => new ORPCError('BAD_REQUEST', { message })
const rupeesText = (paise: number) => fromPaise(paise).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const MAX_ANNUAL = 2_000_000_000
const NOT_FOUND = 'No employee with this number (or outside your Salary access)'

export const OUTCOME_NAME = { READY: 'Will be loaded', REPLACES: 'Will replace the one loaded earlier', SAME: 'Already loaded', SKIPPED: 'Left out', PROBLEM: 'To correct' } as const
export type Outcome = keyof typeof OUTCOME_NAME

// --- Pure rules (unit tested) ---

// An employee number as letters + number with the leading zeros apart: "rml-012345" and "RML12345" give the same key
export function codeKey(code: string) {
  const match = /^([A-Z]+)0*(\d+)$/.exec(code.toUpperCase().replace(/[^A-Z0-9]/g, ''))
  return match ? `${match[1]}:${match[2]}` : null
}

// Whether a name in the sheet is the name on record: the words of one are all among the words of the other (a middle
// name left out, initials), or the sheet's first and last words are both on record - case, dots and single letters apart
const nameWords = (name: string) => name.toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter((word) => word.length > 1)
export function sameName(inSheet: string, onRecord: string) {
  const [sheet, record] = [nameWords(inSheet), nameWords(onRecord)]
  if (!sheet.length || !record.length) return false
  const within = (some: string[], all: string[]) => some.every((word) => all.includes(word))
  return within(sheet, record) || within(record, sheet) || (sheet.length > 1 && record.includes(sheet[0]!) && record.includes(sheet.at(-1)!))
}

// A heading without its "- Monthly" / "- Annually" ending, case and punctuation: "MEDICAL ALLOWANCE - Monthly" -> "medical allowance"
export const plainHeading = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/\s*-\s*(monthly|annually|yearly|annual|id|name)\s*$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

// A cell as an amount in paise: empty = 0; a number, or text like "12,500.50" - anything else, a negative amount or more
// than 2 decimals is a problem (never rounded here)
export function amountOf(cell: CellValue): { paise: number } | { problem: string } {
  if (cell === null) return { paise: 0 }
  if (cell instanceof Date) return { problem: 'is a date, not an amount' }
  const text = typeof cell === 'number' ? '' : cell.replace(/[,\s₹]/g, '')
  if (typeof cell !== 'number' && (text === '' || text === '-')) return { paise: 0 }
  const value = typeof cell === 'number' ? cell : /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN
  if (!Number.isFinite(value)) return { problem: `"${String(cell).slice(0, 30)}" is not an amount` }
  if (value < 0) return { problem: 'is below zero' }
  if (!hasPaiseOnly(value)) return { problem: 'has more than 2 decimals - round it in the sheet' }
  return { paise: Math.round(value * 100) }
}

// What a column probably is, from its heading and what is in it: the employee number, a salary component of exactly
// that name, or - a column of text, or an empty one - not used. Anything else is for HR to say.
export function suggestUse(heading: string, column: { filled: number; numeric: number }, components: { id: number; name: string }[]): { use: ColumnUse; salaryComponentId?: number } | null {
  const plain = plainHeading(heading)
  if (/^(employee|emp) (no|number|code|id)$/.test(plain) || /^(employee|emp) (no|number|code|id) /.test(plain) || plain === 'ecode') return { use: 'EMPLOYEE_CODE' }
  if (/^((employee|emp) )?name$/.test(plain) && column.filled > 0 && column.numeric === 0) return { use: 'EMPLOYEE_NAME' }
  const component = components.filter((c) => plainHeading(c.name) === plain)
  if (component.length === 1 && column.numeric > 0) return { use: 'COMPONENT', salaryComponentId: component[0]!.id }
  if (column.filled === 0 || column.numeric === 0) return { use: 'IGNORE' }
  return null
}

// --- Reading the sheet ---

async function gridOf(file: File, sheet: string | undefined) {
  try {
    return await readSheetGrid(new Uint8Array(await file.arrayBuffer()), sheet)
  } catch (error) {
    throw bad(error instanceof Error ? error.message : 'The file cannot be read')
  }
}
type Grid = Awaited<ReturnType<typeof gridOf>>

// How many rows have a value, and a number, in each column of the sheet
function columnsOf(grid: Grid) {
  const width = Math.max(grid.headings.length, ...grid.rows.map((row) => row.cells.length))
  return Array.from({ length: width }, (_, index) => {
    const cells = grid.rows.map((row) => row.cells[index] ?? null).filter((cell) => cell !== null)
    return { index, heading: grid.headings[index] || `Column ${index + 1}`, filled: cells.length, numeric: cells.filter((cell) => typeof cell === 'number').length }
  })
}

function assertMayLoad(viewer: CurrentUser) {
  assertAccess(viewer.access, 'SALARY', 'WRITE')
  assertAccess(viewer.access, 'EMPLOYEES', 'READ')
}

// The components a salary breakup can have: the active earnings and employer contributions that are not entered monthly
async function breakupComponents() {
  return (await salaryComponentsService.listSalaryComponents()).filter((c) => c.kind !== 'DEDUCTION' && !c.enteredMonthly)
}

// The sheet's columns with what each probably is - nothing is looked up about anyone
export async function read(viewer: CurrentUser, input: ReadInput) {
  assertMayLoad(viewer)
  const grid = await gridOf(input.file, input.sheet)
  const components = await breakupComponents()
  return {
    sheets: grid.sheets,
    sheet: grid.sheet,
    headingRow: grid.headingRow,
    rows: grid.rows.length,
    columns: columnsOf(grid).map((column) => ({ ...column, suggested: suggestUse(column.heading, column, components) })),
    components: components.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
    maxRows: MAX_OPENING_ROWS,
  }
}

// --- Checking every row ---

type Candidate = Awaited<ReturnType<typeof employeesRepository.listCodesForMatching>>['employees'][number]
type Figures = { effectiveFrom: Date; annualCtc: number; performancePayAnnual: number | null; lines: { salaryComponentId: number; monthlyAmount: number }[]; monthlyPaise: number }
type Plan = {
  rowNumber: number
  typed: string
  // the employee the row is about - only when inside the uploader's access
  employee: Candidate | null
  // matched with the leading zeros apart, not as written
  byNumber: boolean
  outcome: Outcome
  notes: string[]
  figures: Figures | null
  // the opening salary of an earlier upload it replaces
  replaces: { id: number; sameDay: boolean } | null
}

const textOf = (cell: CellValue | undefined) => (cell === null || cell === undefined || cell instanceof Date ? '' : String(cell).trim())

// What is wrong with the choice of columns - while anything is, no row is checked
function columnProblems(grid: Grid, columns: CheckInput['columns'], components: Map<number, { name: string }>, known: Map<number, { name: string; kind: string; enteredMonthly: boolean; isActive?: boolean }>) {
  const problems: string[] = []
  const all = columnsOf(grid)
  const headingOf = (index: number) => all[index]?.heading ?? `Column ${index + 1}`
  const count = (use: ColumnUse) => columns.filter((c) => c.use === use).length
  if (columns.some((c) => c.index >= all.length)) problems.push('A chosen column is not in this sheet - read the file again')
  if (new Set(columns.map((c) => c.index)).size !== columns.length) problems.push('A column is given two uses')
  if (count('EMPLOYEE_CODE') !== 1) problems.push('Choose exactly one column as the employee number')
  if (count('COMPONENT') === 0) problems.push('Choose at least one column as a salary component')
  if (count('MONTHLY_TOTAL') + count('ANNUAL_FIXED_CTC') === 0) problems.push("Choose the sheet's own total - its monthly total of the breakup or its annual fixed CTC - so that a column left out by mistake is caught")
  for (const use of ['EMPLOYEE_NAME', 'MONTHLY_TOTAL', 'ANNUAL_FIXED_CTC', 'ANNUAL_VARIABLE'] as const) if (count(use) > 1) problems.push(`Only one column can be the ${USE_NAME[use]}`)
  const seen = new Set<number>()
  for (const c of columns.filter((x) => x.use === 'COMPONENT')) {
    const component = known.get(c.salaryComponentId!)
    if (!component || !components.has(c.salaryComponentId!)) problems.push(`"${headingOf(c.index)}": ${component ? `${component.name} cannot be part of a salary breakup (a deduction, entered each month in payroll, or retired)` : 'no such salary component'}`)
    else if (seen.has(c.salaryComponentId!)) problems.push(`Two columns are set to ${component.name} - a component has one column`)
    seen.add(c.salaryComponentId!)
  }
  const used = new Set(columns.map((c) => c.index))
  for (const column of all) if (column.filled > 0 && !used.has(column.index)) problems.push(`"${column.heading}" has values in ${column.filled} ${column.filled === 1 ? 'row' : 'rows'} and no use - say what it is, or mark it "Not used"`)
  return problems
}
const USE_NAME: Record<ColumnUse, string> = { EMPLOYEE_CODE: 'employee number', EMPLOYEE_NAME: 'employee name', COMPONENT: 'salary component', MONTHLY_TOTAL: "sheet's monthly total", ANNUAL_FIXED_CTC: "sheet's annual fixed CTC", ANNUAL_VARIABLE: 'annual variable pay', IGNORE: 'not used' }

async function work(viewer: CurrentUser, input: Omit<CheckInput, 'save'>, db: DbClient) {
  assertMayLoad(viewer)
  const grid = await gridOf(input.file, input.sheet)
  if (!grid.rows.length) throw bad('The sheet has no rows below its headings')
  if (grid.rows.length > MAX_OPENING_ROWS) throw bad(`Load at most ${MAX_OPENING_ROWS} rows per file - this sheet has ${grid.rows.length}`)
  const everyComponent = await salaryComponentsService.listSalaryComponents(true)
  const components = new Map((await breakupComponents()).map((c) => [c.id, c]))
  const fileProblems = columnProblems(grid, input.columns, components, new Map(everyComponent.map((c) => [c.id, c])))
  if (fileProblems.length) return { grid, fileProblems, plans: [] as Plan[] }

  const at = (use: ColumnUse) => input.columns.find((c) => c.use === use)?.index
  const codeAt = at('EMPLOYEE_CODE')!
  const [nameAt, monthlyAt, annualAt, variableAt] = [at('EMPLOYEE_NAME'), at('MONTHLY_TOTAL'), at('ANNUAL_FIXED_CTC'), at('ANNUAL_VARIABLE')]
  const lineColumns = input.columns.filter((c) => c.use === 'COMPONENT').map((c) => ({ index: c.index, component: components.get(c.salaryComponentId!)! }))

  // everyone's code, to find whom each number means
  const { employees, formerCodes } = await employeesRepository.listCodesForMatching(db)
  const byId = new Map(employees.map((e) => [e.id, e]))
  const exact = new Map(employees.map((e) => [e.employeeCode.toUpperCase(), e]))
  const former = new Map(formerCodes.flatMap((f) => (byId.has(f.employeeId) ? [[f.employeeCode.toUpperCase(), byId.get(f.employeeId)!] as const] : [])))
  const byKey = new Map<string, Candidate[]>()
  for (const e of employees) {
    const key = codeKey(e.employeeCode)
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), e])
  }
  const indiaPayroll = new Map((await companiesService.listCompanies(true)).map((c) => [c.id, c.isIndiaPayroll]))

  // 1. whom each row is about, and whether the uploader may load them
  const plans: Plan[] = grid.rows.map((row) => {
    const typed = textOf(row.cells[codeAt])
    const plan: Plan = { rowNumber: row.rowNumber, typed, employee: null, byNumber: false, outcome: 'SKIPPED', notes: [], figures: null, replaces: null }
    if (!typed) return { ...plan, notes: ['No employee number in this row'] }
    let found = exact.get(typed.toUpperCase()) ?? former.get(typed.toUpperCase()) ?? null
    let byNumber = false
    if (!found) {
      const same = byKey.get(codeKey(typed) ?? '') ?? []
      if (same.length > 1) return { ...plan, outcome: 'PROBLEM', notes: ['More than one employee has this number with its zeros apart - write the full employee code'] }
      found = same[0] ?? null
      byNumber = found !== null
    }
    if (!found) return { ...plan, notes: [NOT_FOUND] }
    if (found.id === viewer.employeeId) return { ...plan, notes: ['Your own salary - a colleague with Salary access loads it'] }
    if (!employeesService.seesPart(viewer, found, 'SALARY', 'WRITE')) return { ...plan, notes: [NOT_FOUND] }
    return { ...plan, employee: found, byNumber, outcome: 'READY' }
  })

  // a number found only with its zeros apart is confirmed by the name - so the sheet's name column must be marked
  const byNumber = plans.filter((plan) => plan.employee && plan.byNumber).length
  if (byNumber && nameAt === undefined) {
    return { grid, fileProblems: [`${byNumber} employee ${byNumber === 1 ? 'number is' : 'numbers are'} found only with the leading zeros apart - choose the "Employee name" column, so that each is confirmed by the name`], plans: [] as Plan[] }
  }

  // 2. the same employee twice
  const rowsOf = new Map<number, number[]>()
  for (const plan of plans) if (plan.employee) rowsOf.set(plan.employee.id, [...(rowsOf.get(plan.employee.id) ?? []), plan.rowNumber])
  const salaries = new Map<number, Awaited<ReturnType<typeof employeesRepository.listSalariesForOpening>>>()
  for (const row of await employeesRepository.listSalariesForOpening([...rowsOf.keys()], db)) salaries.set(row.employeeId, [...(salaries.get(row.employeeId) ?? []), row])

  for (const [index, plan] of plans.entries()) {
    const employee = plan.employee
    if (!employee) continue
    const leftOut = (note: string) => Object.assign(plan, { outcome: 'SKIPPED' as const, notes: [note] })
    const toCorrect = (note: string) => Object.assign(plan, { outcome: 'PROBLEM' as const }).notes.push(note)
    const twice = rowsOf.get(employee.id)!
    if (twice.length > 1) {
      toCorrect(`The same employee is in rows ${twice.join(' and ')}`)
      continue
    }
    // 3. who is left out, whatever the row says
    const from = employee.dateOfJoining > input.effectiveFrom ? employee.dateOfJoining : input.effectiveFrom
    if (employee.status === 'EXITED' || (employee.dateOfLeaving && employee.dateOfLeaving < from)) {
      leftOut(employee.dateOfLeaving ? `Has left (${formatDate(employee.dateOfLeaving)})` : 'Has left')
      continue
    }
    if (indiaPayroll.get(employee.companyId) === false) {
      leftOut('Their company is not on India payroll - enter the salary by hand, in its currency')
      continue
    }
    const existing = salaries.get(employee.id) ?? []
    const opening = existing.length === 1 && existing[0]!.reason === 'OTHER' && existing[0]!.jobChangeRequestId === null && existing[0]!.approvedAt === null ? existing[0]! : null
    if (existing.length && !opening) {
      leftOut(`Already has a salary from ${formatDate(existing.at(-1)!.effectiveFrom)} - not changed (a change goes through a job change request)`)
      continue
    }
    if (opening?.inSentRun) {
      leftOut('Their opening salary is in a pay run sent for approval or approved - not changed (ask for a salary correction)')
      continue
    }
    // (the plans are in the rows' order)
    const row = grid.rows[index]!
    if (plan.byNumber && !sameName(textOf(row.cells[nameAt!]), employeesService.fullName(employee))) {
      toCorrect(`Found as ${employee.employeeCode} only with the zeros apart, and the name in the sheet is not the name on record - write the full employee code if this is the same person`)
      continue
    }
    // 4. the row's own figures
    const lines: { salaryComponentId: number; paise: number }[] = []
    for (const column of lineColumns) {
      const amount = amountOf(row.cells[column.index] ?? null)
      if ('problem' in amount) toCorrect(`${column.component.name} ${amount.problem}`)
      else if (amount.paise > 0) lines.push({ salaryComponentId: column.component.id, paise: amount.paise })
    }
    const variable = variableAt === undefined ? { paise: 0 } : amountOf(row.cells[variableAt] ?? null)
    if ('problem' in variable) toCorrect(`The annual variable pay ${variable.problem}`)
    else if (variable.paise % 100) toCorrect('The annual variable pay is in whole rupees')
    if (plan.notes.length) continue
    if (!lines.length) {
      toCorrect('No amount under any salary component')
      continue
    }
    const monthlyPaise = lines.reduce((sum, line) => sum + line.paise, 0)
    const annualCtc = Math.round((monthlyPaise * 12) / 100)
    const breakup = lines.map((line) => ({ salaryComponentId: line.salaryComponentId, monthlyAmount: fromPaise(line.paise) }))
    if (annualCtc > MAX_ANNUAL) toCorrect('The annual fixed CTC is beyond what the system holds')
    const wrong = salaryComponentsService.breakupProblem(breakup, annualCtc, components)
    if (wrong) toCorrect(wrong)
    // the sheet's own total(s): a column left out by mistake shows here
    if (monthlyAt !== undefined) {
      const total = amountOf(row.cells[monthlyAt] ?? null)
      if ('problem' in total) toCorrect(`The sheet's monthly total ${total.problem}`)
      else if (total.paise !== monthlyPaise) toCorrect(`The sheet's monthly total is ${rupeesText(total.paise)}, but the component columns add up to ${rupeesText(monthlyPaise)}`)
    }
    if (annualAt !== undefined) {
      const total = amountOf(row.cells[annualAt] ?? null)
      if ('problem' in total) toCorrect(`The sheet's annual fixed CTC ${total.problem}`)
      // (a sheet writes it either as 12 x the monthly amounts to the paisa, or as the whole-rupee figure)
      else if (total.paise !== monthlyPaise * 12 && total.paise !== annualCtc * 100) toCorrect(`The sheet's annual fixed CTC is ${rupeesText(total.paise)}, but 12 x the component columns is ${rupeesText(monthlyPaise * 12)}`)
    }
    if (plan.notes.length) continue
    plan.figures = { effectiveFrom: from, annualCtc, performancePayAnnual: 'paise' in variable && variable.paise > 0 ? variable.paise / 100 : null, lines: breakup, monthlyPaise }
    // 5. loaded before?
    if (opening) {
      const sameLines = opening.lines.length === lines.length && lines.every((line) => opening.lines.some((old) => old.salaryComponentId === line.salaryComponentId && Math.round(old.monthlyAmount * 100) === line.paise))
      const sameDay = opening.effectiveFrom.getTime() === from.getTime()
      if (sameDay && sameLines && opening.annualCtc === annualCtc && opening.performancePayAnnual === plan.figures.performancePayAnnual) Object.assign(plan, { outcome: 'SAME' as const, notes: ['Already loaded with the same figures'] })
      else Object.assign(plan, { outcome: 'REPLACES' as const, notes: ['Replaces the opening salary loaded earlier'], replaces: { id: opening.id, sameDay } })
    }
  }
  return { grid, fileProblems, plans }
}

type Done = Awaited<ReturnType<typeof work>>
const SHOWN = 2000

async function present(done: Done, saved: number | null, db?: DbClient) {
  const count = (outcome: Outcome) => done.plans.filter((p) => p.outcome === outcome).length
  const listed = done.plans.filter((p) => p.outcome !== 'READY')
  // to correct first, then left out, then the rest - in the sheet's order
  const order: Outcome[] = ['PROBLEM', 'SKIPPED', 'REPLACES', 'SAME']
  const shown = [...listed].sort((a, b) => order.indexOf(a.outcome) - order.indexOf(b.outcome) || a.rowNumber - b.rowNumber).slice(0, SHOWN)
  const person = await employeesService.lookupPeople(shown.map((p) => p.employee?.id), db)
  const loading = done.plans.filter((p) => p.outcome === 'READY' || p.outcome === 'REPLACES')
  return {
    sheet: done.grid.sheet,
    rows: done.grid.rows.length,
    fileProblems: done.fileProblems,
    counts: { ready: count('READY'), replaces: count('REPLACES'), same: count('SAME'), skipped: count('SKIPPED'), problems: count('PROBLEM') },
    // how many employee numbers were found with their leading zeros apart, not as written
    matchedByNumber: done.plans.filter((p) => p.employee && p.byNumber).length,
    // what the rows to load add up to a month - a figure to check against the sheet's own total
    monthlyTotal: fromPaise(loading.reduce((sum, p) => sum + (p.figures?.monthlyPaise ?? 0), 0)),
    items: shown.map((p) => ({ rowNumber: p.rowNumber, typed: p.typed, employee: person(p.employee?.id), outcome: p.outcome, notes: p.notes })),
    itemsLeftOut: listed.length - shown.length,
    // how many salaries were saved - null: nothing was (a check, or something is still to correct)
    saved,
  }
}

// Checks every row of the sheet against the chosen columns; with `save` also saves - all the rows that can be loaded,
// in one transaction, or nothing while the columns or any row are still to correct
export async function check(viewer: CurrentUser, { save, ...input }: CheckInput) {
  if (!save) return present(await work(viewer, input, prisma), null)
  return prisma.$transaction(
    async (tx) => {
      const done = await work(viewer, input, tx)
      const loading = done.plans.filter((p) => p.outcome === 'READY' || p.outcome === 'REPLACES')
      if (done.fileProblems.length || done.plans.some((p) => p.outcome === 'PROBLEM') || !loading.length) return present(done, null, tx)
      for (const plan of loading) {
        const { monthlyPaise: _total, effectiveFrom, ...figures } = plan.figures!
        const salary = { ...figures, currency: 'INR', reason: 'OTHER' as const, jobChangeRequestId: null, approvedAt: null, approvedById: null }
        if (plan.replaces?.sameDay) await employeesRepository.replaceSalary(plan.replaces.id, salary, viewer.employeeId, tx)
        else {
          if (plan.replaces) await employeesRepository.deleteSalary(plan.replaces.id, tx)
          await employeesRepository.createSalary(plan.employee!.id, { ...salary, effectiveFrom }, viewer.employeeId, tx)
        }
      }
      return present(done, loading.length, tx)
    },
    { timeout: 120_000, maxWait: 10_000 },
  )
}

// Every row of the sheet with what the import would do with it, as Excel - no amounts on it (it is not another salary
// sheet); a row about someone outside the uploader's access shows only the number as typed
export async function report(viewer: CurrentUser, input: ReportInput) {
  const done = await work(viewer, input, prisma)
  if (done.fileProblems.length) throw bad(`Say what the columns are first: ${done.fileProblems.join('; ')}`)
  const person = await employeesService.lookupPeople(done.plans.map((p) => p.employee?.id))
  return reportFile(
    [
      reportSheet('Rows', done.plans, [
        { header: 'Row in the sheet', width: 10, value: (p) => p.rowNumber },
        { header: 'Employee number in the sheet', text: true, width: 18, value: (p) => p.typed },
        { header: 'Employee code', text: true, width: 14, value: (p) => person(p.employee?.id)?.employeeCode ?? '' },
        { header: 'Name', width: 28, value: (p) => person(p.employee?.id)?.name ?? '' },
        { header: 'Number found', width: 22, value: (p) => (!p.employee ? '' : p.byNumber ? 'With the zeros apart' : 'As written') },
        { header: 'What happens', width: 26, value: (p) => OUTCOME_NAME[p.outcome] },
        { header: 'Why', width: 80, value: (p) => p.notes.join('\n') },
      ]),
    ],
    {
      title: 'Opening salaries - check of the sheet',
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: 'Every row of the uploaded salary sheet with what loading it would do. No amounts are shown. A number that is not found, or belongs to someone outside your Salary access, reads the same.',
      filters: [
        { label: 'Sheet', value: done.grid.sheet },
        { label: 'Salaries count from', value: `${formatDate(input.effectiveFrom)} (or the day of joining, when later)` },
      ],
    },
    'opening-salaries-check',
  )
}
