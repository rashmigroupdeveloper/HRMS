import { hasLevelAt } from '#core/auth/scope'
import { prisma, type JobChangeStatus, type SalaryComponentKind } from '#core/db/prisma'
import { reportFile, reportSheet } from '#core/excel/report'
import { readUploadedSheet, type SheetGrid } from '#core/excel/workbook'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { formatDate } from '#shared/utils/dates'
import { fromPaise, toPaise } from '#shared/utils/money'
import {
  amountOf,
  cellText,
  columnUseProblems,
  columnsOf,
  dayOf,
  isNameHeading,
  isNumberHeading,
  plainHeading,
  whomRowsMean,
} from '#shared/utils/sheets'
import { ORPCError } from '@orpc/server'
import * as jobChangesRepository from '../job-changes.repository.js'
import {
  MAX_BULK_REVISION_ROWS,
  type CheckInput,
  type ColumnUse,
  type ReadInput,
  type ReportInput,
} from './bulk-revisions.schema.js'

// Bulk salary revisions from Excel: reads HR's increment workbook, validates every row against breakup, date,
// access and open-change rules, and raises per-employee SALARY_REVISION JobChangeRequests through approvals.

const MAX_ANNUAL = 2_000_000_000
const MAX_LISTED_ITEMS = 250

const rupeesText = (paise: number) =>
  fromPaise(paise).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const EFFECTIVE_HEADING = /^(effective(\s+(date|from|wef))?|wef|w\s*e\s*f|increment\s+date|revision\s+date|revised\s+from)$/
const REASON_HEADING = /^(reason|increment\s+reason|revision\s+reason|salary\s+revision\s+reason|purpose)$/
const VARIABLE_HEADING = /^(annual\s+)?(performance\s+(pay|bonus)|variable\s+pay|full\s+performance\s+bonus|perf\s+bonus)$/

const AT_MOST_ONCE: ColumnUse[] = [
  'EMPLOYEE_CODE',
  'EMPLOYEE_NAME',
  'EFFECTIVE_FROM',
  'REASON',
  'ANNUAL_VARIABLE',
  'MONTHLY_TOTAL',
  'ANNUAL_FIXED_CTC',
]

const USE_NAMES: Record<ColumnUse, string> = {
  EMPLOYEE_CODE: 'Employee code column',
  EMPLOYEE_NAME: 'Employee name column',
  EFFECTIVE_FROM: 'Effective from date column',
  REASON: 'Reason column',
  ANNUAL_VARIABLE: 'Annual variable pay column',
  COMPONENT: 'Salary component column',
  MONTHLY_TOTAL: 'Monthly breakup total column',
  ANNUAL_FIXED_CTC: 'Annual fixed CTC column',
  IGNORE: 'Not used',
}

export type SuggestedUse = { use: Exclude<ColumnUse, 'COMPONENT'> } | { use: 'COMPONENT'; salaryComponentId: number }

export type BreakupComponentInfo = {
  id: number
  name: string
  kind: SalaryComponentKind
  enteredMonthly: boolean
}

export type CandidateEmployee = {
  id: number
  employeeCode: string
  firstName: string
  middleName: string | null
  lastName: string | null
  status: string
  companyId: number
  plantId: number
  departmentId: number
  dateOfJoining: Date
  dateOfLeaving: Date | null
}

export type ExistingSalarySnapshot = {
  id: number
  employeeId: number
  effectiveFrom: Date
  annualCtc: number
  performancePayAnnual: number | null
  currency: string
  lines: { salaryComponentId: number; monthlyAmount: number }[]
}

export type RowOutcome = 'READY' | 'SAME' | 'SKIPPED' | 'PROBLEM'

export type PlannedRow = {
  rowNumber: number
  typed: string
  employee: { id: number; employeeCode: string; name: string } | null
  effectiveFrom: Date | null
  reason: string | null
  outcome: RowOutcome
  notes: string[]
  matchedByNumber: boolean
  figures?: {
    annualCtc: number
    performancePayAnnual: number | null
    currency: string
    lines: { salaryComponentId: number; monthlyAmount: number }[]
    monthlyPaise: number
    currentMonthlyPaise: number | null
  }
}

export type ColumnChoice = {
  index: number
  use: ColumnUse
  salaryComponentId?: number
}

// Suggests what an uploaded sheet's column probably represents. Exported for pure unit tests.
export function suggestUse(
  heading: string,
  counts: { filled: number; numeric: number },
  components: { id: number; name: string }[],
): SuggestedUse | null {
  const plain = plainHeading(heading)
  if (!plain || counts.filled === 0) return { use: 'IGNORE' }
  if (isNumberHeading(heading)) return { use: 'EMPLOYEE_CODE' }
  if (isNameHeading(heading)) return { use: 'EMPLOYEE_NAME' }
  if (EFFECTIVE_HEADING.test(plain)) return { use: 'EFFECTIVE_FROM' }
  if (REASON_HEADING.test(plain)) return { use: 'REASON' }
  if (counts.numeric > 0) {
    const exact = components.find((c) => plainHeading(c.name) === plain)
    if (exact) return { use: 'COMPONENT', salaryComponentId: exact.id }
    if (VARIABLE_HEADING.test(plain)) return { use: 'ANNUAL_VARIABLE' }
    return null
  }
  return { use: 'IGNORE' }
}

const sameLines = (
  a: { salaryComponentId: number; monthlyAmount: number }[],
  b: { salaryComponentId: number; monthlyAmount: number }[],
) => {
  if (a.length !== b.length) return false
  const byId = new Map(b.map((line) => [line.salaryComponentId, toPaise(line.monthlyAmount)]))
  return a.every((line) => byId.get(line.salaryComponentId) === toPaise(line.monthlyAmount))
}

const sameSalaryFigures = (
  proposed: { annualCtc: number; performancePayAnnual: number | null; lines: { salaryComponentId: number; monthlyAmount: number }[] },
  current: ExistingSalarySnapshot,
) =>
  proposed.annualCtc === current.annualCtc &&
  (proposed.performancePayAnnual ?? null) === (current.performancePayAnnual ?? null) &&
  sameLines(proposed.lines, current.lines)

export function columnSetupProblems(
  grid: Pick<SheetGrid, 'headings' | 'rows'>,
  columns: ColumnChoice[],
  defaults: { effectiveFrom?: Date; reason?: string },
): string[] {
  const problems = columnUseProblems(grid, columns, {
    once: ['EMPLOYEE_CODE'],
    atMostOnce: AT_MOST_ONCE,
    names: USE_NAMES,
  })
  const componentCols = columns.filter((c) => c.use === 'COMPONENT')
  if (componentCols.length === 0) problems.push('Choose at least one salary component column')
  const compIds = componentCols.map((c) => c.salaryComponentId!).filter(Boolean)
  if (new Set(compIds).size !== componentCols.length) {
    problems.push('The same salary component is chosen for more than one column')
  }
  if (!columns.some((c) => c.use === 'MONTHLY_TOTAL' || c.use === 'ANNUAL_FIXED_CTC')) {
    problems.push('Choose the monthly total or annual fixed CTC column so each row matches your sheet total')
  }
  if (!columns.some((c) => c.use === 'EFFECTIVE_FROM') && !defaults.effectiveFrom) {
    problems.push('Give a default "Effective from" date, or map an Effective from column in the sheet')
  }
  if (!columns.some((c) => c.use === 'REASON') && !defaults.reason?.trim()) {
    problems.push('Give a default reason, or map a Reason column in the sheet')
  }
  return problems
}

const failureNoteForMatch = (match: { person: null; why: 'NO_NUMBER' | 'NOBODY' | 'SEVERAL' | 'OTHER_NAME'; as?: string }) => {
  switch (match.why) {
    case 'NO_NUMBER':
      return 'Employee code is blank'
    case 'NOBODY':
      return 'No employee with this number (or outside your salary-revision access)'
    case 'SEVERAL':
      return 'More than one employee matches this number - write the full employee code'
    case 'OTHER_NAME':
      return `Found ${match.as}, whose name on record does not match the sheet`
  }
}

export type PlanContext = {
  grid: Pick<SheetGrid, 'headings' | 'rows'>
  columns: ColumnChoice[]
  defaults: { effectiveFrom?: Date; reason?: string }
  viewerEmployeeId: number
  employees: CandidateEmployee[]
  formerCodes: { employeeCode: string; employeeId: number }[]
  indiaPayroll: Map<number, boolean>
  components: Map<number, BreakupComponentInfo>
  openByEmployee: Map<number, { status: JobChangeStatus; effectiveFrom: Date }>
  salariesByEmployee: Map<number, ExistingSalarySnapshot[]>
  sees: (person: CandidateEmployee) => boolean
}

// Pure row-by-row validator shared by dry-run check, final save, and unit tests.
export function planBulkRevisions(ctx: PlanContext): {
  fileProblems: string[]
  plans: PlannedRow[]
  counts: Record<'ready' | 'same' | 'skipped' | 'problems', number>
  matchedByNumber: number
  monthlyTotalPaise: number
  currentMonthlyTotalPaise: number
} {
  const emptyCounts = { ready: 0, same: 0, skipped: 0, problems: 0 }
  const setupProblems = columnSetupProblems(ctx.grid, ctx.columns, ctx.defaults)
  if (setupProblems.length > 0) {
    return {
      fileProblems: setupProblems,
      plans: [],
      counts: emptyCounts,
      matchedByNumber: 0,
      monthlyTotalPaise: 0,
      currentMonthlyTotalPaise: 0,
    }
  }

  const colIndex = (use: ColumnUse) => ctx.columns.find((c) => c.use === use)?.index
  const codeIdx = colIndex('EMPLOYEE_CODE')!
  const nameIdx = colIndex('EMPLOYEE_NAME')
  const effIdx = colIndex('EFFECTIVE_FROM')
  const reasonIdx = colIndex('REASON')
  const variableIdx = colIndex('ANNUAL_VARIABLE')
  const monthlyTotalIdx = colIndex('MONTHLY_TOTAL')
  const annualTotalIdx = colIndex('ANNUAL_FIXED_CTC')
  const componentCols = ctx.columns.filter((c) => c.use === 'COMPONENT')

  const byId = new Map(ctx.employees.map((e) => [e.id, e]))
  const formerPairs = ctx.formerCodes
    .map((f) => ({ employeeCode: f.employeeCode, person: byId.get(f.employeeId)! }))
    .filter((f) => Boolean(f.person))

  const matchInputs = ctx.grid.rows.map((r) => ({
    typed: cellText(r.cells[codeIdx] ?? null) ?? '',
    name: nameIdx === undefined ? null : (cellText(r.cells[nameIdx] ?? null) ?? ''),
  }))

  const { matches, needNames } = whomRowsMean(
    matchInputs,
    ctx.employees,
    formerPairs,
    (e) => employeesService.fullName(e),
    ctx.sees,
  )

  if (needNames > 0) {
    return {
      fileProblems: [
        `Choose the Employee name column - ${needNames} ${needNames === 1 ? 'employee number matches' : 'employee numbers match'} only after ignoring leading zeros, so the name must confirm the match`,
      ],
      plans: [],
      counts: emptyCounts,
      matchedByNumber: 0,
      monthlyTotalPaise: 0,
      currentMonthlyTotalPaise: 0,
    }
  }

  const seenRow = new Map<number, number>()
  const counts = { ...emptyCounts }
  let matchedByNumber = 0
  let monthlyTotalPaise = 0
  let currentMonthlyTotalPaise = 0

  const plans = ctx.grid.rows.map((row, i): PlannedRow => {
    const typed = matchInputs[i]!.typed
    const match = matches[i]!

    if (!match.person) {
      counts.problems++
      return {
        rowNumber: row.rowNumber,
        typed,
        employee: null,
        effectiveFrom: null,
        reason: null,
        outcome: 'PROBLEM',
        notes: [failureNoteForMatch(match)],
        matchedByNumber: false,
      }
    }

    const person = match.person
    const employee = { id: person.id, employeeCode: person.employeeCode, name: employeesService.fullName(person) }
    const makeResult = (
      outcome: RowOutcome,
      notes: string[],
      extra?: { effectiveFrom?: Date | null; reason?: string | null; figures?: PlannedRow['figures'] },
    ): PlannedRow => {
      if (outcome === 'READY') counts.ready++
      else if (outcome === 'SAME') counts.same++
      else if (outcome === 'SKIPPED') counts.skipped++
      else counts.problems++
      return {
        rowNumber: row.rowNumber,
        typed,
        employee,
        effectiveFrom: extra?.effectiveFrom ?? null,
        reason: extra?.reason ?? null,
        outcome,
        notes,
        matchedByNumber: match.byNumber,
        ...(extra?.figures && { figures: extra.figures }),
      }
    }

    const firstSeen = seenRow.get(person.id)
    if (firstSeen !== undefined) {
      return makeResult('PROBLEM', [`Duplicate employee in sheet (already listed on row ${firstSeen})`])
    }
    seenRow.set(person.id, row.rowNumber)

    if (person.id === ctx.viewerEmployeeId) {
      return makeResult('SKIPPED', ['You cannot request your own salary change'])
    }
    if (person.status === 'EXITED') {
      return makeResult('SKIPPED', ['Employee has left the company'])
    }

    const latestSalary = ctx.salariesByEmployee.get(person.id)?.[0] ?? null
    if (!ctx.indiaPayroll.get(person.companyId)) {
      return makeResult('SKIPPED', ['Company is not on India payroll - ask for foreign-currency changes per employee'])
    }
    if (latestSalary && latestSalary.currency !== 'INR') {
      return makeResult('SKIPPED', [`Current salary is in ${latestSalary.currency} - ask for foreign-currency changes per employee`])
    }

    const open = ctx.openByEmployee.get(person.id)
    if (open) {
      const note =
        open.status === 'PENDING'
          ? 'Already has a pending job or salary change awaiting approval'
          : `Already has an approved change scheduled for ${formatDate(open.effectiveFrom)}`
      return makeResult('SKIPPED', [note])
    }

    const notes: string[] = []

    // Effective date: column cell when present, else drawer default.
    let effectiveFrom: Date | null = ctx.defaults.effectiveFrom ?? null
    if (effIdx !== undefined) {
      const cell = row.cells[effIdx] ?? null
      const parsed = dayOf(cell)
      if ('problem' in parsed) notes.push(`Effective from: ${parsed.problem}`)
      else if (parsed.day) effectiveFrom = parsed.day
    }
    if (!effectiveFrom) {
      notes.push('Effective from date is blank')
    } else if (effectiveFrom < person.dateOfJoining) {
      notes.push(`Effective date (${formatDate(effectiveFrom)}) cannot be before joining (${formatDate(person.dateOfJoining)})`)
    }

    // Reason: column cell when present, else drawer default.
    let reason: string | null = ctx.defaults.reason?.trim() || null
    if (reasonIdx !== undefined) {
      const text = cellText(row.cells[reasonIdx] ?? null)
      if (text) {
        if (text.length > 500) notes.push('Reason exceeds 500 characters')
        else reason = text
      }
    }
    if (!reason) notes.push('Reason is blank')

    // Component breakup.
    let monthlyPaise = 0
    const lines: { salaryComponentId: number; monthlyAmount: number }[] = []
    for (const col of componentCols) {
      const compId = col.salaryComponentId!
      const compName = ctx.components.get(compId)?.name ?? `Column ${col.index + 1}`
      const parsed = amountOf(row.cells[col.index] ?? null)
      if ('problem' in parsed) {
        notes.push(`${compName}: ${parsed.problem}`)
        continue
      }
      if (parsed.paise > 0) {
        monthlyPaise += parsed.paise
        lines.push({ salaryComponentId: compId, monthlyAmount: fromPaise(parsed.paise) })
      }
    }

    if (monthlyPaise <= 0 || lines.length === 0) {
      notes.push('Monthly salary components add up to zero')
    }

    const annualCtc = Math.round((monthlyPaise * 12) / 100)
    if (annualCtc > MAX_ANNUAL) notes.push('Annual fixed CTC is beyond what the system accepts')

    if (monthlyPaise > 0 && annualCtc > 0 && annualCtc <= MAX_ANNUAL) {
      const breakupIssue = salaryComponentsService.breakupProblem(lines, annualCtc, ctx.components)
      if (breakupIssue) notes.push(breakupIssue)
    }

    // Optional annual performance / variable pay (whole rupees).
    let performancePayAnnual: number | null = null
    if (variableIdx !== undefined) {
      const cell = row.cells[variableIdx] ?? null
      if (cell !== null) {
        const parsed = amountOf(cell)
        if ('problem' in parsed) {
          notes.push(`Annual variable pay: ${parsed.problem}`)
        } else if (parsed.paise % 100 !== 0) {
          notes.push('Annual variable pay must be in whole rupees')
        } else if (parsed.paise / 100 > MAX_ANNUAL) {
          notes.push('Annual variable pay is beyond what the system accepts')
        } else if (parsed.paise > 0) {
          performancePayAnnual = parsed.paise / 100
        }
      }
    }

    // Cross-check against sheet total columns.
    if (monthlyTotalIdx !== undefined) {
      const cell = row.cells[monthlyTotalIdx] ?? null
      if (cell === null) {
        notes.push('Monthly total is blank')
      } else {
        const parsed = amountOf(cell)
        if ('problem' in parsed) notes.push(`Monthly total: ${parsed.problem}`)
        else if (parsed.paise !== monthlyPaise) {
          notes.push(`Sheet monthly total is ${rupeesText(parsed.paise)}, while components sum to ${rupeesText(monthlyPaise)}`)
        }
      }
    }

    if (annualTotalIdx !== undefined) {
      const cell = row.cells[annualTotalIdx] ?? null
      if (cell === null) {
        notes.push('Annual fixed CTC is blank')
      } else {
        const parsed = amountOf(cell)
        if ('problem' in parsed) notes.push(`Annual fixed CTC: ${parsed.problem}`)
        else if (parsed.paise !== monthlyPaise * 12 && parsed.paise !== annualCtc * 100) {
          notes.push(`Sheet annual fixed CTC is ${rupeesText(parsed.paise)}, while 12 × components is ${rupeesText(monthlyPaise * 12)}`)
        }
      }
    }

    if (notes.length > 0 || !effectiveFrom || !reason) {
      return makeResult('PROBLEM', notes, { effectiveFrom, reason })
    }

    // Compare against the employee's latest saved salary.
    if (latestSalary) {
      const identical = sameSalaryFigures({ annualCtc, performancePayAnnual, lines }, latestSalary)
      if (effectiveFrom <= latestSalary.effectiveFrom) {
        if (effectiveFrom.getTime() === latestSalary.effectiveFrom.getTime() && identical) {
          return makeResult('SAME', [`Already has this exact salary from ${formatDate(effectiveFrom)}`], {
            effectiveFrom,
            reason,
          })
        }
        return makeResult(
          'PROBLEM',
          [`Effective date (${formatDate(effectiveFrom)}) must be after their latest salary (${formatDate(latestSalary.effectiveFrom)})`],
          { effectiveFrom, reason },
        )
      }
      if (identical) {
        return makeResult('SAME', [`Figures match current salary from ${formatDate(latestSalary.effectiveFrom)}`], {
          effectiveFrom,
          reason,
        })
      }
    }

    if (match.byNumber) matchedByNumber++
    const currentMonthlyPaise = latestSalary ? toPaise(Math.round((latestSalary.annualCtc * 100) / 12) / 100) : null
    monthlyTotalPaise += monthlyPaise
    if (currentMonthlyPaise !== null) currentMonthlyTotalPaise += currentMonthlyPaise

    return makeResult('READY', [`Will raise salary revision from ${formatDate(effectiveFrom)}`], {
      effectiveFrom,
      reason,
      figures: {
        annualCtc,
        performancePayAnnual,
        currency: latestSalary?.currency ?? 'INR',
        lines,
        monthlyPaise,
        currentMonthlyPaise,
      },
    })
  })

  return {
    fileProblems: [],
    plans,
    counts,
    matchedByNumber,
    monthlyTotalPaise,
    currentMonthlyTotalPaise,
  }
}

async function readCheckedSheet(file: File, sheet?: string) {
  const grid = await readUploadedSheet(file, sheet)
  if (grid.rows.length > MAX_BULK_REVISION_ROWS) {
    throw new ORPCError('BAD_REQUEST', {
      message: `Upload at most ${MAX_BULK_REVISION_ROWS} rows per file - this sheet has ${grid.rows.length}`,
    })
  }
  return grid
}

// Step 1: inspect headings and suggest column uses.
export async function read(viewer: CurrentUser, input: ReadInput) {
  const grid = await readCheckedSheet(input.file, input.sheet)
  const allComponents = await salaryComponentsService.listSalaryComponents()
  const breakupComponents = allComponents
    .filter((c) => c.kind !== 'DEDUCTION' && !c.enteredMonthly)
    .map((c) => ({ id: c.id, name: c.name }))

  const seenSingleton = new Set<string>()
  const seenCompIds = new Set<number>()
  const columns = columnsOf(grid).map((col) => {
    let suggested = suggestUse(col.heading, col, breakupComponents)
    if (suggested) {
      if (suggested.use === 'COMPONENT') {
        if (seenCompIds.has(suggested.salaryComponentId)) suggested = null
        else seenCompIds.add(suggested.salaryComponentId)
      } else if (AT_MOST_ONCE.includes(suggested.use)) {
        if (seenSingleton.has(suggested.use)) suggested = null
        else seenSingleton.add(suggested.use)
      }
    }
    return { ...col, suggested }
  })

  // Keep `viewer` acknowledged cleanly in audit/access boundary (router already guards all three areas).
  void viewer.employeeId

  return {
    sheets: grid.sheets,
    sheet: grid.sheet,
    headingRow: grid.headingRow,
    rows: grid.rows.length,
    maxRows: MAX_BULK_REVISION_ROWS,
    columns,
    components: breakupComponents,
  }
}

async function analyse(
  viewer: CurrentUser,
  input: Pick<CheckInput, 'file' | 'sheet' | 'effectiveFrom' | 'reason' | 'columns'>,
) {
  const grid = await readCheckedSheet(input.file, input.sheet)
  const [{ employees, formerCodes }, companies, componentRows] = await Promise.all([
    employeesService.listCodesForSheets(),
    companiesService.listCompanies(true),
    salaryComponentsService.listSalaryComponents(),
  ])

  const indiaPayroll = new Map(companies.map((c) => [c.id, c.isIndiaPayroll]))
  const components = new Map(
    componentRows.map((c) => [c.id, { id: c.id, name: c.name, kind: c.kind, enteredMonthly: c.enteredMonthly }]),
  )

  const sees = (person: CandidateEmployee) =>
    employeesService.seesPart(viewer, person, 'SALARY', 'READ') &&
    hasLevelAt(viewer, 'SALARY_CHANGE_REQUEST', employeesService.placementOf(person), 'WRITE')

  // Quick pre-match pass purely to collect candidate employee IDs inside caller access for batched DB reads.
  const preMatchedIds = new Set<number>()
  const codeCol = input.columns.find((c) => c.use === 'EMPLOYEE_CODE')?.index
  const nameCol = input.columns.find((c) => c.use === 'EMPLOYEE_NAME')?.index
  if (codeCol !== undefined) {
    const byId = new Map(employees.map((e) => [e.id, e]))
    const formerPairs = formerCodes
      .map((f) => ({ employeeCode: f.employeeCode, person: byId.get(f.employeeId)! }))
      .filter((f) => Boolean(f.person))
    const pre = whomRowsMean(
      grid.rows.map((r) => ({
        typed: cellText(r.cells[codeCol] ?? null) ?? '',
        name: nameCol === undefined ? null : (cellText(r.cells[nameCol] ?? null) ?? ''),
      })),
      employees,
      formerPairs,
      (e) => employeesService.fullName(e),
      sees,
    )
    for (const m of pre.matches) if (m.person) preMatchedIds.add(m.person.id)
  }

  const candidateIds = [...preMatchedIds]
  const [salaryRows, openByEmployee] = candidateIds.length
    ? await Promise.all([
        employeesService.listSalariesForBulkRevision(candidateIds),
        jobChangesRepository.listOpenByEmployees(candidateIds),
      ])
    : [[], new Map<number, { status: JobChangeStatus; effectiveFrom: Date }>()]

  const salariesByEmployee = new Map<number, ExistingSalarySnapshot[]>()
  for (const row of salaryRows) {
    const list = salariesByEmployee.get(row.employeeId)
    if (list) list.push(row)
    else salariesByEmployee.set(row.employeeId, [row])
  }

  const planned = planBulkRevisions({
    grid,
    columns: input.columns,
    defaults: { effectiveFrom: input.effectiveFrom, reason: input.reason },
    viewerEmployeeId: viewer.employeeId,
    employees,
    formerCodes,
    indiaPayroll,
    components,
    openByEmployee,
    salariesByEmployee,
    sees,
  })

  return { grid, planned }
}

const OUTCOME_PRIORITY: Record<RowOutcome, number> = { PROBLEM: 0, SKIPPED: 1, SAME: 2, READY: 3 }

function publicPlanItems(plans: PlannedRow[]) {
  const ordered = [...plans].sort((a, b) => OUTCOME_PRIORITY[a.outcome] - OUTCOME_PRIORITY[b.outcome] || a.rowNumber - b.rowNumber)
  const items = ordered.slice(0, MAX_LISTED_ITEMS).map((p) => ({
    rowNumber: p.rowNumber,
    typed: p.typed,
    employee: p.employee ? { employeeCode: p.employee.employeeCode, name: p.employee.name } : null,
    effectiveFrom: p.effectiveFrom,
    outcome: p.outcome,
    notes: p.notes,
  }))
  return { items, itemsLeftOut: Math.max(0, plans.length - items.length) }
}

// Step 2: dry-run check, or save (`save: true`) when every row is problem-free.
export async function check(viewer: CurrentUser, input: CheckInput) {
  const { grid, planned } = await analyse(viewer, input)

  if (planned.fileProblems.length > 0) {
    return {
      fileProblems: planned.fileProblems,
      rows: grid.rows.length,
      counts: planned.counts,
      matchedByNumber: 0,
      monthlyTotal: 0,
      currentMonthlyTotal: 0,
      comparableCurrentCount: 0,
      wageRule: null,
      items: [],
      itemsLeftOut: 0,
      saved: undefined as number | undefined,
    }
  }

  const readyPlans = planned.plans.filter((p) => p.outcome === 'READY' && p.employee && p.effectiveFrom && p.reason && p.figures)
  const wageChecks = readyPlans.length
    ? await employeesService.checkWagesOf(readyPlans.map((p) => ({ on: p.effectiveFrom!, lines: p.figures!.lines })))
    : null

  const wageRule = wageChecks
    ? {
        aboveCount: wageChecks.filter((w) => w.above).length,
        above: readyPlans
          .map((p, i) => ({ plan: p, res: wageChecks[i]! }))
          .filter((x) => x.res.above)
          .slice(0, 20)
          .map((x) => ({ rowNumber: x.plan.rowNumber, employee: x.plan.employee ? { employeeCode: x.plan.employee.employeeCode, name: x.plan.employee.name } : null })),
        notEntered: wageChecks.filter((w) => w.share === null).length,
      }
    : null

  let saved: number | undefined
  if (input.save) {
    if (planned.counts.problems > 0) {
      throw new ORPCError('BAD_REQUEST', { message: 'Correct every problem row in the sheet before submitting' })
    }
    if (readyPlans.length === 0) {
      throw new ORPCError('BAD_REQUEST', { message: 'There are no new salary revisions to submit' })
    }

    const readyIds = readyPlans.map((p) => p.employee!.id)
    const created = await prisma.$transaction(
      async (tx) => {
        // Re-verify open changes and latest salary dates inside the transaction to prevent concurrent double submission.
        const [freshOpen, freshSalaries] = await Promise.all([
          jobChangesRepository.listOpenByEmployees(readyIds, tx),
          employeesService.listSalariesForBulkRevision(readyIds, tx),
        ])
        const latestDateByEmp = new Map<number, Date>()
        for (const row of freshSalaries) {
          if (!latestDateByEmp.has(row.employeeId)) latestDateByEmp.set(row.employeeId, row.effectiveFrom)
        }

        const raised: { approvalId: number; outcome: Awaited<ReturnType<typeof approvalsService.raiseRequest>>['outcome'] }[] = []
        for (const p of readyPlans) {
          const emp = p.employee!
          if (freshOpen.has(emp.id)) {
            throw new ORPCError('CONFLICT', {
              message: `${emp.employeeCode} now has another open job or salary change - re-check the sheet first`,
            })
          }
          const latestDate = latestDateByEmp.get(emp.id)
          if (latestDate && p.effectiveFrom! <= latestDate) {
            throw new ORPCError('CONFLICT', {
              message: `${emp.employeeCode} now has a salary from ${formatDate(latestDate)} - re-check the sheet first`,
            })
          }

          const summary = `Salary revision from ${formatDate(p.effectiveFrom!)}: Salary`
          const approval = await approvalsService.raiseRequest(
            {
              feature: 'JOB_CHANGE',
              kinds: ['SALARY_REVISION'],
              employeeId: emp.id,
              requestedById: viewer.employeeId,
              summary,
              target: null,
            },
            tx,
          )
          const record = await jobChangesRepository.create(
            {
              employeeId: emp.id,
              approvalRequestId: approval.id,
              effectiveFrom: p.effectiveFrom!,
              kind: 'SALARY_REVISION',
              reason: p.reason!,
              companyId: null,
              changedFields: [],
            },
            viewer.employeeId,
            tx,
          )
          await jobChangesRepository.createSalary(
            record.id,
            {
              annualCtc: p.figures!.annualCtc,
              performancePayAnnual: p.figures!.performancePayAnnual,
              currency: p.figures!.currency,
              // a sheet's breakup records no structure (2026-12-19)
              salaryStructureId: null,
              lines: p.figures!.lines,
            },
            viewer.employeeId,
            tx,
          )
          raised.push({ approvalId: approval.id, outcome: approval.outcome })
        }
        return raised
      },
      { timeout: 120_000, maxWait: 10_000 },
    )

    // Notify and run post-approval apply hooks outside the transaction in small batches.
    for (let i = 0; i < created.length; i += 10) {
      await Promise.all(
        created.slice(i, i + 10).map((item) => approvalsService.finishAndNotify(item.approvalId, item.outcome)),
      )
    }
    saved = created.length
  }

  const { items, itemsLeftOut } = publicPlanItems(planned.plans)
  const comparableCurrentCount = readyPlans.filter((p) => p.figures?.currentMonthlyPaise !== null).length

  return {
    fileProblems: [],
    rows: grid.rows.length,
    counts: planned.counts,
    matchedByNumber: planned.matchedByNumber,
    monthlyTotal: fromPaise(planned.monthlyTotalPaise),
    currentMonthlyTotal: fromPaise(planned.currentMonthlyTotalPaise),
    comparableCurrentCount,
    wageRule,
    items,
    itemsLeftOut,
    saved,
  }
}

const OUTCOME_LABEL: Record<RowOutcome, string> = {
  READY: 'Ready to submit',
  SAME: 'Already same',
  SKIPPED: 'Left out',
  PROBLEM: 'To correct',
}

// Step 3: full row-by-row check workbook (no salary figures, outside-access masked as unknown).
export async function report(viewer: CurrentUser, input: ReportInput) {
  const { planned } = await analyse(viewer, input)
  if (planned.fileProblems.length > 0) {
    throw new ORPCError('BAD_REQUEST', { message: planned.fileProblems[0]! })
  }
  return reportFile(
    [
      reportSheet('Bulk revision check', planned.plans, [
        { header: 'Row', value: (r) => r.rowNumber, width: 8 },
        { header: 'Typed number', value: (r) => r.typed, text: true, width: 16 },
        { header: 'Employee code', value: (r) => r.employee?.employeeCode ?? null, text: true, width: 16 },
        { header: 'Employee', value: (r) => r.employee?.name ?? null, width: 26 },
        { header: 'Effective from', value: (r) => r.effectiveFrom, date: true, width: 14 },
        { header: 'Status', value: (r) => OUTCOME_LABEL[r.outcome], width: 18 },
        { header: 'Notes', value: (r) => r.notes.join(' | '), width: 52 },
      ]),
    ],
    {
      title: 'Bulk salary increments - check report',
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: 'Every row checked against Request salary changes Edit, Salary View and Employees View. Salary figures are omitted.',
    },
    'bulk-salary-revisions-check',
  )
}
