import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { hasLevelAt } from '#core/auth/scope'
import { row, userWith } from '../../../../tests/helpers/users.js'
import {
  planBulkRevisions,
  suggestUse,
  type BreakupComponentInfo,
  type CandidateEmployee,
  type ColumnChoice,
  type ExistingSalarySnapshot,
} from './bulk-revisions.service.js'

const mocks = vi.hoisted(() => ({
  readUploadedSheet: vi.fn(),
  listCodesForSheets: vi.fn(),
  listSalariesForBulkRevision: vi.fn(),
  checkWagesOf: vi.fn(),
  listCompanies: vi.fn(),
  listSalaryComponents: vi.fn(),
  listOpenByEmployees: vi.fn(),
  createChange: vi.fn(),
  createSalary: vi.fn(),
  raiseRequest: vi.fn(),
  finishAndNotify: vi.fn(),
  tx: vi.fn(),
}))

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

const emp = (id: number, code: string, firstName: string, lastName: string, over: Partial<CandidateEmployee> = {}): CandidateEmployee => ({
  id,
  employeeCode: code,
  firstName,
  middleName: null,
  lastName,
  status: 'ACTIVE',
  companyId: 1,
  plantId: 10,
  departmentId: 100,
  dateOfJoining: day('2024-01-01'),
  dateOfLeaving: null,
  ...over,
})

const components = new Map<number, BreakupComponentInfo>([
  [1, { id: 1, name: 'Basic', kind: 'EARNING', enteredMonthly: false }],
  [2, { id: 2, name: 'HRA', kind: 'EARNING', enteredMonthly: false }],
  [3, { id: 3, name: 'Perf Bonus', kind: 'EARNING', enteredMonthly: true }],
  [4, { id: 4, name: 'PF Employee', kind: 'DEDUCTION', enteredMonthly: false }],
])

describe('bulk-revisions pure planner', () => {
  it('suggestUse classifies employee code, name, effective date, reason, variable pay, and exact breakup components', () => {
    const breakup = [{ id: 1, name: 'Basic' }, { id: 2, name: 'House Rent Allowance' }]
    const num = { filled: 10, numeric: 10 }
    const txt = { filled: 10, numeric: 0 }

    expect(suggestUse('Employee No', txt, breakup)).toEqual({ use: 'EMPLOYEE_CODE' })
    expect(suggestUse('Employee Name', txt, breakup)).toEqual({ use: 'EMPLOYEE_NAME' })
    expect(suggestUse('Effective From', txt, breakup)).toEqual({ use: 'EFFECTIVE_FROM' })
    expect(suggestUse('W.E.F', { filled: 10, numeric: 0 }, breakup)).toEqual({ use: 'EFFECTIVE_FROM' })
    expect(suggestUse('Increment Reason', txt, breakup)).toEqual({ use: 'REASON' })
    expect(suggestUse('Remarks', txt, breakup)).toEqual({ use: 'IGNORE' })
    expect(suggestUse('BASIC - Monthly', num, breakup)).toEqual({ use: 'COMPONENT', salaryComponentId: 1 })
    expect(suggestUse('HOUSE RENT ALLOWANCE - Monthly', num, breakup)).toEqual({ use: 'COMPONENT', salaryComponentId: 2 })
    expect(suggestUse('Full Performance Bonus', num, breakup)).toEqual({ use: 'ANNUAL_VARIABLE' })
    expect(suggestUse('Gross - Monthly', num, breakup)).toBeNull()
    expect(suggestUse('Unused Empty', { filled: 0, numeric: 0 }, breakup)).toEqual({ use: 'IGNORE' })
  })

  it('requires defaults or sheet columns for effective date and reason, and at least one sheet total', () => {
    const viewer = userWith({ id: 99, employeeCode: 'MGR1' }, [
      { access: { EMPLOYEES: 'READ', SALARY: 'READ', SALARY_CHANGE_REQUEST: 'WRITE' }, rows: [row(1, null, null, 'WRITE')] },
    ])
    const grid = { headings: ['Code', 'Basic', 'Monthly Total'], rows: [{ rowNumber: 2, cells: ['RML1', 20000, 20000] }] }
    const cols: ColumnChoice[] = [
      { index: 0, use: 'EMPLOYEE_CODE' },
      { index: 1, use: 'COMPONENT', salaryComponentId: 1 },
      { index: 2, use: 'MONTHLY_TOTAL' },
    ]
    const out = planBulkRevisions({
      grid,
      columns: cols,
      defaults: {},
      viewerEmployeeId: 99,
      employees: [emp(1, 'RML1', 'Asha', 'Verma')],
      formerCodes: [],
      indiaPayroll: new Map([[1, true]]),
      components,
      openByEmployee: new Map(),
      salariesByEmployee: new Map(),
      sees: (e) => hasLevelAt(viewer, 'SALARY_CHANGE_REQUEST', { companyId: e.companyId, plantId: e.plantId, departmentId: e.departmentId }, 'WRITE'),
    })
    expect(out.fileProblems).toEqual([
      'Give a default "Effective from" date, or map an Effective from column in the sheet',
      'Give a default reason, or map a Reason column in the sheet',
    ])

    const noTotalOut = planBulkRevisions({
      grid: { headings: ['Code', 'Basic'], rows: [{ rowNumber: 2, cells: ['RML1', 20000] }] },
      columns: [
        { index: 0, use: 'EMPLOYEE_CODE' },
        { index: 1, use: 'COMPONENT', salaryComponentId: 1 },
      ],
      defaults: { effectiveFrom: day('2026-04-01'), reason: 'Annual increment' },
      viewerEmployeeId: 99,
      employees: [emp(1, 'RML1', 'Asha', 'Verma')],
      formerCodes: [],
      indiaPayroll: new Map([[1, true]]),
      components,
      openByEmployee: new Map(),
      salariesByEmployee: new Map(),
      sees: () => true,
    })
    expect(noTotalOut.fileProblems).toContain(
      'Choose the monthly total or annual fixed CTC column so each row matches your sheet total',
    )
  })

  it('masks outside-scope people, skips self/exited/open/non-INR, validates dates/totals/identical rows, and prepares READY rows', () => {
    const viewer = userWith({ id: 1, employeeCode: 'SELF1' }, [
      { access: { EMPLOYEES: 'READ', SALARY: 'READ', SALARY_CHANGE_REQUEST: 'WRITE' }, rows: [row(1, null, null, 'WRITE'), row(3, null, null, 'WRITE')] },
    ])
    const selfEmp = emp(1, 'SELF1', 'Reviewer', 'Self')
    const validEmp = emp(2, 'RML0002', 'Asha', 'Verma')
    const openEmp = emp(3, 'RML0003', 'Vikram', 'Rao')
    const exitedEmp = emp(4, 'RML0004', 'Meera', 'Das', { status: 'EXITED' })
    const sameEmp = emp(5, 'RML0005', 'Kiran', 'Sen')
    const outsideEmp = emp(6, 'OUT0001', 'Hidden', 'Person', { companyId: 2 })
    const badDateEmp = emp(7, 'RML0007', 'Neha', 'Roy')
    const overseasEmp = emp(8, 'RML0008', 'John', 'Doe', { companyId: 3 })

    const salaries = new Map<number, ExistingSalarySnapshot[]>([
      [2, [{ id: 10, employeeId: 2, effectiveFrom: day('2025-04-01'), annualCtc: 300000, performancePayAnnual: null, currency: 'INR', lines: [{ salaryComponentId: 1, monthlyAmount: 15000 }, { salaryComponentId: 2, monthlyAmount: 10000 }] }]],
      [5, [{ id: 11, employeeId: 5, effectiveFrom: day('2025-04-01'), annualCtc: 360000, performancePayAnnual: 24000, currency: 'INR', lines: [{ salaryComponentId: 1, monthlyAmount: 20000 }, { salaryComponentId: 2, monthlyAmount: 10000 }] }]],
      [7, [{ id: 12, employeeId: 7, effectiveFrom: day('2026-06-01'), annualCtc: 300000, performancePayAnnual: null, currency: 'INR', lines: [{ salaryComponentId: 1, monthlyAmount: 25000 }] }]],
    ])

    const grid = {
      headings: ['Code', 'Name', 'W.E.F', 'Basic', 'HRA', 'Perf Bonus', 'Monthly Total'],
      rows: [
        // Row 2: matched without leading zeros + custom W.E.F & variable pay -> READY
        { rowNumber: 2, cells: ['RML2', 'Asha Verma', day('2026-04-01'), 18000, 12000, 30000, 30000] },
        // Row 3: duplicate RML2 -> PROBLEM
        { rowNumber: 3, cells: ['RML0002', 'Asha Verma', null, 18000, 12000, 0, 30000] },
        // Row 4: self -> SKIPPED
        { rowNumber: 4, cells: ['SELF1', 'Reviewer Self', null, 30000, 10000, 0, 40000] },
        // Row 5: open request -> SKIPPED
        { rowNumber: 5, cells: ['RML0003', 'Vikram Rao', null, 20000, 10000, 0, 30000] },
        // Row 6: exited -> SKIPPED
        { rowNumber: 6, cells: ['RML0004', 'Meera Das', null, 20000, 10000, 0, 30000] },
        // Row 7: unchanged figures from newer date -> SAME
        { rowNumber: 7, cells: ['RML0005', 'Kiran Sen', null, 20000, 10000, 24000, 30000] },
        // Row 8: outside scope reads as unknown -> PROBLEM (zero leak)
        { rowNumber: 8, cells: ['OUT0001', 'Hidden Person', null, 20000, 10000, 0, 30000] },
        // Row 9: effective date <= latest salary -> PROBLEM
        { rowNumber: 9, cells: ['RML0007', 'Neha Roy', null, 28000, 2000, 0, 30000] },
        // Row 10: overseas non-India payroll -> SKIPPED
        { rowNumber: 10, cells: ['RML0008', 'John Doe', null, 20000, 10000, 0, 30000] },
        // Row 11: monthly total mismatch -> PROBLEM
        { rowNumber: 11, cells: ['RML0002', 'Asha Verma', null, 18000, 12000, 0, 99999] },
      ],
    }

    const out = planBulkRevisions({
      grid,
      columns: [
        { index: 0, use: 'EMPLOYEE_CODE' },
        { index: 1, use: 'EMPLOYEE_NAME' },
        { index: 2, use: 'EFFECTIVE_FROM' },
        { index: 3, use: 'COMPONENT', salaryComponentId: 1 },
        { index: 4, use: 'COMPONENT', salaryComponentId: 2 },
        { index: 5, use: 'ANNUAL_VARIABLE' },
        { index: 6, use: 'MONTHLY_TOTAL' },
      ],
      defaults: { effectiveFrom: day('2026-04-01'), reason: 'Annual increment FY 2026-27' },
      viewerEmployeeId: 1,
      employees: [selfEmp, validEmp, openEmp, exitedEmp, sameEmp, outsideEmp, badDateEmp, overseasEmp],
      formerCodes: [],
      indiaPayroll: new Map([
        [1, true],
        [2, true],
        [3, false],
      ]),
      components,
      openByEmployee: new Map([[3, { status: 'PENDING', effectiveFrom: day('2026-05-01') }]]),
      salariesByEmployee: salaries,
      sees: (e) => hasLevelAt(viewer, 'SALARY_CHANGE_REQUEST', { companyId: e.companyId, plantId: e.plantId, departmentId: e.departmentId }, 'WRITE'),
    })

    expect(out.fileProblems).toEqual([])
    expect(out.counts).toEqual({ ready: 1, same: 1, skipped: 4, problems: 4 })
    expect(out.matchedByNumber).toBe(1)
    expect(out.monthlyTotalPaise).toBe(3_000_000)
    expect(out.currentMonthlyTotalPaise).toBe(2_500_000)
    expect(out.plans[0]).toMatchObject({
      rowNumber: 2,
      outcome: 'READY',
      matchedByNumber: true,
      figures: { annualCtc: 360000, performancePayAnnual: 30000, currency: 'INR' },
    })
    expect(out.plans[5]).toMatchObject({ rowNumber: 7, outcome: 'SAME' })
    expect(out.plans[6]).toMatchObject({
      rowNumber: 8,
      employee: null,
      outcome: 'PROBLEM',
      notes: ['No employee with this number (or outside your salary-revision access)'],
    })
    expect(out.plans[7]!.outcome).toBe('PROBLEM')
    expect(out.plans[8]).toMatchObject({ rowNumber: 10, outcome: 'SKIPPED' })
  })
})

describe('bulk-revisions service save & transaction concurrency guard', () => {
  let checkSvc: typeof import('./bulk-revisions.service.js').check

  beforeAll(async () => {
    vi.resetModules()
    vi.doMock('../../../core/db/prisma.js', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../../../core/db/prisma.js')>()),
      prisma: { $transaction: mocks.tx },
    }))
    vi.doMock('../../../core/excel/workbook.js', () => ({
      readUploadedSheet: mocks.readUploadedSheet,
    }))
    vi.doMock('../job-changes.repository.js', () => ({
      listOpenByEmployees: mocks.listOpenByEmployees,
      create: mocks.createChange,
      createSalary: mocks.createSalary,
    }))
    vi.doMock('../../../modules/employees/index.js', async (importOriginal) => {
      const orig = await importOriginal<typeof import('../../../modules/employees/index.js')>()
      return {
        ...orig,
        employeesService: {
          ...orig.employeesService,
          listCodesForSheets: mocks.listCodesForSheets,
          listSalariesForBulkRevision: mocks.listSalariesForBulkRevision,
          checkWagesOf: mocks.checkWagesOf,
        },
      }
    })
    vi.doMock('../../../modules/organization/index.js', async (importOriginal) => {
      const orig = await importOriginal<typeof import('../../../modules/organization/index.js')>()
      return {
        ...orig,
        companiesService: { ...orig.companiesService, listCompanies: mocks.listCompanies },
        salaryComponentsService: { ...orig.salaryComponentsService, listSalaryComponents: mocks.listSalaryComponents },
      }
    })
    vi.doMock('../../../modules/approvals/index.js', async (importOriginal) => {
      const orig = await importOriginal<typeof import('../../../modules/approvals/index.js')>()
      return {
        ...orig,
        approvalsService: {
          ...orig.approvalsService,
          raiseRequest: mocks.raiseRequest,
          finishAndNotify: mocks.finishAndNotify,
        },
      }
    })

    const svc = await import('./bulk-revisions.service.js')
    checkSvc = svc.check
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.tx.mockImplementation((cb) => cb({}))
    mocks.readUploadedSheet.mockResolvedValue({
      sheets: ['Sheet1'],
      sheet: 'Sheet1',
      headingRow: 1,
      headings: ['Code', 'Basic', 'Monthly Total'],
      rows: [{ rowNumber: 2, cells: ['RML0002', 20000, 20000] }],
    })
    mocks.listCodesForSheets.mockResolvedValue({
      employees: [emp(2, 'RML0002', 'Asha', 'Verma')],
      formerCodes: [],
    })
    mocks.listCompanies.mockResolvedValue([{ id: 1, isIndiaPayroll: true }])
    mocks.listSalaryComponents.mockResolvedValue([
      { id: 1, name: 'Basic', kind: 'EARNING', enteredMonthly: false },
    ])
    mocks.listSalariesForBulkRevision.mockResolvedValue([])
    mocks.listOpenByEmployees.mockResolvedValue(new Map())
    mocks.checkWagesOf.mockResolvedValue([{ share: 100, above: false }])
    mocks.raiseRequest.mockResolvedValue({ id: 501, outcome: { closed: null } })
    mocks.createChange.mockResolvedValue({ id: 801 })
    mocks.createSalary.mockResolvedValue({ id: 901 })
    mocks.finishAndNotify.mockResolvedValue(undefined)
  })

  it('creates SALARY_REVISION job change requests, approvals, and triggers finishAndNotify on save', async () => {
    const viewer = userWith({ id: 99, employeeCode: 'HR1' }, [
      { access: { EMPLOYEES: 'READ', SALARY: 'READ', SALARY_CHANGE_REQUEST: 'WRITE' }, rows: [row(1, null, null, 'WRITE')] },
    ])
    const file = new File([new Uint8Array([1, 2, 3])], 'increments.xlsx')

    const result = await checkSvc(viewer, {
      file,
      effectiveFrom: day('2026-04-01'),
      reason: 'Annual increment',
      columns: [
        { index: 0, use: 'EMPLOYEE_CODE' },
        { index: 1, use: 'COMPONENT', salaryComponentId: 1 },
        { index: 2, use: 'MONTHLY_TOTAL' },
      ],
      save: true,
    })

    expect(result.saved).toBe(1)
    expect(mocks.raiseRequest).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'JOB_CHANGE', kinds: ['SALARY_REVISION'], employeeId: 2, requestedById: 99 }),
      expect.anything(),
    )
    expect(mocks.createChange).toHaveBeenCalledWith(
      expect.objectContaining({ employeeId: 2, approvalRequestId: 501, kind: 'SALARY_REVISION', reason: 'Annual increment' }),
      99,
      expect.anything(),
    )
    expect(mocks.createSalary).toHaveBeenCalledWith(
      801,
      expect.objectContaining({ annualCtc: 240000, performancePayAnnual: null, currency: 'INR' }),
      99,
      expect.anything(),
    )
    expect(mocks.finishAndNotify).toHaveBeenCalledWith(501, { closed: null })
  })

  it('rejects save with CONFLICT if an open change appears concurrently before commit', async () => {
    const viewer = userWith({ id: 99, employeeCode: 'HR1' }, [
      { access: { EMPLOYEES: 'READ', SALARY: 'READ', SALARY_CHANGE_REQUEST: 'WRITE' }, rows: [row(1, null, null, 'WRITE')] },
    ])
    const file = new File([new Uint8Array([1, 2, 3])], 'increments.xlsx')
    mocks.listOpenByEmployees
      .mockResolvedValueOnce(new Map())
      .mockResolvedValueOnce(new Map([[2, { status: 'PENDING', effectiveFrom: day('2026-04-01') }]]))

    await expect(
      checkSvc(viewer, {
        file,
        effectiveFrom: day('2026-04-01'),
        reason: 'Annual increment',
        columns: [
          { index: 0, use: 'EMPLOYEE_CODE' },
          { index: 1, use: 'COMPONENT', salaryComponentId: 1 },
          { index: 2, use: 'MONTHLY_TOTAL' },
        ],
        save: true,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(mocks.raiseRequest).not.toHaveBeenCalled()
  })
})
