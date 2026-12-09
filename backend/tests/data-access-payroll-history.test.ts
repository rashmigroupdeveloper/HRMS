import { createORPCClient } from '@orpc/client'
import { RPCLink } from '@orpc/client/fetch'
import type { RouterClient } from '@orpc/server'
import ExcelJS from 'exceljs'
import express from 'express'
import { expect, it } from 'vitest'
import { prisma, type AccessArea, type AccessLevel } from '#core/db/prisma'
import { createRpcMiddleware } from '#core/rpc/handler'
import { changeHistoryRouter } from '../src/modules/change-history/change-history.router.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

it('masks payroll audit values in the history RPC and Excel unless the active role covers the owning company', async () => {
  const company = await createCompany()
  const other = await createCompany()
  const plant = await createPlant(company.id)
  const employee = await createEmployee({ companyId: company.id, plantId: plant.id })
  const by = { createdById: employee.id, updatedById: employee.id }
  const month = new Date('2026-04-01')
  const component = await prisma.salaryComponent.create({ data: { name: `History fixture ${employee.employeeCode}`, kind: 'DEDUCTION', displayOrder: 10, ...by } })
  const run = await prisma.payrollRun.create({ data: {
    companyId: company.id, payMonth: month, attendanceFrom: month, attendanceTo: new Date('2026-04-30'), ...by,
  } })
  const member = await prisma.payrollRunEmployee.create({ data: { payrollRunId: run.id, employeeId: employee.id, employeeCode: employee.employeeCode, ...by } })
  await prisma.taxOpeningBalance.create({ data: { employeeId: employee.id, taxYearFrom: month, throughPayMonth: month, taxableIncome: 745321, taxDeducted: 100, ...by } })
  await prisma.payrollInput.create({ data: { payrollRunEmployeeId: member.id, salaryComponentId: component.id, amount: 6342, note: 'Fixture', ...by } })
  const batch = await prisma.payrollPaymentBatch.create({ data: { companyId: company.id, method: 'CASH', ...by } })
  await prisma.payrollPayment.create({ data: { batchId: batch.id, payrollRunEmployeeId: member.id, amount: 28415, ...by } })
  const loanType = await prisma.loanType.create({ data: { name: `History loan ${employee.employeeCode}`, method: 'NO_INTEREST', minServiceMonths: 0, maxInstalments: 12, maxOpen: 1, maxInstalmentPercentOfGross: 30, recoveryComponentId: component.id, ...by } })
  const loan = await prisma.employeeLoan.create({ data: { employeeId: employee.id, loanTypeId: loanType.id, amount: 9521, interestRatePercent: 0, instalments: 1, instalment: 9521, firstRecoveryMonth: month, reason: 'Fixture', disbursalMode: 'OUTSIDE_PAYROLL', ...by } })
  await prisma.loanRecovery.create({ data: { loanId: loan.id, kind: 'OPENING', principal: 821, recoveredOn: month, ...by } })
  await prisma.approvalRequest.create({ data: {
    employeeId: employee.id, requestedById: employee.id, feature: 'LOANS', kinds: ['LOAN'], summary: 'Synthetic loan amount 9521', ...by,
  } })
  const viewer = (access: Partial<Record<AccessArea, AccessLevel>>, companyId: number, plantId: number | null = null) =>
    userWith(employee, [{ access: { CHANGE_HISTORY: 'READ' }, rows: [row(null, null, null, 'READ')] }, { access, rows: [row(companyId, plantId, null, 'READ')] }])
  const roles = {
    audit: viewer({}, company.id),
    payroll: viewer({ PAYROLL: 'READ' }, company.id),
    salary: viewer({ PAYROLL: 'READ', SALARY: 'READ' }, company.id),
    payments: viewer({ PAYROLL_PAYMENTS: 'READ' }, company.id),
    plant: viewer({ PAYROLL: 'READ', SALARY: 'READ', PAYROLL_PAYMENTS: 'READ' }, company.id, plant.id),
    other: viewer({ PAYROLL: 'READ', SALARY: 'READ', PAYROLL_PAYMENTS: 'READ' }, other.id),
  }
  const router = { changeHistory: changeHistoryRouter }
  const app = express()
  app.use(createRpcMiddleware(router, { resolveUser: async (headers) => roles[headers['x-test-role'] as keyof typeof roles] ?? null, resolveCandidate: async () => null }))
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', resolve))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No test server address')
    const client = (role: keyof typeof roles): RouterClient<typeof router> => createORPCClient(new RPCLink({
      url: `http://127.0.0.1:${address.port}/api/rpc`, headers: { 'x-test-role': role },
    }))
    const cases = [
      ['TaxOpeningBalance', 'taxableIncome', '745321', 'salary'],
      ['PayrollInput', 'amount', '6342', 'payroll'],
      ['EmployeeLoan', 'amount', '9521', 'payroll'],
      ['LoanRecovery', 'principal', '821', 'payroll'],
      ['ApprovalRequest', 'summary', 'Synthetic loan amount 9521', 'payroll'],
      ['PayrollPayment', 'amount', '28415', 'payments'],
    ] as const
    for (const [model, field, value, allowedRole] of cases) {
      const filters = { model, actorCode: employee.employeeCode }
      for (const role of Object.keys(roles) as (keyof typeof roles)[]) {
        const response = await client(role).changeHistory.list(filters)
        const change = response.items[0]?.changes.find((c) => c.field === field)
        expect(String(change?.after), `${model} for ${role}`).toBe(role === allowedRole || (allowedRole === 'payroll' && role === 'salary') ? value : '(hidden)')
      }
      for (const role of ['audit', allowedRole] as const) {
        const file = await client(role).changeHistory.export(filters)
        const book = new ExcelJS.Workbook()
        await book.xlsx.load(await file.arrayBuffer())
        const values = book.getWorksheet('Change history')!.getColumn(9).values.map(String)
        expect(values).toContain(role === 'audit' ? '(hidden)' : value)
        if (role === 'audit') expect(values).not.toContain(value)
      }
    }
    const filter = { employeeCode: employee.employeeCode, model: 'TaxOpeningBalance' }
    expect((await client('audit').changeHistory.list(filter)).items[0]?.changes.find((c) => c.field === 'taxableIncome')?.after).toBe('(hidden)')
    expect((await client('salary').changeHistory.list(filter)).items[0]?.changes.find((c) => c.field === 'taxableIncome')?.after).toBe(745321)
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}, 60_000)
