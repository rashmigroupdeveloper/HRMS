import { guestHousesService } from '#modules/guest-houses'
import { canteenService } from '#modules/canteen'
import { ORPCError } from '@orpc/server'
import { prisma, type DbClient } from '#core/db/prisma'
import { reportFile, reportSheet } from '#core/excel/report'
import { readUploadedSheet } from '#core/excel/workbook'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { salaryComponentsService } from '#modules/organization'
import { fromPaise } from '#shared/utils/money'
import { amountOf, cellText, columnsOf, columnUseProblems, isNameHeading, isNumberHeading, plainHeading, whomRowsMean } from '#shared/utils/sheets'
import * as calculationRepository from '../calculation/calculation.repository.js'
import * as checksRepository from '../checks/checks.repository.js'
import { draftRunFor, runFor } from '../people/people.service.js'
import * as payrollRepository from '../payroll.repository.js'
import * as registerRepository from '../register/register.repository.js'
import * as inputsRepository from './inputs.repository.js'
import { MAX_INPUT_PAISE, MAX_SHEET_ROWS, type InputsListInput, type SheetCheckInput, type SheetReadInput, type SheetUse } from './inputs.schema.js'

// Payroll stage 2 (approved 2026-11-26): amounts typed for a person in a run - an incentive or another manual monthly amount. Only
// while the run is a draft, only by someone with Payroll Edit covering the whole company (a plant-level HR person sends
// their figures to them - the user, 2026-11-26), never for one's own record, and only with a component marked "entered
// monthly". Every input is kept in the change history. A change to a person's inputs removes the pay worked out for them
// (stage 3) and their acknowledged warnings (stage 5): the run then lists them as "work out again" until the pay is
// worked out once more.

// Why an input cannot be typed on this (active) component, or null - ONE copy: the single entry refuses with it, a sheet's
// column is not offered / refused with it
type TypableComponent = { id: number; name: string; code: string | null; enteredMonthly: boolean; statutoryRole: string | null; loanRole: string | null }
async function whyNotTyped(component: TypableComponent, guestHouseComponents?: Set<number>): Promise<string | null> {
  if (!component.enteredMonthly) return `${component.name} comes from the salary - only components entered each month can be typed here`
  // (stage 4: of the statutory amounts only income tax is typed - it replaces the worked-out TDS)
  if (component.statutoryRole && component.statutoryRole !== 'INCOME_TAX') return `${component.name} is worked out from the statutory rates - it is not typed`
  // (stage 7: a loan is paid out and recovered from the loan itself, never typed)
  if (component.loanRole) return `${component.name} belongs to loans and advances - it comes from the loan, it is not typed`
  if (component.code === guestHousesService.DEDUCTION_CODE || (guestHouseComponents ?? await guestHousesService.listReleasedComponents([component.id])).has(component.id)) {
    return 'This component comes from reviewed charges. Use Guest house to change the source.'
  }
  if (await canteenService.isManagedComponent(component.id)) return 'This component comes from reviewed canteen charges. Use Canteen to change the source.'
  return null
}

// The component, active and marked "entered monthly"
async function monthlyComponent(id: number) {
  const component = (await salaryComponentsService.listSalaryComponents()).find((c) => c.id === id)
  if (!component) throw new ORPCError('BAD_REQUEST', { message: 'Choose an active salary component' })
  const why = await whyNotTyped(component)
  if (why) throw new ORPCError('BAD_REQUEST', { message: why })
  return component
}

// The run as the viewer may change its inputs: a draft (draftRunFor) whose inputs are not closed (the user, 2026-12-09)
async function openRunFor(viewer: CurrentUser, runId: number, db: DbClient) {
  const run = await draftRunFor(viewer, runId, 'Payroll inputs', db)
  if (run.inputsClosedAt) throw new ORPCError('CONFLICT', { message: 'The inputs of this run are closed - reopen them first (with the reason)' })
  return run
}

function assertNotOwn(viewer: CurrentUser, employeeId: number) {
  if (viewer.employeeId === employeeId) throw new ORPCError('FORBIDDEN', { message: 'Nobody enters payroll inputs for themselves - ask a colleague with Payroll access' })
}

export async function listInputs(viewer: CurrentUser, input: InputsListInput) {
  const run = await runFor(viewer, input.runId)
  const rows = await inputsRepository.list(run.id, { personId: input.personId, salaryComponentId: input.salaryComponentId })
  const person = await employeesService.lookupPeople(rows.flatMap((r) => [r.runEmployee.employeeId, r.createdById, r.updatedById]))
  const all = rows.map(({ runEmployee, createdById, updatedById, ...row }) => ({
    ...row,
    person: { id: runEmployee.id, employeeCode: runEmployee.employeeCode, name: person(runEmployee.employeeId)?.name ?? '' },
    createdBy: person(createdById),
    updatedBy: person(updatedById),
  }))
  const text = input.search?.toLowerCase()
  const matching = text ? all.filter((r) => r.person.employeeCode.toLowerCase().includes(text) || r.person.name.toLowerCase().includes(text)) : all
  return { items: matching.slice((input.page - 1) * input.pageSize, input.page * input.pageSize), total: matching.length }
}

export async function createInput(viewer: CurrentUser, input: { runId: number; personId: number; salaryComponentId: number; amount: number; note: string }) {
  return prisma.$transaction(async (tx) => {
    const run = await openRunFor(viewer, input.runId, tx)
    const member = await inputsRepository.findPerson(run.id, input.personId, tx)
    if (!member) throw new ORPCError('NOT_FOUND', { message: 'This person is not in the payroll run' })
    assertNotOwn(viewer, member.employeeId)
    await monthlyComponent(input.salaryComponentId)
    const duplicate = await inputsRepository.hasSame(member.id, input.salaryComponentId, input.amount, null, tx)
    const { id } = await inputsRepository.create({ personId: member.id, salaryComponentId: input.salaryComponentId, amount: input.amount, note: input.note }, viewer.employeeId, tx)
    await calculationRepository.clearPersonLines(member.id, viewer.employeeId, tx)
    await checksRepository.deleteAcksOf([member.id], tx)
    return { id, duplicate }
  })
}

export async function updateInput(viewer: CurrentUser, { runId, id, ...changes }: { runId: number; id: number; salaryComponentId?: number; amount?: number; note?: string }) {
  return prisma.$transaction(async (tx) => {
    const run = await openRunFor(viewer, runId, tx)
    const current = await inputsRepository.find(run.id, id, tx)
    if (!current) throw new ORPCError('NOT_FOUND', { message: 'No such input in this payroll run' })
    assertNotOwn(viewer, current.runEmployee.employeeId)
    if (changes.salaryComponentId !== undefined) await monthlyComponent(changes.salaryComponentId)
    const componentId = changes.salaryComponentId ?? current.salaryComponent.id
    const amount = changes.amount ?? current.amount
    const duplicate = await inputsRepository.hasSame(current.runEmployee.id, componentId, amount, id, tx)
    await inputsRepository.update(id, changes, viewer.employeeId, tx)
    // (a new note alone changes no amount)
    if (changes.salaryComponentId !== undefined || changes.amount !== undefined) {
      await calculationRepository.clearPersonLines(current.runEmployee.id, viewer.employeeId, tx)
      await checksRepository.deleteAcksOf([current.runEmployee.id], tx)
    }
    return { id, duplicate }
  })
}

export async function deleteInput(viewer: CurrentUser, { runId, id }: { runId: number; id: number }) {
  return prisma.$transaction(async (tx) => {
    const run = await openRunFor(viewer, runId, tx)
    const current = await inputsRepository.find(run.id, id, tx)
    if (!current) throw new ORPCError('NOT_FOUND', { message: 'No such input in this payroll run' })
    assertNotOwn(viewer, current.runEmployee.employeeId)
    await inputsRepository.deleteInput(id, tx)
    await calculationRepository.clearPersonLines(current.runEmployee.id, viewer.employeeId, tx)
    await checksRepository.deleteAcksOf([current.runEmployee.id], tx)
    return { id }
  })
}

// How many inputs a run has (for its header)
export function countInputs(runId: number) {
  return inputsRepository.count(runId)
}

// --- Monthly inputs from a sheet (the user, 2026-12-09) ---
// HR's sheet of the month - one row per employee, one column per component (an incentive, a night allowance, a mess
// deduction...) - loaded into a draft run in one go instead of typing each amount. Read as it is: HR says what each
// column is (nothing of its layout in code). Each amount follows the single entry's rules (ONE copy each: `whyNotTyped`
// for the component, `assertNotOwn` - here a row left out - for the person): a component marked "entered monthly", never
// worked out from rates, never a loan's or the canteen's; only people of this run; never one's own. A blank or 0 cell
// means nothing for that person. Decided by the user: by default a sheet's amounts are ADDED next to the inputs already
// there (the check warns about each person who already has one of these components); with "replace existing inputs"
// ticked, for each person of the sheet the inputs of the sheet's components are removed and the sheet's amounts put in
// their place - a blank cell then removes what was there. All the rows that can be loaded are saved in one transaction,
// or nothing while any row is to correct. Changing a person's inputs clears their worked-out pay and acknowledged
// warnings, as a single change does.

export const SHEET_OUTCOME = { READY: 'Will be added', REPLACES: 'Will replace the inputs there', SAME: 'Nothing to change', SKIPPED: 'Left out', PROBLEM: 'To correct' } as const
type SheetOutcome = keyof typeof SHEET_OUTCOME
const USE_NAME: Record<SheetUse, string> = { EMPLOYEE_CODE: 'employee number', EMPLOYEE_NAME: 'employee name', COMPONENT: 'salary component', NOTE: 'note of the row', IGNORE: 'not used' }
const NOT_IN_RUN = 'Nobody of this pay run has this number'
const bad = (message: string) => new ORPCError('BAD_REQUEST', { message })

// The components an input can be typed on, for the sheet's columns
async function typableComponents() {
  const all = await salaryComponentsService.listSalaryComponents()
  const guestHouseComponents = await guestHousesService.listReleasedComponents(all.map((component) => component.id))
  const out = []
  for (const component of all) if (!(await whyNotTyped(component, guestHouseComponents))) out.push(component)
  return out
}

// What a column probably is, from its heading and what is in it: the employee number and name, a component of exactly
// that name, "not used" for an empty column or one of text - for HR to confirm or change
export function suggestSheetUse(heading: string, column: { filled: number; numeric: number }, components: { id: number; name: string; code: string | null }[]): { use: SheetUse; salaryComponentId?: number } | null {
  const plain = plainHeading(heading)
  if (isNumberHeading(heading)) return { use: 'EMPLOYEE_CODE' }
  if (isNameHeading(heading) && column.filled > 0 && column.numeric === 0) return { use: 'EMPLOYEE_NAME' }
  const named = components.filter((c) => plainHeading(c.name) === plain || (c.code !== null && plainHeading(c.code) === plain))
  if (named.length === 1 && column.numeric > 0) return { use: 'COMPONENT', salaryComponentId: named[0]!.id }
  if (/^(note|notes|remark|remarks|reason)$/.test(plain) && column.numeric === 0 && column.filled > 0) return { use: 'NOTE' }
  if (column.filled === 0 || column.numeric === 0) return { use: 'IGNORE' }
  return null
}

// The sheet's columns with what each probably is, and the components an input can be typed on - nobody is looked up
export async function sheetRead(viewer: CurrentUser, input: SheetReadInput) {
  const run = await draftRunFor(viewer, input.runId, 'Payroll inputs')
  const grid = await readUploadedSheet(input.file, input.sheet)
  const components = await typableComponents()
  return {
    run: { id: run.id, payMonth: run.payMonth, company: run.company },
    sheets: grid.sheets,
    sheet: grid.sheet,
    headingRow: grid.headingRow,
    rows: grid.rows.length,
    columns: columnsOf(grid).map((column) => ({ ...column, suggested: suggestSheetUse(column.heading, column, components) })),
    components: components.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
    maxRows: MAX_SHEET_ROWS,
  }
}

type SheetPlan = {
  rowNumber: number
  typed: string
  // the person of the run (only someone the uploader may type for)
  personId: number | null
  employeeId: number | null
  byNumber: boolean
  outcome: SheetOutcome
  notes: string[]
  // the amounts of the row, in paise, per component (only those above 0)
  amounts: { salaryComponentId: number; paise: number }[]
  note: string
  // the inputs there that are replaced (ticked), and those the sheet's amounts are added next to (not ticked)
  replacesIds: number[]
  alsoHas: number
}

async function sheetWork(viewer: CurrentUser, input: Omit<SheetCheckInput, 'save'>, db: DbClient) {
  const run = await draftRunFor(viewer, input.runId, 'Payroll inputs', db)
  const grid = await readUploadedSheet(input.file, input.sheet)
  if (!grid.rows.length) throw bad('The sheet has no rows below its headings')
  if (grid.rows.length > MAX_SHEET_ROWS) throw bad(`Load at most ${MAX_SHEET_ROWS} rows per file - this sheet has ${grid.rows.length}`)
  const none = { run, grid, plans: [] as SheetPlan[] }
  const fileProblems = columnUseProblems(grid, input.columns, { once: ['EMPLOYEE_CODE'], atMostOnce: ['EMPLOYEE_NAME', 'NOTE'], names: USE_NAME })
  const componentColumns = input.columns.filter((c) => c.use === 'COMPONENT')
  if (!componentColumns.length) fileProblems.push('Choose at least one column as a salary component')
  const allowed = new Map((await typableComponents()).map((c) => [c.id, c]))
  const seen = new Set<number>()
  for (const column of componentColumns) {
    const component = allowed.get(column.salaryComponentId!)
    if (!component) fileProblems.push(`Column ${column.index + 1}: only an active component entered each month can be loaded (not one worked out from rates, a loan's or the canteen's)`)
    else if (seen.has(component.id)) fileProblems.push(`${component.name} is chosen for two columns`)
    seen.add(column.salaryComponentId!)
  }
  if (fileProblems.length) return { ...none, fileProblems }
  const at = (use: SheetUse) => input.columns.find((c) => c.use === use)?.index
  const [codeAt, nameAt, noteAt] = [at('EMPLOYEE_CODE')!, at('EMPLOYEE_NAME'), at('NOTE')]

  // whom each row means - only people of this run (the run's copy of the code, or the code today)
  const members = await registerRepository.listPeople(run.id, db)
  const person = await employeesService.lookupPeople(members.map((m) => m.employeeId), db)
  const people = members.map((m) => ({ ...m, name: person(m.employeeId)?.name ?? '', codeToday: person(m.employeeId)?.employeeCode ?? m.employeeCode }))
  const rows = grid.rows.map((row) => ({ typed: cellText(row.cells[codeAt]), name: nameAt === undefined ? null : cellText(row.cells[nameAt]) }))
  const { matches, needNames } = whomRowsMean(rows, people, people.filter((p) => p.codeToday !== p.employeeCode).map((p) => ({ employeeCode: p.codeToday, person: p })), (p) => p.name)
  if (needNames) return { ...none, fileProblems: [`${needNames} employee ${needNames === 1 ? 'number is' : 'numbers are'} found only with the leading zeros apart - choose the "Employee name" column, so that each is confirmed by the name`] }

  const plans: SheetPlan[] = grid.rows.map((row, index) => {
    const plan: SheetPlan = { rowNumber: row.rowNumber, typed: rows[index]!.typed, personId: null, employeeId: null, byNumber: false, outcome: 'SKIPPED', notes: [], amounts: [], note: input.note, replacesIds: [], alsoHas: 0 }
    const match = matches[index]!
    if (!match.person) {
      if (match.why === 'NO_NUMBER') return { ...plan, notes: ['No employee number in this row'] }
      if (match.why === 'NOBODY') return { ...plan, notes: [NOT_IN_RUN] }
      if (match.why === 'SEVERAL') return { ...plan, outcome: 'PROBLEM', notes: ['More than one person of the run has this number with its zeros apart - write the full employee code'] }
      return { ...plan, outcome: 'PROBLEM', notes: [`Found as ${match.as} only with the zeros apart, and the name in the sheet is not the name on record - write the full employee code if this is the same person`] }
    }
    // the single entry's rule: nobody types for themselves
    if (match.person.employeeId === viewer.employeeId) return { ...plan, notes: ['Your own inputs - a colleague with Payroll access loads them'] }
    return { ...plan, personId: match.person.id, employeeId: match.person.employeeId, byNumber: match.byNumber, outcome: 'READY' }
  })

  const rowsOf = new Map<number, number[]>()
  for (const plan of plans) if (plan.personId) rowsOf.set(plan.personId, [...(rowsOf.get(plan.personId) ?? []), plan.rowNumber])
  const sheetComponents = new Set(componentColumns.map((c) => c.salaryComponentId!))
  const existing = new Map<number, { id: number; salaryComponentId: number }[]>()
  for (const row of await inputsRepository.listForPeople(run.id, [...rowsOf.keys()], [...sheetComponents], db)) existing.set(row.personId, [...(existing.get(row.personId) ?? []), row])

  for (const [index, plan] of plans.entries()) {
    if (!plan.personId) continue
    const toCorrect = (note: string) => Object.assign(plan, { outcome: 'PROBLEM' as const }).notes.push(note)
    const twice = rowsOf.get(plan.personId)!
    if (twice.length > 1) {
      toCorrect(`The same person is in rows ${twice.join(' and ')}`)
      continue
    }
    const cells = grid.rows[index]!.cells
    for (const column of componentColumns) {
      const component = allowed.get(column.salaryComponentId!)!
      const amount = amountOf(cells[column.index] ?? null)
      if ('problem' in amount) toCorrect(`${component.name} ${amount.problem}`)
      else if (amount.paise > MAX_INPUT_PAISE) toCorrect(`${component.name} is more than 1,00,00,000`)
      else if (amount.paise > 0) plan.amounts.push({ salaryComponentId: component.id, paise: amount.paise })
    }
    if (noteAt !== undefined) {
      const own = cellText(cells[noteAt])
      if (own.length > 500) toCorrect('The note of the row is longer than 500 characters')
      else if (own) plan.note = own.length < 2 ? `${input.note} - ${own}` : own
    }
    if (plan.notes.length) continue
    const there = existing.get(plan.personId) ?? []
    if (input.replaceExisting) {
      plan.replacesIds = there.map((r) => r.id)
      if (!plan.amounts.length && !there.length) Object.assign(plan, { outcome: 'SAME' as const, notes: ['No amounts in this row, and no inputs of these components there'] })
      else if (there.length) Object.assign(plan, { outcome: 'REPLACES' as const, notes: [plan.amounts.length ? `Replaces ${there.length} ${there.length === 1 ? 'input' : 'inputs'} of these components` : `No amounts in this row - removes ${there.length} ${there.length === 1 ? 'input' : 'inputs'} of these components`] })
    } else {
      if (!plan.amounts.length) Object.assign(plan, { outcome: 'SAME' as const, notes: ['No amounts in this row'] })
      else {
        plan.alsoHas = there.filter((r) => plan.amounts.some((a) => a.salaryComponentId === r.salaryComponentId)).length
        if (plan.alsoHas) plan.notes.push(`Already has ${plan.alsoHas} ${plan.alsoHas === 1 ? 'input' : 'inputs'} of these components - the sheet's amounts are added next to them (tick "Replace existing inputs" to replace them instead)`)
      }
    }
  }
  return { run, grid, fileProblems, plans }
}
type SheetDone = Awaited<ReturnType<typeof sheetWork>>
const SHEET_SHOWN = 2000

async function sheetPresent(done: SheetDone, saved: { people: number; inputs: number; removed: number } | null, db?: DbClient) {
  const count = (outcome: SheetOutcome) => done.plans.filter((p) => p.outcome === outcome).length
  // listed: everything but the rows simply added without a warning
  const listed = done.plans.filter((p) => p.outcome !== 'READY' || p.alsoHas > 0)
  const order: SheetOutcome[] = ['PROBLEM', 'READY', 'REPLACES', 'SKIPPED', 'SAME']
  const shown = [...listed].sort((a, b) => order.indexOf(a.outcome) - order.indexOf(b.outcome) || a.rowNumber - b.rowNumber).slice(0, SHEET_SHOWN)
  const person = await employeesService.lookupPeople(shown.map((p) => p.employeeId), db)
  const loading = done.plans.filter((p) => p.outcome === 'READY' || p.outcome === 'REPLACES')
  // what the rows to load add up to, per component - to check against the sheet's own totals
  const byComponent = new Map<number, { paise: number; people: number }>()
  for (const plan of loading) for (const a of plan.amounts) {
    const total = byComponent.get(a.salaryComponentId) ?? byComponent.set(a.salaryComponentId, { paise: 0, people: 0 }).get(a.salaryComponentId)!
    total.paise += a.paise
    total.people++
  }
  const components = new Map((await salaryComponentsService.listSalaryComponents(true)).map((c) => [c.id, c]))
  return {
    run: { id: done.run.id, payMonth: done.run.payMonth, company: done.run.company },
    sheet: done.grid.sheet,
    rows: done.grid.rows.length,
    fileProblems: done.fileProblems,
    counts: { ready: count('READY'), replaces: count('REPLACES'), same: count('SAME'), skipped: count('SKIPPED'), problems: count('PROBLEM') },
    // inputs to add, and inputs there to remove (ticked)
    inputs: loading.reduce((sum, p) => sum + p.amounts.length, 0),
    removes: loading.reduce((sum, p) => sum + p.replacesIds.length, 0),
    // people who already have an input of a component the sheet adds to (not ticked)
    alsoHas: done.plans.filter((p) => p.alsoHas > 0).length,
    matchedByNumber: done.plans.filter((p) => p.personId && p.byNumber).length,
    totals: [...byComponent.entries()].map(([id, t]) => ({ salaryComponentId: id, component: components.get(id)?.name ?? '', kind: components.get(id)?.kind ?? 'EARNING', people: t.people, total: fromPaise(t.paise) })),
    items: shown.map((p) => ({ rowNumber: p.rowNumber, typed: p.typed, employee: p.employeeId ? person(p.employeeId) : null, outcome: p.outcome, notes: p.notes })),
    itemsLeftOut: listed.length - shown.length,
    // what was saved - null: nothing was (a check, or something is still to correct)
    saved,
  }
}

// Checks every row of the sheet against the chosen columns; with `save` also saves - all the rows that can be loaded,
// in one transaction, or nothing while the columns or any row are still to correct
export async function sheetCheck(viewer: CurrentUser, { save, ...input }: SheetCheckInput) {
  if (!save) return sheetPresent(await sheetWork(viewer, input, prisma), null)
  return prisma.$transaction(
    async (tx) => {
      await openRunFor(viewer, input.runId, tx)
      const done = await sheetWork(viewer, input, tx)
      const loading = done.plans.filter((p) => p.outcome === 'READY' || p.outcome === 'REPLACES')
      if (done.fileProblems.length || done.plans.some((p) => p.outcome === 'PROBLEM') || !loading.length) return sheetPresent(done, null, tx)
      let [inputs, removed] = [0, 0]
      for (const plan of loading) {
        for (const id of plan.replacesIds) await inputsRepository.deleteInput(id, tx)
        removed += plan.replacesIds.length
        for (const a of plan.amounts) await inputsRepository.create({ personId: plan.personId!, salaryComponentId: a.salaryComponentId, amount: fromPaise(a.paise), note: plan.note }, viewer.employeeId, tx)
        inputs += plan.amounts.length
        await calculationRepository.clearPersonLines(plan.personId!, viewer.employeeId, tx)
      }
      await checksRepository.deleteAcksOf(loading.map((p) => p.personId!), tx)
      return sheetPresent(done, { people: loading.length, inputs, removed }, tx)
    },
    { timeout: 120_000, maxWait: 10_000 },
  )
}

// Every row of the sheet with what loading it would do, as Excel (no amounts)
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
        { header: 'Amounts', width: 10, value: (p) => p.amounts.length },
        { header: 'What happens', width: 26, value: (p) => SHEET_OUTCOME[p.outcome] },
        { header: 'Why', width: 80, value: (p) => p.notes.join('\n') },
      ]),
    ],
    {
      title: 'Monthly inputs - check of the sheet',
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: 'Every row of the uploaded sheet with what loading it would do. Only people of this pay run are matched.',
      filters: [
        { label: 'Pay run', value: `${done.run.company.code} ${month.format(done.run.payMonth)}` },
        { label: 'Sheet', value: done.grid.sheet },
        { label: 'Existing inputs of these components', value: input.replaceExisting ? 'Replaced by the sheet' : 'Kept - the sheet\'s amounts are added' },
      ],
    },
    'monthly-inputs-check',
  )
}

// --- Closing the month's inputs (the user, 2026-12-09) ---
// Once HR has collected them, someone with Payroll Edit over the whole company closes the run's inputs: nothing typed can
// then be added, changed, removed or loaded from a sheet, and the run can be sent for approval (payroll.send needs it).
// Reopening needs the reason. Both are in the change history. The pay can still be worked out while they are closed.

export async function closeInputs(viewer: CurrentUser, { runId }: { runId: number }) {
  return prisma.$transaction(async (tx) => {
    const run = await draftRunFor(viewer, runId, 'Closing the inputs', tx)
    if (run.inputsClosedAt) throw new ORPCError('CONFLICT', { message: 'The inputs are closed already' })
    if (!(await payrollRepository.setInputsClosed(run.id, { at: new Date(), byId: viewer.employeeId }, viewer.employeeId, tx))) throw new ORPCError('CONFLICT', { message: 'This run changed a moment ago - reload it' })
    return { runId: run.id, closed: true }
  })
}

export async function reopenInputs(viewer: CurrentUser, { runId, reason }: { runId: number; reason: string }) {
  return prisma.$transaction(async (tx) => {
    const run = await draftRunFor(viewer, runId, 'Reopening the inputs', tx)
    if (!run.inputsClosedAt) throw new ORPCError('CONFLICT', { message: 'The inputs are not closed' })
    if (!(await payrollRepository.setInputsClosed(run.id, { reopenReason: reason }, viewer.employeeId, tx))) throw new ORPCError('CONFLICT', { message: 'This run changed a moment ago - reload it' })
    return { runId: run.id, closed: false }
  })
}
