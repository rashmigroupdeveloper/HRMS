import { describe, expect, it } from 'vitest'
import { auditEmployeeReadiness, buildSetupChecklist, type ReadinessEmployeeFact } from './readiness.service.js'

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

const fact = (id: number, code: string, over: Partial<ReadinessEmployeeFact> = {}): ReadinessEmployeeFact => ({
  id,
  employeeCode: code,
  firstName: 'Test',
  middleName: null,
  lastName: `User${id}`,
  status: 'ACTIVE',
  companyId: 1,
  plantId: 10,
  departmentId: 100,
  workLocationId: 5,
  company: { id: 1, code: 'RML', name: 'Rashmi Metaliks Limited' },
  plant: { id: 10, plantCode: 'KGP', name: 'Kharagpur' },
  department: { id: 100, name: 'Production' },
  workLocation: { id: 5, name: 'Kharagpur Plant', stateCode: 'WB', countryCode: 'IN' },
  statutory: { pfApplicable: true, uan: '100000000001', esicIpNumber: null },
  hasDob: true,
  hasSalary: true,
  salaryCurrency: 'INR',
  hasPan: true,
  hasAadhaar: true,
  bankState: 'COMPLETE',
  ...over,
})

describe('payroll readiness pure evaluators', () => {
  it('flags missing statutory parameters, state PT/LWF gaps, missing tax slabs, and missing operational masters', () => {
    const checklist = buildSetupChecklist({
      payMonth: d('2026-12-01'),
      periodTo: d('2026-12-25'),
      taxYearFrom: d('2026-04-01'),
      rates: [],
      ptSlabs: [],
      lwf: [],
      taxSlabs: [],
      dueDates: [],
      claimHeadsCount: 0,
      hasPayrollSetting: false,
      taxYearSettingPresent: false,
      activeIndiaStates: ['WB', 'DL'],
      locationsMissingState: ['Site X'],
      components: [
        { name: 'Basic', kind: 'EARNING', pfWage: false, enteredMonthly: false, statutoryRole: null, taxRole: null },
        { name: 'Performance Bonus', kind: 'EARNING', pfWage: false, enteredMonthly: false, statutoryRole: null, taxRole: null },
      ],
      companiesWithMissingPayRunChain: ['RML · Rashmi Metaliks Limited'],
      attendanceLockedSince: null,
      holidayCount: 0,
      loanTypeCount: 0,
    })

    const byKey = new Map(checklist.map((c) => [c.key, c]))
    expect(byKey.get('statutory_rates')?.standing).toBe('MISSING')
    expect(byKey.get('statutory_rates')?.missingItems).toContain('PF employee rate (%)')
    expect(byKey.get('pt_lwf_states')?.standing).toBe('MISSING')
    expect(byKey.get('pt_lwf_states')?.missingItems).toContain('Work location missing State: Site X')
    expect(byKey.get('pt_lwf_states')?.missingItems).toContain('No PT slabs (or nil slab) for state WB')
    expect(byKey.get('income_tax_slabs')?.standing).toBe('MISSING')
    expect(byKey.get('salary_components')?.standing).toBe('PARTIAL')
    expect(byKey.get('salary_components')?.detail).toContain('Performance Bonus')
    expect(byKey.get('operations_setup')?.missingItems).toContain('No active Loan / Advance types configured')
  })

  it('masks sensitive employee gaps (Salary, IDs/Bank, DOB) when viewer lacks field-level View permissions', () => {
    const e1 = fact(1, 'RML001', {
      hasSalary: false,
      hasPan: false,
      hasAadhaar: false,
      bankState: 'MISSING',
      hasDob: false,
      statutory: { pfApplicable: true, uan: null, esicIpNumber: null },
    })
    const e2 = fact(2, 'RML002', {
      workLocationId: null,
      workLocation: null,
    })

    // Without SALARY, IDs/Bank, or Personal permissions: only work location gap shows; sensitive counts are null.
    const restricted = auditEmployeeReadiness([e1, e2], {
      seesSalary: () => false,
      seesIdsBank: () => false,
      seesPersonal: () => false,
    })
    expect(restricted.counts).toEqual({
      NO_WORK_LOCATION: 1,
      NO_SALARY: null,
      NO_PAN: null,
      NO_AADHAAR: null,
      NO_BANK: null,
      NO_UAN: null,
      NO_DOB: null,
    })
    expect(restricted.rows.map((r) => r.employeeCode)).toEqual(['RML002'])

    // With full access: all gaps are reported accurately.
    const full = auditEmployeeReadiness([e1, e2], {
      seesSalary: () => true,
      seesIdsBank: () => true,
      seesPersonal: () => true,
    })
    expect(full.counts).toEqual({
      NO_WORK_LOCATION: 1,
      NO_SALARY: 1,
      NO_PAN: 1,
      NO_AADHAAR: 1,
      NO_BANK: 1,
      NO_UAN: 1,
      NO_DOB: 1,
    })
    expect(full.employeesWithGaps).toBe(2)
  })
})
