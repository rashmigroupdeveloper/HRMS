import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { salaryComponentsService } from '#modules/organization'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as chainsService from '../src/modules/approvals/chains/chains.service.js'
import * as jobChangesService from '../src/modules/job-changes/job-changes.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// Arrears decided later (the user, 2026-12-12 - job change kind ARREARS): HR asks, through the salary-change approval, to
// move a saved salary's start earlier - never on or before the start of the salary before it, nor before joining, never
// for oneself, only inside their data access with "Request salary changes" Edit and Salary View; once approved it moves the
// row (checked again then) and the next pay run pays the difference as arrears. Made-up data only.
const date = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d))
const day = (d: Date) => d.toISOString().slice(0, 10)

describe('job change: arrears (a salary starts earlier)', () => {
  let companyA: number, plantA: number, companyB: number, plantB: number, component: number
  let hrEmployee: { id: number; employeeCode: string }
  let hr: ReturnType<typeof userWith>
  let approver: ReturnType<typeof userWith>

  const saveSalary = (employeeId: number, effectiveFrom: Date, monthly: number) =>
    prisma.$transaction((tx) =>
      employeesService.saveSalary(
        employeeId,
        { salaryStructureId: null, effectiveFrom, annualCtc: monthly * 12, performancePayAnnual: null, currency: 'INR', reason: 'INCREMENT', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: component, monthlyAmount: monthly }] },
        false,
        SYSTEM_ACTOR,
        tx,
      ),
    )
  const ask = (employeeCode: string, arrearsSalaryFrom: Date | undefined, effectiveFrom: Date, viewer = hr, extra: Partial<Parameters<typeof jobChangesService.createJobChange>[0]> = {}) =>
    jobChangesService.createJobChange({ employeeCode, kind: 'ARREARS', reason: 'Delayed confirmation', effectiveFrom, ...(arrearsSalaryFrom && { arrearsSalaryFrom }), ...extra }, viewer)
  const starts = async (employeeId: number) => (await employeesService.listSalaries(employeeId)).map((s) => [day(s.effectiveFrom), s.annualCtc])

  beforeAll(async () => {
    companyA = (await createCompany()).id
    companyB = (await createCompany()).id
    plantA = (await createPlant(companyA)).id
    plantB = (await createPlant(companyB)).id
    component = (await salaryComponentsService.listSalaryComponents()).find((c) => c.kind === 'EARNING')!.id
    const role = await createRole()
    hrEmployee = await createEmployee({ companyId: companyA, plantId: plantA })
    hr = userWith(hrEmployee, [{ access: { EMPLOYEES: 'WRITE', SALARY: 'READ', SALARY_CHANGE_REQUEST: 'WRITE' }, rows: [row(companyA, null, null)] }])
    const approverEmployee = await createEmployee({ companyId: companyA, plantId: plantA })
    await giveLogin(approverEmployee.id, [{ roleId: role.id, companyId: companyA }])
    approver = { ...userWith(approverEmployee, [{ access: {}, rows: [row(companyA, null, null)] }]), activeRoleId: role.id }
    const admin = userWith({ id: 0, employeeCode: 'CHAINS' }, [{ access: { APPROVAL_CHAINS: 'WRITE' }, rows: [row(companyA, null, null)] }])
    await chainsService.saveChain(admin, { kind: 'SALARY_REVISION', companyId: companyA, steps: [{ approverType: 'ROLE', roleId: role.id, seesConfidential: true }] })
  })
  afterAll(() => prisma.$disconnect())

  it('moves a salary start earlier once approved - after the salary before it, never one`s own or outside the access', async () => {
    const employee = await createEmployee({ companyId: companyA, plantId: plantA })
    await saveSalary(employee.id, date(2026, 1, 1), 50_000)
    await saveSalary(employee.id, date(2026, 7, 1), 60_000)
    const code = employee.employeeCode

    // the rules, refused before anything is saved
    await expect(ask(code, undefined, date(2026, 4, 1))).rejects.toThrow('Pick the salary')
    await expect(ask(code, date(2026, 5, 1), date(2026, 4, 1))).rejects.toThrow('There is no salary from 2026-05-01')
    await expect(ask(code, date(2026, 7, 1), date(2026, 8, 1))).rejects.toThrow('start earlier')
    await expect(ask(code, date(2026, 7, 1), date(2026, 1, 1))).rejects.toThrow('The salary before it starts on 2026-01-01')
    await expect(ask(code, date(2026, 1, 1), date(2025, 12, 1))).rejects.toThrow('date of joining')
    await expect(ask(code, date(2026, 7, 1), date(2026, 4, 1), hr, { workforceCategory: 'BLUE_COLLAR' })).rejects.toThrow('only move')
    // never one's own; not without the salary areas; another company's HR does not find them
    await saveSalary(hrEmployee.id, date(2026, 1, 1), 40_000)
    await expect(ask(hrEmployee.employeeCode, date(2026, 1, 1), date(2025, 12, 1))).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const noSalary = userWith(hrEmployee, [{ access: { EMPLOYEES: 'WRITE', JOB_CHANGE_REQUEST: 'WRITE' }, rows: [row(companyA, null, null)] }])
    await expect(ask(code, date(2026, 7, 1), date(2026, 4, 1), noSalary)).rejects.toThrow('Request salary changes')
    const hrB = userWith(await createEmployee({ companyId: companyB, plantId: plantB }), [{ access: { EMPLOYEES: 'WRITE', SALARY: 'READ', SALARY_CHANGE_REQUEST: 'WRITE' }, rows: [row(companyB, null, null)] }])
    await expect(ask(code, date(2026, 7, 1), date(2026, 4, 1), hrB)).rejects.toMatchObject({ code: 'NOT_FOUND' })

    // asked through the salary approval: nothing moves until approved
    const asked = await ask(code, date(2026, 7, 1), date(2026, 4, 1))
    expect(asked).toMatchObject({ kind: 'ARREARS', status: 'PENDING', arrearsSalaryFrom: date(2026, 7, 1), effectiveFrom: date(2026, 4, 1), changes: [] })
    const request = await approvalsService.getRequest(hr, asked.approvalRequestId)
    expect(request.kinds.map((k) => k.kind)).toEqual(['SALARY_REVISION'])
    expect(request.summary).toContain('the salary from 2026-07-01 starts from 2026-04-01')
    expect(await starts(employee.id)).toEqual([['2026-07-01', 720_000], ['2026-01-01', 600_000]])
    await approvalsService.decide(approver, { id: asked.approvalRequestId, approve: true })
    expect((await jobChangesService.getJobChange(hr, asked.id)).status).toBe('APPLIED')
    expect(await starts(employee.id)).toEqual([['2026-04-01', 720_000], ['2026-01-01', 600_000]])

    // checked again when it applies: the salary moved meanwhile - not applied, the reason kept
    const again = await ask(code, date(2026, 4, 1), date(2026, 3, 1))
    await prisma.employeeSalary.updateMany({ where: { employeeId: employee.id, effectiveFrom: date(2026, 4, 1) }, data: { effectiveFrom: date(2026, 3, 15) } })
    await approvalsService.decide(approver, { id: again.approvalRequestId, approve: true })
    const notApplied = await jobChangesService.getJobChange(hr, again.id)
    expect(notApplied).toMatchObject({ status: 'APPROVED', applyError: expect.stringContaining('There is no salary from 2026-04-01') })
    expect(await starts(employee.id)).toEqual([['2026-03-15', 720_000], ['2026-01-01', 600_000]])
  })
})
