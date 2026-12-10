import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { levelOver, wholeCompanyScopeOf } from '#core/auth/scope'
import { prisma, type DbClient } from '#core/db/prisma'
import { reportFile, reportSheet } from '#core/excel/report'
import { readUploadedSheet } from '#core/excel/workbook'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { amountOf, cellText, columnsOf, columnUseProblems, isNameHeading, isNumberHeading, plainHeading, whomRowsMean, type SheetCell } from '#shared/utils/sheets'
import * as openingsRepository from './tax-openings.repository.js'
import { MAX_SHEET_ROWS, type OpeningsListInput, type SaveOpeningInput, type SheetCheckInput, type SheetReadInput, type SheetUse } from './tax-openings.schema.js'

// Payroll stage 4 (approved by the user 2026-11-27): opening tax figures - what an employee earned and had deducted as
// income tax earlier in a tax year outside this system (greytHR before the go-live, a previous employer - Form 122).
// The monthly TDS spreads the rest of the year's tax over the months left. People's records, so whose rows: whole-company
// Payroll scope by the employee's company (as pay runs: a plant-level row never counts); changing needs Payroll Edit
// covering that company, never for one's own record. The amounts are salary figures: listed only to a viewer who also
// has Salary View covering the employee's company (the rule of 2026-11-26 - Payroll alone never shows salaries); without
// it the row shows who and up to when, and cannot be changed (it can still be added).

const companySlice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })
const nameOf = (e: { firstName: string; middleName: string | null; lastName: string | null }) => employeesService.fullName(e)

export async function listOpenings(viewer: CurrentUser, input: OpeningsListInput) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  const { items, total } = await openingsRepository.list(wholeCompanyScopeOf(viewer, 'PAYROLL'), input)
  const person = await employeesService.lookupPeople(items.map((r) => r.updatedById))
  return {
    items: items.map(({ employee, updatedById, taxableIncome, taxDeducted, ...row }) => {
      const shown = levelOver(viewer, 'SALARY', companySlice(employee.companyId)) !== undefined
      return {
        ...row,
        taxableIncome: shown ? taxableIncome : null,
        taxDeducted: shown ? taxDeducted : null,
        amountsHidden: !shown,
        employee: { employeeCode: employee.employeeCode, name: nameOf(employee) },
        updatedBy: person(updatedById),
        canChange: shown && levelOver(viewer, 'PAYROLL', companySlice(employee.companyId)) === 'WRITE' && employee.id !== viewer.employeeId,
      }
    }),
    total,
  }
}

// The employee's company must be inside the viewer's whole-company Payroll scope (outside: NOT_FOUND), at Edit
// (View only: FORBIDDEN), and never the viewer themselves
// (ONE copy of the rule: the single entry throws on it, a sheet's row is left out with it)
function mayChange(viewer: CurrentUser, employee: { id: number; companyId: number }): 'NOT_FOUND' | 'VIEW_ONLY' | 'OWN' | null {
  const level = levelOver(viewer, 'PAYROLL', companySlice(employee.companyId))
  if (!level) return 'NOT_FOUND'
  if (level !== 'WRITE') return 'VIEW_ONLY'
  return employee.id === viewer.employeeId ? 'OWN' : null
}
function assertCanChange(viewer: CurrentUser, employee: { id: number; employeeCode: string; companyId: number }) {
  const refusal = mayChange(viewer, employee)
  if (refusal === 'NOT_FOUND') throw new ORPCError('NOT_FOUND', { message: `No employee ${employee.employeeCode} found` })
  if (refusal === 'VIEW_ONLY') throw new ORPCError('FORBIDDEN', { message: 'Opening tax figures - changing them needs Payroll Edit for the whole company' })
  if (refusal === 'OWN') throw new ORPCError('FORBIDDEN', { message: 'Nobody enters their own tax figures - ask a colleague with Payroll access' })
}

export async function saveOpening(viewer: CurrentUser, { id, employeeCode, taxYearFrom, ...figures }: SaveOpeningInput) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  const data = { ...figures, note: figures.note ?? null }
  return prisma.$transaction(async (tx) => {
    if (id) {
      const current = await openingsRepository.find(id, tx)
      if (!current) throw new ORPCError('NOT_FOUND', { message: 'No such opening tax figures' })
      assertCanChange(viewer, current.employee)
      if (current.employee.employeeCode !== employeeCode || current.taxYearFrom.getTime() !== taxYearFrom.getTime()) {
        throw new ORPCError('BAD_REQUEST', { message: 'The employee and tax year of saved figures stay - remove them and add new ones instead' })
      }
      return openingsRepository.update(id, data, viewer.employeeId, tx)
    }
    const employee = await employeesService.findForPayroll(employeeCode, tx)
    if (!employee) throw new ORPCError('NOT_FOUND', { message: `No employee ${employeeCode} found` })
    assertCanChange(viewer, employee)
    // (the same employee and tax year twice: CONFLICT, mapped centrally)
    return openingsRepository.create({ ...data, employeeId: employee.id, taxYearFrom }, viewer.employeeId, tx)
  })
}

export async function deleteOpening(viewer: CurrentUser, { id }: { id: number }) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  return prisma.$transaction(async (tx) => {
    const current = await openingsRepository.find(id, tx)
    if (!current) throw new ORPCError('NOT_FOUND', { message: 'No such opening tax figures' })
    assertCanChange(viewer, current.employee)
    return openingsRepository.deleteOpening(id, tx)
  })
}

// The opening figures of a tax year for a run's people (working out TDS - the run was found with whole-company Payroll
// scope first)
export function openingsFor(employeeIds: number[], taxYearFrom: Date, db?: import('#core/db/prisma').DbClient) {
  return openingsRepository.listForEmployees(employeeIds, taxYearFrom, db)
}

// --- Opening tax figures from a sheet (the cut-over, the user 2026-12-09) ---
// The old payroll's sheet of the tax year so far - one row per employee with the taxable income and the income tax
// deducted - loaded in one go instead of typing each person. Read as it is: HR says what each column is (nothing of its
// layout in code); the tax year and the last month covered are typed once for the whole sheet. The rules of the single
// entry hold row by row (ONE copy: `mayChange`): Payroll Edit over the person's whole company, never one's own, and a
// number of someone outside that reads the same as a number nobody has. Decided by the user: someone who already has
// figures for the tax year is left alone and listed unless HR ticks "replace existing figures" for the upload (then
// shown as "will replace" before anything is saved - and only where the uploader may see the figures there: Salary View
// over the company); an amount with paise is rounded to the nearest rupee (the table holds whole rupees) and counted.
// All the rows that can be loaded are saved in one transaction, or nothing while any row is to correct.

export const SHEET_OUTCOME = { READY: 'Will be loaded', REPLACES: 'Will replace the figures there', SAME: 'Already there', SKIPPED: 'Left out', PROBLEM: 'To correct' } as const
type SheetOutcome = keyof typeof SHEET_OUTCOME
const USE_NAME: Record<SheetUse, string> = { EMPLOYEE_CODE: 'employee number', EMPLOYEE_NAME: 'employee name', TAXABLE_INCOME: 'taxable income so far', TAX_DEDUCTED: 'income tax deducted so far', IGNORE: 'not used' }
const NOBODY = 'No employee with this number (or outside your Payroll access)'
const MAX_RUPEES = 1_000_000_000
const bad = (message: string) => new ORPCError('BAD_REQUEST', { message })

// What a column probably is, from its heading and what is in it - for HR to confirm or change
export function suggestSheetUse(heading: string, column: { filled: number; numeric: number }): SheetUse | null {
  const plain = plainHeading(heading)
  if (isNumberHeading(heading)) return 'EMPLOYEE_CODE'
  if (isNameHeading(heading) && column.filled > 0 && column.numeric === 0) return 'EMPLOYEE_NAME'
  if (column.filled === 0 || column.numeric === 0) return 'IGNORE'
  if (/\btaxable (income|salary|earnings)\b/.test(plain)) return 'TAXABLE_INCOME'
  if (/\b(tds|tax deducted|income tax)\b/.test(plain)) return 'TAX_DEDUCTED'
  return null
}

// The sheet's columns with what each probably is - nobody is looked up
export async function sheetRead(viewer: CurrentUser, input: SheetReadInput) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  const grid = await readUploadedSheet(input.file, input.sheet)
  return { sheets: grid.sheets, sheet: grid.sheet, headingRow: grid.headingRow, rows: grid.rows.length, columns: columnsOf(grid).map((column) => ({ ...column, suggested: suggestSheetUse(column.heading, column) })), maxRows: MAX_SHEET_ROWS }
}

type SheetPlan = {
  rowNumber: number
  typed: string
  // the person the row is about - only someone the uploader may load (never shown otherwise)
  employeeId: number | null
  byNumber: boolean
  outcome: SheetOutcome
  notes: string[]
  figures: { taxableIncome: number; taxDeducted: number } | null
  // the row of figures it replaces
  replacesId: number | null
}

async function sheetWork(viewer: CurrentUser, input: Omit<SheetCheckInput, 'save'>, db: DbClient) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  const grid = await readUploadedSheet(input.file, input.sheet)
  if (!grid.rows.length) throw bad('The sheet has no rows below its headings')
  if (grid.rows.length > MAX_SHEET_ROWS) throw bad(`Load at most ${MAX_SHEET_ROWS} rows per file - this sheet has ${grid.rows.length}`)
  const none = { grid, plans: [] as SheetPlan[], rounded: 0 }
  const fileProblems = columnUseProblems(grid, input.columns, { once: ['EMPLOYEE_CODE', 'TAXABLE_INCOME', 'TAX_DEDUCTED'], atMostOnce: ['EMPLOYEE_NAME'], names: USE_NAME })
  if (fileProblems.length) return { ...none, fileProblems }
  const at = (use: SheetUse) => input.columns.find((c) => c.use === use)?.index
  const [codeAt, nameAt, incomeAt, taxAt] = [at('EMPLOYEE_CODE')!, at('EMPLOYEE_NAME'), at('TAXABLE_INCOME')!, at('TAX_DEDUCTED')!]

  // whom each row means
  const { employees, formerCodes } = await employeesService.listCodesForSheets(db)
  const byId = new Map(employees.map((e) => [e.id, e]))
  const rows = grid.rows.map((row) => ({ typed: cellText(row.cells[codeAt]), name: nameAt === undefined ? null : cellText(row.cells[nameAt]) }))
  const { matches, needNames } = whomRowsMean(rows, employees, formerCodes.flatMap((f) => (byId.has(f.employeeId) ? [{ employeeCode: f.employeeCode, person: byId.get(f.employeeId)! }] : [])), (e) => employeesService.fullName(e), (e) => mayChange(viewer, e) !== 'NOT_FOUND')
  if (needNames) return { ...none, fileProblems: [`${needNames} employee ${needNames === 1 ? 'number is' : 'numbers are'} found only with the leading zeros apart - choose the "Employee name" column, so that each is confirmed by the name`] }

  let rounded = 0
  const plans: SheetPlan[] = grid.rows.map((row, index) => {
    const plan: SheetPlan = { rowNumber: row.rowNumber, typed: rows[index]!.typed, employeeId: null, byNumber: false, outcome: 'SKIPPED', notes: [], figures: null, replacesId: null }
    const match = matches[index]!
    if (!match.person) {
      if (match.why === 'NO_NUMBER') return { ...plan, notes: ['No employee number in this row'] }
      if (match.why === 'NOBODY') return { ...plan, notes: [NOBODY] }
      if (match.why === 'SEVERAL') return { ...plan, outcome: 'PROBLEM', notes: ['More than one employee has this number with its zeros apart - write the full employee code'] }
      return { ...plan, outcome: 'PROBLEM', notes: [`Found as ${match.as} only with the zeros apart, and the name in the sheet is not the name on record - write the full employee code if this is the same person`] }
    }
    // the single entry's rule: outside Payroll scope reads as nobody; View only and one's own are said
    const refusal = mayChange(viewer, match.person)
    if (refusal === 'NOT_FOUND') return { ...plan, notes: [NOBODY] }
    if (refusal === 'VIEW_ONLY') return { ...plan, notes: ['Needs Payroll Edit for their whole company'] }
    if (refusal === 'OWN') return { ...plan, notes: ['Your own figures - a colleague with Payroll access loads them'] }
    return { ...plan, employeeId: match.person.id, byNumber: match.byNumber, outcome: 'READY' }
  })

  // the same employee twice
  const rowsOf = new Map<number, number[]>()
  for (const plan of plans) if (plan.employeeId) rowsOf.set(plan.employeeId, [...(rowsOf.get(plan.employeeId) ?? []), plan.rowNumber])
  const existing = new Map((await openingsRepository.listForSheet([...rowsOf.keys()], input.taxYearFrom, db)).map((r) => [r.employeeId, r]))

  for (const [index, plan] of plans.entries()) {
    if (!plan.employeeId) continue
    const toCorrect = (note: string) => Object.assign(plan, { outcome: 'PROBLEM' as const }).notes.push(note)
    const twice = rowsOf.get(plan.employeeId)!
    if (twice.length > 1) {
      toCorrect(`The same employee is in rows ${twice.join(' and ')}`)
      continue
    }
    // the row's own figures: whole rupees (an amount with paise is rounded to the nearest rupee, and counted)
    const cells = grid.rows[index]!.cells
    const rupees = (cell: SheetCell, what: string) => {
      const amount = amountOf(cell)
      if ('problem' in amount) return void toCorrect(`${what} ${amount.problem}`)
      if (amount.paise % 100) rounded++
      const whole = Math.round(amount.paise / 100)
      return whole > MAX_RUPEES ? void toCorrect(`${what} is beyond what the system holds`) : whole
    }
    const [incomeCell, taxCell] = [cells[incomeAt] ?? null, cells[taxAt] ?? null]
    const [taxableIncome, taxDeducted] = [rupees(incomeCell, 'The taxable income'), rupees(taxCell, 'The income tax deducted')]
    if (taxableIncome === undefined || taxDeducted === undefined) continue
    if (incomeCell === null && taxCell === null) {
      toCorrect('No figures in this row')
      continue
    }
    plan.figures = { taxableIncome, taxDeducted }
    // figures for this tax year already?
    const there = existing.get(plan.employeeId)
    if (!there) continue
    const person = byId.get(plan.employeeId)!
    if (there.taxableIncome === taxableIncome && there.taxDeducted === taxDeducted && there.throughPayMonth.getTime() === input.throughPayMonth.getTime()) Object.assign(plan, { outcome: 'SAME' as const, notes: ['Already there with the same figures'] })
    else if (!input.replaceExisting) Object.assign(plan, { outcome: 'SKIPPED' as const, notes: ['Already has opening figures for this tax year - not changed (tick "Replace existing figures" to load the sheet\'s instead)'] })
    else if (levelOver(viewer, 'SALARY', companySlice(person.companyId)) === undefined) Object.assign(plan, { outcome: 'SKIPPED' as const, notes: ['Already has opening figures you cannot see (Salary View over their company) - not replaced'] })
    else Object.assign(plan, { outcome: 'REPLACES' as const, notes: ['Replaces the opening figures there'], replacesId: there.id })
  }
  return { grid, fileProblems, plans, rounded }
}
type SheetDone = Awaited<ReturnType<typeof sheetWork>>
const SHEET_SHOWN = 2000

async function sheetPresent(done: SheetDone, saved: number | null, db?: DbClient) {
  const count = (outcome: SheetOutcome) => done.plans.filter((p) => p.outcome === outcome).length
  const listed = done.plans.filter((p) => p.outcome !== 'READY')
  const order: SheetOutcome[] = ['PROBLEM', 'SKIPPED', 'REPLACES', 'SAME']
  const shown = [...listed].sort((a, b) => order.indexOf(a.outcome) - order.indexOf(b.outcome) || a.rowNumber - b.rowNumber).slice(0, SHEET_SHOWN)
  const person = await employeesService.lookupPeople(shown.map((p) => p.employeeId), db)
  const loading = done.plans.filter((p) => p.outcome === 'READY' || p.outcome === 'REPLACES')
  return {
    sheet: done.grid.sheet,
    rows: done.grid.rows.length,
    fileProblems: done.fileProblems,
    counts: { ready: count('READY'), replaces: count('REPLACES'), same: count('SAME'), skipped: count('SKIPPED'), problems: count('PROBLEM') },
    // how many employee numbers were found with their leading zeros apart (each confirmed by the name), and how many
    // amounts had paise and were rounded to the rupee
    matchedByNumber: done.plans.filter((p) => p.employeeId && p.byNumber).length,
    rounded: done.rounded,
    // what the rows to load add up to - to check against the sheet's own totals (the uploader's own sheet)
    totals: { taxableIncome: loading.reduce((sum, p) => sum + (p.figures?.taxableIncome ?? 0), 0), taxDeducted: loading.reduce((sum, p) => sum + (p.figures?.taxDeducted ?? 0), 0) },
    items: shown.map((p) => ({ rowNumber: p.rowNumber, typed: p.typed, employee: p.employeeId ? person(p.employeeId) : null, outcome: p.outcome, notes: p.notes })),
    itemsLeftOut: listed.length - shown.length,
    // how many people's figures were saved - null: nothing was (a check, or something is still to correct)
    saved,
  }
}

// Checks every row of the sheet against the chosen columns; with `save` also saves - all the rows that can be loaded,
// in one transaction, or nothing while the columns or any row are still to correct
export async function sheetCheck(viewer: CurrentUser, { save, ...input }: SheetCheckInput) {
  if (!save) return sheetPresent(await sheetWork(viewer, input, prisma), null)
  return prisma.$transaction(
    async (tx) => {
      const done = await sheetWork(viewer, input, tx)
      const loading = done.plans.filter((p) => p.outcome === 'READY' || p.outcome === 'REPLACES')
      if (done.fileProblems.length || done.plans.some((p) => p.outcome === 'PROBLEM') || !loading.length) return sheetPresent(done, null, tx)
      const note = input.note ?? null
      for (const plan of loading) {
        const figures = { ...plan.figures!, throughPayMonth: input.throughPayMonth, note }
        if (plan.replacesId) await openingsRepository.update(plan.replacesId, figures, viewer.employeeId, tx)
        else await openingsRepository.create({ ...figures, employeeId: plan.employeeId!, taxYearFrom: input.taxYearFrom }, viewer.employeeId, tx)
      }
      return sheetPresent(done, loading.length, tx)
    },
    { timeout: 120_000, maxWait: 10_000 },
  )
}

// Every row of the sheet with what loading it would do, as Excel - no amounts on it; a row about someone outside the
// uploader's access shows only the number as typed
export async function sheetReport(viewer: CurrentUser, input: Omit<SheetCheckInput, 'save'>) {
  const done = await sheetWork(viewer, input, prisma)
  if (done.fileProblems.length) throw bad(`Say what the columns are first: ${done.fileProblems.join('; ')}`)
  const person = await employeesService.lookupPeople(done.plans.map((p) => p.employeeId))
  const month = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
  return reportFile(
    [
      reportSheet('Rows', done.plans, [
        { header: 'Row in the sheet', width: 10, value: (p) => p.rowNumber },
        { header: 'Employee number in the sheet', text: true, width: 18, value: (p) => p.typed },
        { header: 'Employee code', text: true, width: 14, value: (p) => (p.employeeId ? (person(p.employeeId)?.employeeCode ?? '') : '') },
        { header: 'Name', width: 28, value: (p) => (p.employeeId ? (person(p.employeeId)?.name ?? '') : '') },
        { header: 'Number found', width: 22, value: (p) => (!p.employeeId ? '' : p.byNumber ? 'With the zeros apart' : 'As written') },
        { header: 'What happens', width: 28, value: (p) => SHEET_OUTCOME[p.outcome] },
        { header: 'Why', width: 80, value: (p) => p.notes.join('\n') },
      ]),
    ],
    {
      title: 'Opening tax figures - check of the sheet',
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: 'Every row of the uploaded sheet with what loading it would do. No amounts are shown. A number that is not found, or belongs to someone outside your Payroll access, reads the same.',
      filters: [
        { label: 'Sheet', value: done.grid.sheet },
        { label: 'Tax year from', value: month.format(input.taxYearFrom) },
        { label: 'Figures up to and including', value: month.format(input.throughPayMonth) },
        { label: 'Existing figures', value: input.replaceExisting ? 'Replaced by the sheet' : 'Left alone' },
      ],
    },
    'opening-tax-figures-check',
  )
}
