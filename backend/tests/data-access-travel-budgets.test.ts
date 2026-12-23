import ExcelJS from 'exceljs'
import { call } from '@orpc/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import * as rates from '#core/currency/rates'
import { prisma, updatedBy } from '#core/db/prisma'
import type { Context, CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { today } from '#shared/utils/dates'
import { saveChain, travelBudgetRoute, validTravelBudgetSteps } from '../src/modules/approvals/chains/chains.service.js'
import { travelBudgetsRouter } from '../src/modules/travel-budgets/index.js'
import { budgetExpired, monthsOf } from '../src/modules/travel-budgets/policy/policy.service.js'
import type { BudgetInput } from '../src/modules/travel-budgets/travel-budgets.schema.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

const context = (user: CurrentUser): Context => ({ headers: {}, clientIp: null, getCurrentUser: async () => user, getCurrentCandidate: async () => null })
const month = today().toISOString().slice(0, 7)
const budget: BudgetInput = {
  travelType: 'Domestic', travelMonth: month, travelStart: `${month}-07`, travelEnd: `${month}-09`,
  fromLocation: 'Kolkata', toLocation: 'Pune', purposeOfTravel: 'Plant planning review', city: 'Pune',
  currency: 'INR', region: '', regionOther: '',
  costs: {
    travelModes: [{ mode: 'Train', travelClass: '3A', amount: 1000, flyingHour: 0, deskBooked: true }],
    localConveyanceDetails: [], localTravelRequired: false, airBooking: 'SELF', hotelBooking: 'SELF', visaBooking: 'SELF',
    lowestLogicalAirfare: 0, flyingHour: 0, hotelBudgetPerNight: 1800, noOfNights: 2, ownArrangementBudgetPerNight: 0,
    ownArrangementNoOfNights: 0, localTransport: 0, localTransportPerDay: 0, localTransportDays: 0,
    dailyAllowance: 900, dailyAllowancePerDay: 0, dailyAllowanceDays: 0, visaStatus: '', visaCost: 0,
    miscellaneousExpense: 0, miscellaneousReason: '', advanceRequired: 1000, adminExpense: 0, bdExpense: 0,
    limitExceedReason: '', remarks: '',
  },
}

describe('Travel budget approval and data access', () => {
  let employee: CurrentUser
  let outsider: CurrentUser
  let manager: CurrentUser
  let travelAdmin: CurrentUser
  let regionalApprover: CurrentUser

  beforeAll(async () => {
    const [a, b] = await Promise.all([createCompany(), createCompany()])
    const [plantA, plantB] = await Promise.all([createPlant(a.id), createPlant(b.id)])
    const submitter = await createEmployee({ companyId: a.id, plantId: plantA.id })
    const reporting = await createEmployee({ companyId: a.id, plantId: plantA.id })
    const reviewer = await createEmployee({ companyId: a.id, plantId: plantA.id })
    const regional = await createEmployee({ companyId: a.id, plantId: plantA.id })
    const other = await createEmployee({ companyId: b.id, plantId: plantB.id })
    await prisma.employee.update({ where: { id: submitter.id }, data: { reportingManagerId: reporting.id, domesticTravelLevel: 'Dom-F', internationalTravelLevel: 'Int-B', ...updatedBy(0) } })
    const regionalRole = await createRole({ TRAVEL_BUDGETS: 'WRITE' })
    const role = await createRole({ TRAVEL_BUDGETS: 'WRITE' })
    await giveLogin(reporting.id, [])
    await giveLogin(reviewer.id, [{ roleId: role.id, companyId: a.id }])
    await saveChain(userWith(reviewer, [{ access: { APPROVAL_CHAINS: 'WRITE' }, rows: [row(a.id, null, null)] }]), {
      companyId: a.id, kind: 'TRAVEL_BUDGET', steps: [
        { approverType: 'REPORTING_MANAGER', seesConfidential: false },
        { approverType: 'HOD', seesConfidential: false },
        { approverType: 'ROLE', roleId: role.id, approverId: reviewer.id, seesConfidential: false },
      ],
    })
    await giveLogin(regional.id, [{ roleId: regionalRole.id, companyId: a.id }])
    regionalApprover = { ...userWith(regional, [{ access: { TRAVEL_BUDGETS: 'WRITE' }, rows: [row(a.id, null, null)] }]), activeRoleId: regionalRole.id }
    const setup = userWith(reviewer, [{ access: { APPROVAL_CHAINS: 'WRITE' }, rows: [row(a.id, null, null)] }])
    const regionalStep = { approverType: 'ROLE' as const, roleId: regionalRole.id, approverId: regional.id, seesConfidential: false }
    const adminStep = { approverType: 'ROLE' as const, roleId: role.id, approverId: reviewer.id, seesConfidential: false }
    const baseSteps = [{ approverType: 'REPORTING_MANAGER' as const, seesConfidential: false }, { approverType: 'HOD' as const, seesConfidential: false }]
    await saveChain(setup, { companyId: a.id, kind: 'TRAVEL_BUDGET_SEA', steps: [regionalStep, ...baseSteps, adminStep] })
    await saveChain(setup, { companyId: a.id, kind: 'TRAVEL_BUDGET_AFRICA', steps: [...baseSteps, regionalStep, adminStep] })
    employee = userWith(submitter, [])
    manager = userWith(reporting, [])
    travelAdmin = { ...userWith(reviewer, [{ access: { TRAVEL_BUDGETS: 'WRITE' }, rows: [row(a.id, null, null)] }]), activeRoleId: role.id }
    outsider = { ...userWith(other, [{ access: { TRAVEL_BUDGETS: 'WRITE' }, rows: [row(b.id, null, null)] }]), activeRoleId: role.id }
  })

  it('rejects an over-cap budget and serializes overlapping submissions', async () => {
    await expect(call(travelBudgetsRouter.save, { budget: { ...budget, costs: { ...budget.costs, hotelBudgetPerNight: 3000 } }, intent: 'submit' }, { context: context(employee) })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    const results = await Promise.allSettled([
      call(travelBudgetsRouter.save, { budget, intent: 'submit' }, { context: context(employee) }),
      call(travelBudgetsRouter.save, { budget, intent: 'submit' }, { context: context(employee) }),
    ])
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.find(result => result.status === 'rejected')).toMatchObject({ reason: { code: 'CONFLICT' } })
  })

  it('protects the register and details, and returns and resubmits through the shared inbox', async () => {
    const own = await call(travelBudgetsRouter.mine, {}, { context: context(employee) })
    const item = own.rows[0]!
    const requestId = item.approvalRequestId!
    expect(item).toMatchObject({ status: 'PENDING', totals: { total: 5500, maxAdvance: 3375 } })
    expect((await call(travelBudgetsRouter.list, {}, { context: context(outsider) })).rows).toEqual([])
    await expect(call(travelBudgetsRouter.get, { id: item.id }, { context: context(outsider) })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(call(travelBudgetsRouter.forApproval, { approvalRequestId: requestId }, { context: context(outsider) })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await call(travelBudgetsRouter.forApproval, { approvalRequestId: requestId }, { context: context(manager) })).toMatchObject({ id: item.id })

    const first = await approvalsService.getRequest(manager, requestId)
    const editedBudget = { ...item.budget, purposeOfTravel: 'Review the plant schedule', costs: { ...item.budget.costs, hotelBudgetPerNight: 1700 } }
    await expect(call(travelBudgetsRouter.reviewCosts, { id: item.id, revision: item.revision,
      expectedStepId: first.expectedStepId!, action: 'approve', budget: editedBudget,
    }, { context: context(travelAdmin) })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(await call(travelBudgetsRouter.get, { id: item.id }, { context: context(employee) })).toMatchObject({ revision: item.revision })
    expect(item.reference).toMatch(/^BUD-[0-9]{12}(?:-[0-9]{2,})?$/)
    const pendingWorkbook = await call(travelBudgetsRouter.exportApprovals, { tab: 'Pending Action' }, { context: context(manager) })
    expect(pendingWorkbook.name).toBe('Budget_Approvals_Pending_Action_All_Time.xlsx')
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await pendingWorkbook.arrayBuffer())
    const sheet = workbook.getWorksheet('Pending Action')!
    expect(sheet.columnCount).toBe(57)
    expect(sheet.getCell('C1').value).toBe('Budget Ref No')
    expect(sheet.getCell('C2').value).toBe(item.reference)
    expect(sheet.getCell('D2').value).toBe(employee.employeeCode)
    expect(sheet.getCell('AT2').value).toBe('N/A')
    expect(sheet.getCell('BA2').value).toBe(5500)
    expect(sheet.getCell('BA2').numFmt).toBe('#,##0.00')
    expect(sheet.getCell('J2').value).toBe('Pending')
    expect(sheet.getCell('A1').fill).toMatchObject({ fgColor: { argb: 'FF1976D2' } })
    await expect(call(travelBudgetsRouter.exportApprovals, { tab: 'Pending Action' }, { context: context(outsider) })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    const draftInput = { id: item.id, revision: item.revision, expectedStepId: first.expectedStepId!, action: 'save' as const,
      budget: editedBudget }
    await expect(call(travelBudgetsRouter.reviewCosts, {
      ...draftInput, budget: { ...editedBudget, costs: { ...editedBudget.costs, hotelBudgetPerNight: 1801 } },
    }, { context: context(manager) })).rejects.toMatchObject({ code: 'BAD_REQUEST', message: expect.stringContaining('cannot exceed') })
    const draft = await call(travelBudgetsRouter.reviewCosts, draftInput, { context: context(manager) })
    expect(draft).toMatchObject({ status: 'PENDING', totals: { total: 5500 } })
    expect(await call(travelBudgetsRouter.forApproval, { approvalRequestId: requestId }, { context: context(manager) }))
      .toMatchObject({ reviewDraft: { revised: { purposeOfTravel: editedBudget.purposeOfTravel, costs: { hotelBudgetPerNight: 1700 } } } })
    expect((await call(travelBudgetsRouter.forApproval, { approvalRequestId: requestId }, { context: context(employee) })).reviewDraft).toBeUndefined()
    const reverted = await call(travelBudgetsRouter.reviewCosts, { ...draftInput, revision: draft.revision, action: 'revert' }, { context: context(manager) })
    expect((await call(travelBudgetsRouter.forApproval, { approvalRequestId: requestId }, { context: context(manager) })).reviewDraft).toBeUndefined()
    const returned = await call(travelBudgetsRouter.reviewCosts, { id: item.id, revision: reverted.revision,
      expectedStepId: first.expectedStepId!, action: 'sendBack', reason: 'Clarify purpose and use the revised hotel estimate',
      budget: editedBudget,
    }, { context: context(manager) })
    expect(returned).toMatchObject({ status: 'SENT_BACK', totals: { total: 5300 }, budget: { purposeOfTravel: editedBudget.purposeOfTravel } })
    const revised = await call(travelBudgetsRouter.save, { record: { id: item.id, revision: returned.revision }, budget: { ...returned.budget, purposeOfTravel: 'December plant planning review' }, intent: 'submit' }, { context: context(employee) })
    expect(revised).toMatchObject({ id: item.id, approvalRequestId: requestId, status: 'PENDING' })
    const second = await approvalsService.getRequest(manager, requestId)
    expect(second.expectedStepId).not.toEqual(first.expectedStepId)
    const pendingEdit = await call(travelBudgetsRouter.save, { record: { id: item.id, revision: revised.revision }, budget: { ...revised.budget, purposeOfTravel: 'Updated planning session' }, intent: 'submit' }, { context: context(employee) })
    expect(pendingEdit).toMatchObject({ id: item.id, approvalRequestId: requestId, status: 'PENDING' })
    const third = await approvalsService.getRequest(manager, requestId)
    await expect(approvalsService.decide(manager, { id: requestId, expectedStepId: second.expectedStepId!, approve: true })).rejects.toMatchObject({ code: 'CONFLICT' })
    await approvalsService.decide(manager, { id: requestId, expectedStepId: third.expectedStepId!, approve: true })
    const review = await approvalsService.getRequest(travelAdmin, requestId)
    await approvalsService.decide(travelAdmin, { id: requestId, expectedStepId: review.expectedStepId!, approve: true })
    const approved = await call(travelBudgetsRouter.get, { id: item.id }, { context: context(employee) })
    expect(approved).toMatchObject({ status: 'APPROVED' })
    const amended = await call(travelBudgetsRouter.amendApproved, { record: { id: item.id, revision: approved.revision }, budget: { ...approved.budget, costs: { ...approved.budget.costs, dailyAllowance: 800 } }, intent: 'submit' }, { context: context(travelAdmin) })
    expect(amended).toMatchObject({ status: 'APPROVED', approvalRequestId: requestId, totals: { total: 5200 } })
    const returnedAfterApproval = await call(travelBudgetsRouter.reviseApproved, { id: item.id, revision: amended.revision, action: 'sendBack', reason: 'Update the trip purpose' }, { context: context(travelAdmin) })
    expect(returnedAfterApproval.status).toBe('SENT_BACK')
    const adminHistory = await approvalsService.getRequest(travelAdmin, requestId)
    expect(adminHistory.steps.filter(step => step.status === 'APPROVED')).toHaveLength(2)
    expect(adminHistory.steps.at(-1)?.status).toBe('SENT_BACK')
  })
  it('routes South East Asia first and Africa after the reporting and HOD steps', async () => {
    const fx = vi.spyOn(rates, 'getRate').mockImplementation(async (from, to) => ({
      from, to, rate: to === 'INR' ? 85 : 1, source: 'LIVE', asOf: today(),
    }))
    try {
      const overseas = { ...budget, travelType: 'International' as const, currency: 'USD',
        costs: { ...budget.costs, travelModes: [], lowestLogicalAirfare: 200, flyingHour: 4, hotelBudgetPerNight: 25, noOfNights: 1, dailyAllowance: 40, advanceRequired: 0 },
      }
      const sea = await call(travelBudgetsRouter.save, { budget: { ...overseas, region: 'South East Asia', travelStart: `${month}-18`, travelEnd: `${month}-20`, costs: { ...overseas.costs, airBooking: 'SEATD' } }, intent: 'submit' }, { context: context(employee) })
      const seaApproval = await approvalsService.getRequest(regionalApprover, sea.approvalRequestId!)
      expect(seaApproval.steps.map(step => step.status)).toEqual(['OPEN', 'WAITING', 'SKIPPED', 'WAITING'])
      expect(seaApproval.canDecide).toBe(true)
      expect(sea.snapshot).toMatchObject({ toInr: 85, toUsd: 1, level: 'Int-B' })
      expect(await call(travelBudgetsRouter.seaRollup, undefined, { context: context(regionalApprover) })).toEqual([])
      await approvalsService.decide(regionalApprover, { id: sea.approvalRequestId!, expectedStepId: seaApproval.expectedStepId!, approve: true })
      expect(await call(travelBudgetsRouter.seaRollup, undefined, { context: context(regionalApprover) }))
        .toMatchObject([{ month, currency: 'INR', air: 17000, hotel: 0, visa: 0, total: 17000, adminApproved: 0 }])
      await expect(call(travelBudgetsRouter.seaRollup, undefined, { context: context(outsider) })).rejects.toMatchObject({ code: 'FORBIDDEN' })

      const africa = await call(travelBudgetsRouter.save, { budget: { ...overseas, region: 'Africa', travelStart: `${month}-23`, travelEnd: `${month}-24` }, intent: 'submit' }, { context: context(employee) })
      const africaApproval = await approvalsService.getRequest(manager, africa.approvalRequestId!)
      expect(africaApproval.steps.map(step => step.status)).toEqual(['OPEN', 'SKIPPED', 'WAITING', 'WAITING'])
      await approvalsService.decide(manager, { id: africa.approvalRequestId!, expectedStepId: africaApproval.expectedStepId!, approve: true })
      expect(await approvalsService.getRequest(regionalApprover, africa.approvalRequestId!)).toMatchObject({ canDecide: true })
    } finally {
      fx.mockRestore()
    }
  })

  it('rolls back the whole batch when two itineraries overlap', async () => {
    const first = { ...budget, travelStart: `${month}-25`, travelEnd: `${month}-26`, costs: { ...budget.costs, noOfNights: 1, dailyAllowance: 500 } }
    const second = { ...first, travelStart: `${month}-26`, travelEnd: `${month}-27` }
    const previous = await call(travelBudgetsRouter.mine, {}, { context: context(employee) })
    await expect(call(travelBudgetsRouter.saveBatch, { intent: 'submit', items: [{ budget: first }, { budget: second }] }, { context: context(employee) }))
      .rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('Trip 2') })
    const after = await call(travelBudgetsRouter.mine, {}, { context: context(employee) })
    expect(after.rows.map(item => item.id)).toEqual(previous.rows.map(item => item.id))
  })

  it('honours the closed June exception and the Reach Dredging auditor order', () => {
    expect(monthsOf(new Date('2026-12-01'))).toEqual(['2026-12', '2027-01'])
    expect(budgetExpired('2026-06', 'APPROVED', new Date('2026-07-01'))).toBe(true)
    expect(budgetExpired('2026-11', 'PENDING', new Date('2026-12-31'))).toBe(false)
    expect(budgetExpired('2026-11', 'PENDING', new Date('2027-01-01'))).toBe(true)
    const route = travelBudgetRoute('TRAVEL_BUDGET_SEA', 'Reach Dredging Limited')
    expect(route).toEqual(['ROLE', 'ROLE', 'REPORTING_MANAGER', 'HOD', 'ROLE'])
    const stages = route.map(approverType => ({ approverType, approverId: null }))
    expect(validTravelBudgetSteps('TRAVEL_BUDGET_SEA', 'Reach Dredging Limited', stages, false)).toBe(true)
    expect(validTravelBudgetSteps('TRAVEL_BUDGET_SEA', 'Reach Dredging Limited', stages, true)).toBe(false)
  })
})
