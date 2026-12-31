import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { levelOver, scopeOf } from '#core/auth/scope'
import { formatDate } from '#shared/utils/dates'
import type { StatutoryParameter, StatutoryRole, StatutoryScheme } from '#core/db/prisma'
import { reportFile, reportSheet } from '#core/excel/report'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { loansService } from '#modules/loans'
import { companiesService, salaryComponentsService, workLocationsService } from '#modules/organization'
import { taxYearOf } from '../deductions/deductions.service.js'
import * as outsideRepository from '../outside/outside.repository.js'
import * as statutoryRepository from '../statutory/statutory.repository.js'
import * as statutoryService from '../statutory/statutory.service.js'
import * as taxDeclarationsRepository from '../tax-declarations/tax-declarations.repository.js'
import type { GapKind, ReadinessExportInput, ReadinessInput } from './readiness.schema.js'

const REQUIRED_PARAMS: [StatutoryParameter, string][] = [
  ['PF_EMPLOYEE_RATE', 'PF employee rate (%)'],
  ['PF_EMPLOYER_RATE', 'PF employer rate (%)'],
  ['EPS_RATE', 'EPS rate (%)'],
  ['EDLI_RATE', 'EDLI rate (%)'],
  ['PF_WAGE_CEILING', 'PF wage ceiling'],
  ['EPS_AGE_LIMIT', 'EPS age limit'],
  ['ESIC_EMPLOYEE_RATE', 'ESIC employee rate (%)'],
  ['ESIC_EMPLOYER_RATE', 'ESIC employer rate (%)'],
  ['ESIC_WAGE_CEILING', 'ESIC wage ceiling'],
  ['ESIC_WAGE_CEILING_DISABLED', 'ESIC ceiling (disabled)'],
  ['WAGES_MIN_SHARE', 'Minimum statutory wage share (%)'],
  ['TAX_STANDARD_DEDUCTION', 'New-regime standard deduction'],
  ['TAX_REBATE_INCOME_LIMIT', 'New-regime rebate limit'],
  ['TAX_REBATE_MAX', 'New-regime max rebate'],
  ['TAX_CESS_RATE', 'Health & education cess (%)'],
  ['TAX_SURCHARGE_FROM', 'Surcharge threshold'],
]

const REQUIRED_STATUTORY_ROLES: [StatutoryRole, string][] = [
  ['PF_EMPLOYEE', 'Employee PF'],
  ['PF_EMPLOYER', 'Employer PF'],
  ['EPS', 'Employer EPS'],
  ['EDLI', 'Employer EDLI'],
  ['ESIC_EMPLOYEE', 'Employee ESIC'],
  ['ESIC_EMPLOYER', 'Employer ESIC'],
  ['PROFESSIONAL_TAX', 'Professional Tax'],
  ['LWF_EMPLOYEE', 'Employee LWF'],
  ['LWF_EMPLOYER', 'Employer LWF'],
  ['INCOME_TAX', 'Income Tax (TDS)'],
]

const GROUP_DUE_SCHEMES: [StatutoryScheme, string][] = [
  ['PF', 'PF deposit due date'],
  ['ESIC', 'ESIC deposit due date'],
  ['INCOME_TAX', 'Salary TDS due date'],
  ['INCOME_TAX_FEES', 'Consultant fees TDS due date'],
]

export type Standing = 'READY' | 'PARTIAL' | 'MISSING'

export type SetupCheckItem = {
  key: string
  category: 'Statutory' | 'Tax & Loans' | 'Organization' | 'Operations'
  title: string
  standing: Standing
  detail: string
  missingItems: string[]
  setupPath: string
}

export type SetupAuditContext = {
  payMonth: Date
  periodTo: Date
  taxYearFrom: Date
  rates: Awaited<ReturnType<typeof statutoryService.loadSettings>>['rates']
  ptSlabs: Awaited<ReturnType<typeof statutoryService.loadSettings>>['ptSlabs']
  lwf: Awaited<ReturnType<typeof statutoryService.loadSettings>>['lwf']
  taxSlabs: Awaited<ReturnType<typeof statutoryService.loadSettings>>['taxSlabs']
  dueDates: Awaited<ReturnType<typeof statutoryService.loadDueDates>>
  claimHeadsCount: number
  hasPayrollSetting: boolean
  taxYearSettingPresent: boolean
  activeIndiaStates: string[]
  locationsMissingState: string[]
  components: {
    name: string
    kind: string
    pfWage: boolean
    enteredMonthly: boolean
    statutoryRole: StatutoryRole | null
    taxRole: string | null
  }[]
  companiesWithMissingPayRunChain: string[]
  attendanceLockedSince: Date | null
  holidayCount: number
  loanTypeCount: number
}

// Evaluates pre-payroll statutory, organization, and operational prerequisites cleanly without mutating settings.
export function buildSetupChecklist(ctx: SetupAuditContext): SetupCheckItem[] {
  const missingParams = REQUIRED_PARAMS.filter(([p]) => statutoryService.valueOn(ctx.rates, p, ctx.periodTo) === null).map(([, label]) => label)
  const ratesItem: SetupCheckItem = {
    key: 'statutory_rates',
    category: 'Statutory',
    title: 'Statutory rates, ceilings & wage share',
    standing: missingParams.length === 0 ? 'READY' : missingParams.length === REQUIRED_PARAMS.length ? 'MISSING' : 'PARTIAL',
    detail:
      missingParams.length === 0
        ? `All ${REQUIRED_PARAMS.length} required EPF, ESIC, wage-share, and base tax parameters are in force on ${formatDate(ctx.periodTo)}.`
        : `${missingParams.length} of ${REQUIRED_PARAMS.length} statutory parameters are not in force on ${formatDate(ctx.periodTo)}.`,
    missingItems: missingParams,
    setupPath: '/manage/payroll/statutory?tab=rates',
  }

  const missingPtStates = ctx.activeIndiaStates.filter((s) => !statutoryService.ptSlabsOn(ctx.ptSlabs, s, ctx.periodTo))
  const missingLwfStates = ctx.activeIndiaStates.filter((s) => !statutoryService.lwfOn(ctx.lwf, s, ctx.periodTo))
  const ptLwfGaps = [
    ...ctx.locationsMissingState.map((loc) => `Work location missing State: ${loc}`),
    ...missingPtStates.map((s) => `No PT slabs (or nil slab) for state ${s}`),
    ...missingLwfStates.map((s) => `No LWF rule (or nil row) for state ${s}`),
  ]
  const stateItem: SetupCheckItem = {
    key: 'pt_lwf_states',
    category: 'Statutory',
    title: 'Work-location States, PT slabs & LWF',
    standing:
      ptLwfGaps.length === 0
        ? 'READY'
        : missingPtStates.length === ctx.activeIndiaStates.length && missingLwfStates.length === ctx.activeIndiaStates.length
          ? 'MISSING'
          : 'PARTIAL',
    detail:
      ptLwfGaps.length === 0
        ? `Covered across all ${ctx.activeIndiaStates.length} active Indian States with work locations.`
        : `${ptLwfGaps.length} State / slab gaps across ${ctx.activeIndiaStates.length} active Indian States.`,
    missingItems: ptLwfGaps,
    setupPath: '/manage/payroll/statutory?tab=pt',
  }

  const hasNewSlabs = !!statutoryService.taxSlabsFor(ctx.taxSlabs, 'NEW', ctx.taxYearFrom)
  const hasOldSlabs = !!statutoryService.taxSlabsFor(ctx.taxSlabs, 'OLD', ctx.taxYearFrom)
  const taxMissing: string[] = [
    ...(hasNewSlabs ? [] : [`New-regime tax slabs (${ctx.taxYearFrom.getUTCFullYear()}-${String(ctx.taxYearFrom.getUTCFullYear() + 1).slice(-2)})`]),
    ...(hasOldSlabs ? [] : [`Old-regime tax slabs (${ctx.taxYearFrom.getUTCFullYear()}-${String(ctx.taxYearFrom.getUTCFullYear() + 1).slice(-2)})`]),
    ...(ctx.taxYearSettingPresent ? [] : ['Tax regime & proof declaration window']),
    ...(ctx.claimHeadsCount > 0 ? [] : ['Income-tax deduction claim heads']),
  ]
  const taxItem: SetupCheckItem = {
    key: 'income_tax_slabs',
    category: 'Tax & Loans',
    title: 'Income-tax slabs, regime window & claim heads',
    standing: taxMissing.length === 0 ? 'READY' : !hasNewSlabs && !hasOldSlabs && !ctx.taxYearSettingPresent ? 'MISSING' : 'PARTIAL',
    detail:
      taxMissing.length === 0
        ? `New & Old regime slabs, tax year window, and ${ctx.claimHeadsCount} claim heads configured.`
        : `${taxMissing.length} tax-year configuration items missing before automated TDS & employee declarations work.`,
    missingItems: taxMissing,
    setupPath: '/manage/payroll/statutory?tab=tax',
  }

  const dueMissing: string[] = [
    ...GROUP_DUE_SCHEMES.filter(([scheme]) => !statutoryService.dueOn(ctx.dueDates, scheme, null, ctx.payMonth)).map(([, label]) => label),
    ...ctx.activeIndiaStates
      .filter((st) => !statutoryService.dueOn(ctx.dueDates, 'PROFESSIONAL_TAX', st, ctx.payMonth))
      .map((st) => `PT deposit due date (${st})`),
  ]
  const dueItem: SetupCheckItem = {
    key: 'deposit_due_dates',
    category: 'Statutory',
    title: 'Statutory deposit due dates',
    standing: dueMissing.length === 0 ? 'READY' : ctx.dueDates.length === 0 ? 'MISSING' : 'PARTIAL',
    detail:
      dueMissing.length === 0
        ? 'PF, ESIC, TDS, and active State PT deposit due dates are set.'
        : `${dueMissing.length} deposit due dates missing (needed for statutory deposit trackers).`,
    missingItems: dueMissing,
    setupPath: '/manage/payroll/statutory?tab=due',
  }

  const settingsItem: SetupCheckItem = {
    key: 'payroll_settings',
    category: 'Statutory',
    title: 'Payroll tolerances & payment/arrears settings',
    standing: ctx.hasPayrollSetting ? 'READY' : 'PARTIAL',
    detail: ctx.hasPayrollSetting
      ? 'Saved explicit payroll settings (variance alerts, due days, arrears look-back).'
      : 'Using system defaults; confirm explicit tolerances with Finance before finalising pay runs.',
    missingItems: ctx.hasPayrollSetting ? [] : ['Save explicit payroll settings on Statutory settings -> Run settings'],
    setupPath: '/manage/payroll/statutory?tab=settings',
  }

  const roles = new Set(ctx.components.map((c) => c.statutoryRole).filter(Boolean))
  const taxRoles = new Set(ctx.components.map((c) => c.taxRole).filter(Boolean))
  const compMissing: string[] = [
    ...REQUIRED_STATUTORY_ROLES.filter(([r]) => !roles.has(r)).map(([, label]) => `Statutory role missing: ${label}`),
    ...(ctx.components.some((c) => c.kind === 'EARNING' && c.pfWage) ? [] : ['Mark "PF wage" on Basic or applicable earnings']),
    ...(taxRoles.has('HOUSE_RENT_SALARY') ? [] : ['Tax role HOUSE_RENT_SALARY not marked on Basic']),
    ...(taxRoles.has('HOUSE_RENT_ALLOWANCE') ? [] : ['Tax role HOUSE_RENT_ALLOWANCE not marked on HRA']),
  ]
  const perfBonus = ctx.components.find((c) => c.name.toLowerCase() === 'performance bonus' && !c.enteredMonthly)
  const perfNote = perfBonus ? ' · Note: Performance Bonus has "entered monthly" off' : ''
  const compItem: SetupCheckItem = {
    key: 'salary_components',
    category: 'Organization',
    title: 'Salary components & statutory mappings',
    standing: compMissing.length === 0 ? 'READY' : 'PARTIAL',
    detail:
      compMissing.length === 0
        ? `All statutory deductions, employer shares, and HRA tax roles are mapped${perfNote}.`
        : `${compMissing.length} salary component configuration gaps${perfNote}.`,
    missingItems: compMissing,
    setupPath: '/manage/organization?tab=components',
  }

  const opsMissing: string[] = [
    ...ctx.companiesWithMissingPayRunChain.map((c) => `Pay-run approval chain switched off or empty: ${c}`),
    ...(ctx.holidayCount > 0 ? [] : [`No holidays configured for ${ctx.payMonth.getUTCFullYear()}`]),
    ...(ctx.loanTypeCount > 0 ? [] : ['No active Loan / Advance types configured']),
  ]
  const opsItem: SetupCheckItem = {
    key: 'operations_setup',
    category: 'Operations',
    title: 'Approval chains, holidays & loan types',
    standing: opsMissing.length === 0 ? 'READY' : 'PARTIAL',
    detail: [
      ctx.attendanceLockedSince ? `Attendance locked (${formatDate(ctx.attendanceLockedSince)})` : 'Attendance month not locked yet',
      `${ctx.holidayCount} holidays in ${ctx.payMonth.getUTCFullYear()}`,
      `${ctx.loanTypeCount} active loan types`,
    ].join(' · '),
    missingItems: opsMissing,
    setupPath: '/manage/attendance/setup?tab=holidays',
  }

  return [ratesItem, stateItem, taxItem, dueItem, settingsItem, compItem, opsItem]
}

export type ReadinessEmployeeFact = {
  id: number
  employeeCode: string
  firstName: string
  middleName: string | null
  lastName: string | null
  status: string
  companyId: number
  plantId: number
  departmentId: number
  workLocationId: number | null
  company: { id: number; code: string; name: string }
  plant: { id: number; plantCode: string; name: string }
  department: { id: number; name: string }
  workLocation: { id: number; name: string; stateCode: string | null; countryCode: string } | null
  statutory: { pfApplicable: boolean; uan: string | null; esicIpNumber: string | null } | null
  hasDob: boolean
  hasSalary: boolean
  salaryCurrency: string | null
  hasPan: boolean
  hasAadhaar: boolean
  bankState: 'MISSING' | 'INCOMPLETE' | 'COMPLETE'
}

export type AuditedEmployeeRow = {
  employeeCode: string
  name: string
  status: string
  company: { id: number; code: string; name: string }
  plant: { id: number; plantCode: string; name: string }
  department: string
  workLocation: string | null
  gaps: GapKind[]
  notes: string[]
}

// Helper removed; consolidated below.

const defaultPayMonth = () => {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
}

async function computeReadiness(viewer: CurrentUser, input?: ReadinessExportInput) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  const payMonth = input?.payMonth ?? defaultPayMonth()
  const period = await attendanceService.getPayrollPeriod(payMonth.getUTCFullYear(), payMonth.getUTCMonth() + 1)
  const taxYearFrom = taxYearOf(payMonth)

  const allCompanies = await companiesService.listCompanies()
  const visibleIndiaCompanies = allCompanies.filter(
    (c) => c.isIndiaPayroll && levelOver(viewer, 'PAYROLL', { companyId: c.id, plantId: null, departmentId: null }) !== undefined,
  )
  if (input?.companyId !== undefined && !visibleIndiaCompanies.some((c) => c.id === input.companyId)) {
    throw new ORPCError('NOT_FOUND', { message: 'Company not found within Payroll access' })
  }
  const targetCompanies = input?.companyId !== undefined
    ? visibleIndiaCompanies.filter((c) => c.id === input.companyId)
    : visibleIndiaCompanies
  const targetCompanyIds = targetCompanies.map((c) => c.id)

  const [
    settings,
    dueDates,
    payrollSetting,
    taxYearSetting,
    workLocations,
    components,
    lock,
    holidays,
    loanTypes,
    chainResults,
  ] = await Promise.all([
    statutoryService.loadSettings(),
    statutoryService.loadDueDates(),
    statutoryRepository.findPayrollSetting(),
    taxDeclarationsRepository.findSetting(taxYearFrom),
    workLocationsService.listWorkLocations({}),
    salaryComponentsService.listSalaryComponents(),
    attendanceService.payrollLockOf(period.from, period.to),
    attendanceService.listHolidays(payMonth.getUTCFullYear()),
    loansService.listTypes(viewer, {}),
    Promise.all(
      targetCompanies.map(async (c) => ({
        name: `${c.code} · ${c.name}`,
        hasChain: await approvalsService.hasApprovalChainFor(['PAY_RUN'], c.id),
      })),
    ),
  ])

  const activeIndiaLocations = workLocations.filter((l) => l.countryCode === 'IN')
  const activeIndiaStates = [...new Set(activeIndiaLocations.map((l) => l.stateCode).filter((s): s is string => !!s))].sort()
  const locationsMissingState = activeIndiaLocations.filter((l) => !l.stateCode).map((l) => l.name)

  const checklist = buildSetupChecklist({
    payMonth,
    periodTo: period.to,
    taxYearFrom,
    rates: settings.rates,
    ptSlabs: settings.ptSlabs,
    lwf: settings.lwf,
    taxSlabs: settings.taxSlabs,
    dueDates,
    claimHeadsCount: settings.claimHeads.length,
    hasPayrollSetting: !!payrollSetting,
    taxYearSettingPresent: !!taxYearSetting,
    activeIndiaStates,
    locationsMissingState,
    components,
    companiesWithMissingPayRunChain: chainResults.filter((c) => !c.hasChain).map((c) => c.name),
    attendanceLockedSince: lock?.lockedAt ?? null,
    holidayCount: holidays.length,
    loanTypeCount: loanTypes.length,
  })

  const canAuditEmployees = Boolean(viewer.access.EMPLOYEES) && targetCompanyIds.length > 0
  // (nobody paid outside HRMS in the month: their pay is not worked out here - 2026-12-31)
  const outside = (await outsideRepository.outsideIn([payMonth])).get(payMonth.getTime())!
  const empFacts = canAuditEmployees
    ? (await employeesService.listReadinessFacts(scopeOf(viewer, 'EMPLOYEES', 'READ'), targetCompanyIds, period.to)).filter((e) => !outside.has(e.id))
    : []

  const audited = auditEmployeeReadiness(empFacts, {
    seesSalary: (e) => employeesService.seesPart(viewer, e, 'SALARY', 'READ'),
    seesIdsBank: (e) => employeesService.seesPart(viewer, e, 'EMPLOYEE_IDS_BANK', 'READ'),
    seesPersonal: (e) => employeesService.seesPart(viewer, e, 'EMPLOYEE_PERSONAL_DETAILS', 'READ'),
  })

  const searchLower = input?.search?.toLowerCase()
  const filteredRows = audited.rows.filter((row) => {
    if (input?.gap && !row.gaps.includes(input.gap)) return false
    if (!searchLower) return true
    return (
      row.employeeCode.toLowerCase().includes(searchLower) ||
      row.name.toLowerCase().includes(searchLower) ||
      row.department.toLowerCase().includes(searchLower) ||
      (row.workLocation?.toLowerCase().includes(searchLower) ?? false)
    )
  })

  return {
    payMonth,
    period,
    taxYearFrom,
    companies: visibleIndiaCompanies.map((c) => ({ id: c.id, code: c.code, name: c.name })),
    checklist,
    canAuditEmployees,
    totalChecked: audited.totalChecked,
    employeesWithGaps: audited.employeesWithGaps,
    counts: audited.counts,
    filteredRows,
  }
}

// Audits active India-payroll employee records strictly respecting per-area access (Salary, IDs & bank, Personal).
export function auditEmployeeReadiness(
  facts: ReadinessEmployeeFact[],
  access: {
    seesSalary: (e: ReadinessEmployeeFact) => boolean
    seesIdsBank: (e: ReadinessEmployeeFact) => boolean
    seesPersonal: (e: ReadinessEmployeeFact) => boolean
  },
) {
  const counts: Record<GapKind, number> = {
    NO_SALARY: 0,
    NO_WORK_LOCATION: 0,
    NO_PAN: 0,
    NO_AADHAAR: 0,
    NO_BANK: 0,
    NO_UAN: 0,
    NO_DOB: 0,
  }
  const checkedCount: Record<GapKind, number> = {
    NO_SALARY: 0,
    NO_WORK_LOCATION: 0,
    NO_PAN: 0,
    NO_AADHAAR: 0,
    NO_BANK: 0,
    NO_UAN: 0,
    NO_DOB: 0,
  }

  const rows: AuditedEmployeeRow[] = []
  for (const emp of facts) {
    const gaps: GapKind[] = []
    const notes: string[] = []

    checkedCount.NO_WORK_LOCATION++
    if (!emp.workLocation) {
      gaps.push('NO_WORK_LOCATION')
      counts.NO_WORK_LOCATION++
      notes.push('No work location assigned')
    } else if (emp.workLocation.countryCode === 'IN' && !emp.workLocation.stateCode) {
      gaps.push('NO_WORK_LOCATION')
      counts.NO_WORK_LOCATION++
      notes.push(`Work location "${emp.workLocation.name}" is missing a State code`)
    }

    if (access.seesSalary(emp)) {
      checkedCount.NO_SALARY++
      if (!emp.hasSalary) {
        gaps.push('NO_SALARY')
        counts.NO_SALARY++
        notes.push('No salary structure saved on or before period end')
      }
    }

    if (access.seesIdsBank(emp)) {
      checkedCount.NO_PAN++
      checkedCount.NO_AADHAAR++
      checkedCount.NO_BANK++
      if (!emp.hasPan) {
        gaps.push('NO_PAN')
        counts.NO_PAN++
        notes.push('Missing PAN')
      }
      if (!emp.hasAadhaar) {
        gaps.push('NO_AADHAAR')
        counts.NO_AADHAAR++
        notes.push('Missing Aadhaar')
      }
      if (emp.statutory?.pfApplicable) {
        checkedCount.NO_UAN++
        if (!emp.statutory.uan) {
          gaps.push('NO_UAN')
          counts.NO_UAN++
          notes.push('PF applicable without UAN')
        }
      }
      if (emp.bankState === 'MISSING') {
        gaps.push('NO_BANK')
        counts.NO_BANK++
        notes.push('No salary bank account')
      } else if (emp.bankState === 'INCOMPLETE') {
        gaps.push('NO_BANK')
        counts.NO_BANK++
        notes.push('Salary bank account missing IFSC or account holder name')
      }
    }

    if (access.seesPersonal(emp)) {
      checkedCount.NO_DOB++
      if (!emp.hasDob) {
        gaps.push('NO_DOB')
        counts.NO_DOB++
        notes.push('Missing date of birth')
      }
    }

    if (gaps.length > 0) {
      rows.push({
        employeeCode: emp.employeeCode,
        name: employeesService.fullName(emp),
        status: emp.status,
        company: emp.company,
        plant: emp.plant,
        department: emp.department.name,
        workLocation: emp.workLocation?.name ?? null,
        gaps,
        notes,
      })
    }
  }

  return {
    totalChecked: facts.length,
    employeesWithGaps: rows.length,
    counts: {
      NO_WORK_LOCATION: counts.NO_WORK_LOCATION,
      NO_SALARY: checkedCount.NO_SALARY > 0 ? counts.NO_SALARY : null,
      NO_PAN: checkedCount.NO_PAN > 0 ? counts.NO_PAN : null,
      NO_AADHAAR: checkedCount.NO_AADHAAR > 0 ? counts.NO_AADHAAR : null,
      NO_BANK: checkedCount.NO_BANK > 0 ? counts.NO_BANK : null,
      NO_UAN: checkedCount.NO_PAN > 0 ? counts.NO_UAN : null,
      NO_DOB: checkedCount.NO_DOB > 0 ? counts.NO_DOB : null,
    },
    rows,
  }
}

export async function getReadiness(viewer: CurrentUser, input?: ReadinessInput) {
  const page = input?.page ?? 1
  const pageSize = input?.pageSize ?? 50
  const result = await computeReadiness(viewer, input)
  const start = (page - 1) * pageSize
  return {
    payMonth: result.payMonth,
    period: result.period,
    taxYearFrom: result.taxYearFrom,
    companies: result.companies,
    checklist: result.checklist,
    canAuditEmployees: result.canAuditEmployees,
    totalChecked: result.totalChecked,
    employeesWithGaps: result.employeesWithGaps,
    counts: result.counts,
    items: result.filteredRows.slice(start, start + pageSize),
    total: result.filteredRows.length,
    page,
    pageSize,
  }
}

export async function exportReadiness(viewer: CurrentUser, input?: ReadinessExportInput) {
  const result = await computeReadiness(viewer, input)
  if (result.filteredRows.length > 20_000) {
    throw new ORPCError('BAD_REQUEST', { message: 'This report exceeds 20,000 rows. Filter by company or gap kind first.' })
  }
  const companyLabel = input?.companyId
    ? (result.companies.find((c) => c.id === input.companyId)?.name ?? String(input.companyId))
    : 'All within Payroll scope'

  return reportFile(
    [
      reportSheet('Setup checklist', result.checklist, [
        { header: 'Category', value: (r) => r.category, width: 14 },
        { header: 'Check', value: (r) => r.title, width: 34 },
        { header: 'Status', value: (r) => r.standing, width: 12 },
        { header: 'Summary', value: (r) => r.detail, width: 46 },
        { header: 'Action items', value: (r) => r.missingItems.join(' | '), width: 56 },
      ]),
      reportSheet('Employee follow-up', result.filteredRows, [
        { header: 'Employee code', value: (r) => r.employeeCode, text: true, width: 15 },
        { header: 'Employee', value: (r) => r.name, width: 26 },
        { header: 'Status', value: (r) => r.status, width: 12 },
        { header: 'Company', value: (r) => r.company.code, width: 12 },
        { header: 'Plant', value: (r) => `${r.plant.plantCode} · ${r.plant.name}`, width: 28 },
        { header: 'Department', value: (r) => r.department, width: 22 },
        { header: 'Work location', value: (r) => r.workLocation ?? 'Not set', width: 22 },
        { header: 'Missing / follow-up items', value: (r) => r.notes.join(' | '), width: 52 },
      ]),
    ],
    {
      title: 'Payroll readiness & employee follow-up',
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: 'India-payroll configuration readiness plus missing salary/location/KYC/bank flags within the caller’s Employees, Salary, Personal, and IDs & bank scope. No salary or ID numbers included.',
      filters: [
        { label: 'Pay month', value: formatDate(result.payMonth) },
        { label: 'Company', value: companyLabel },
        { label: 'Gap filter', value: input?.gap ?? 'All gaps' },
        { label: 'Search', value: input?.search || 'None' },
      ],
    },
    `payroll-readiness-${formatDate(result.payMonth)}`,
  )
}
