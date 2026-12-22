import { call } from '@orpc/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { env } from '#core/config/env'
import { createdBy, prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import type { Context, CurrentUser } from '#core/rpc/procedures'
import { approvalsRouter, approvalsService } from '#modules/approvals'
import { attendanceService } from '#modules/attendance'
import { offerLettersService } from '#modules/candidates'
import { changeHistoryService } from '#modules/change-history'
import { employeesService } from '#modules/employees'
import { companiesService, designationsService, plantsService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import { separationsService } from '#modules/separations'
import * as chainsService from '../src/modules/approvals/chains/chains.service.js'
import { approvalView, decideApproval, recruitmentInbox, reviewDocuments, submitApproval } from '../src/modules/candidates/recruitment-approvals/recruitment-approvals.service.js'
import * as jobChangesService from '../src/modules/job-changes/job-changes.service.js'
import * as calculationService from '../src/modules/payroll/calculation/calculation.service.js'
import * as checksService from '../src/modules/payroll/checks/checks.service.js'
import * as inputsService from '../src/modules/payroll/inputs/inputs.service.js'
import { daysIn } from '../src/modules/payroll/people/people.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { attachReviewPayslip, createApprovedCandidate } from './helpers/candidates.js'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { madeUpSettings, placeAt, roleComponents, workLocationIn } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

const date = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d))
const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const ownerMail = 'core_developers@rashmigroup.com'
const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
const contextOf = (user: CurrentUser | null): Context => ({
  headers: {},
  clientIp: null,
  getCurrentUser: async () => user,
  getCurrentCandidate: async () => null,
})

describe('approval overrides: Super Admin and Master Control', () => {
  let companyA: number, companyB: number
  let plantA: number, plantB: number
  let deptA: number
  let designation: number
  let basicComponent: number
  let roleId: number
  let superRoleId: number
  let hrEmp: { id: number; employeeCode: string }
  let managerEmp: { id: number; employeeCode: string }
  let empA: { id: number; employeeCode: string }
  let empB: { id: number; employeeCode: string }
  let superEmp: { id: number; employeeCode: string }
  let masterEmp: { id: number; employeeCode: string }
  let masterAccountId: number
  let superViewer: CurrentUser
  let superEssViewer: CurrentUser
  let masterEssViewer: CurrentUser
  let hrViewer: CurrentUser
  let chainsAdmin: CurrentUser
  const previousPin = env.MASTER_CONTROL_ACCOUNT_ID

  const raiseJobChange = async (employeeCode: string, actor: CurrentUser, withSalary = false) => {
    const change = await jobChangesService.createJobChange(
      {
        employeeCode,
        effectiveFrom: date(2026, 2, 1),
        kind: withSalary ? 'PROMOTION' : 'REDESIGNATION',
        reason: `Override test ${tag}`,
        designationId: designation,
        ...(withSalary ? { salary: { annualCtc: 600000, performancePayAnnual: 0, currency: 'INR', lines: [{ salaryComponentId: basicComponent, monthlyAmount: 50000 }] } } : {}),
      },
      actor,
    )
    return change.approvalRequestId
  }

  beforeAll(async () => {
    const reserved = await prisma.employee.findUnique({ where: { workEmail: ownerMail }, select: { id: true } })
    if (reserved) throw new Error('The test database already has the reserved owner email.')

    const [ca, cb] = await Promise.all([createCompany(), createCompany()])
    companyA = ca.id; companyB = cb.id
    plantA = (await createPlant(companyA)).id
    plantB = (await createPlant(companyB)).id
    deptA = (await createDepartment()).id
    await plantsService.addPlantDepartments(plantA, [deptA], SYSTEM_ACTOR)
    designation = (await designationsService.createDesignation({ name: `Override Desig ${tag}` }, SYSTEM_ACTOR)).id
    basicComponent = (await salaryComponentsService.createSalaryComponent({ name: `Override Basic ${tag}`, kind: 'EARNING', displayOrder: 10 }, SYSTEM_ACTOR)).id
    roleId = (await createRole()).id
    const superRole = await prisma.role.findFirstOrThrow({ where: { isSuperAdmin: true }, select: { id: true } })
    superRoleId = superRole.id

    ;[hrEmp, managerEmp, empA, empB, superEmp, masterEmp] = await Promise.all([
      createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA }),
      createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA }),
      createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA }),
      createEmployee({ companyId: companyB, plantId: plantB }),
      createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA }),
      createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA }),
    ])

    await giveLogin(managerEmp.id, [])
    await giveLogin(superEmp.id, [{ roleId: superRoleId, companyId: null }])
    const masterAcc = await giveLogin(masterEmp.id, [])
    masterAccountId = masterAcc.id
    await prisma.employee.update({ where: { id: masterEmp.id }, data: { workEmail: ownerMail, ...by } })
    env.MASTER_CONTROL_ACCOUNT_ID = masterAccountId

    hrViewer = userWith(hrEmp, [{ access: { EMPLOYEES: 'WRITE', JOB_CHANGE_REQUEST: 'WRITE', SALARY_CHANGE_REQUEST: 'WRITE', JOB_CHANGE_APPROVAL: 'WRITE', SALARY: 'WRITE', ONBOARDING: 'WRITE' }, rows: [row(companyA, null, null), row(companyB, null, null)] }])
    await employeesService.updateEmployee({ employeeCode: empA.employeeCode, reportingManagerCode: managerEmp.employeeCode }, hrViewer)
    await employeesService.updateEmployee({ employeeCode: superEmp.employeeCode, reportingManagerCode: managerEmp.employeeCode }, hrViewer)
    await employeesService.updateEmployee({ employeeCode: masterEmp.employeeCode, reportingManagerCode: managerEmp.employeeCode }, hrViewer)

    superViewer = { ...userWith(superEmp, [], { isSuperAdmin: true }), activeRoleId: superRoleId }
    superEssViewer = userWith(superEmp, [])
    masterEssViewer = { ...userWith(masterEmp, []), accountId: masterAccountId }

    const roleHolder = await createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA })
    await giveLogin(roleHolder.id, [{ roleId, companyId: companyA }])
    chainsAdmin = userWith({ id: 0, employeeCode: 'CHAINS-OVR' }, [{ access: { APPROVAL_CHAINS: 'WRITE' }, rows: [row(companyA, null, null), row(companyB, null, null)] }])
    for (const companyId of [companyA, companyB]) {
      await chainsService.saveChain(chainsAdmin, {
        kind: 'JOB_CHANGE',
        companyId,
        steps: [
          { approverType: 'REPORTING_MANAGER', seesConfidential: false, slaHours: 1, onBreach: 'WAIT' },
          { approverType: 'ROLE', roleId, seesConfidential: false },
        ],
      })
      await chainsService.saveChain(chainsAdmin, {
        kind: 'SALARY_REVISION',
        companyId,
        steps: [
          { approverType: 'REPORTING_MANAGER', seesConfidential: true },
          { approverType: 'ROLE', roleId, seesConfidential: true },
        ],
      })
    }
  })

  afterAll(async () => {
    env.MASTER_CONTROL_ACCOUNT_ID = previousPin
    if (masterEmp) await prisma.employee.update({ where: { id: masterEmp.id }, data: { workEmail: null, ...by } })
    await prisma.$disconnect()
  })

  it('restricts listAllPending and override to active Super Admin or verified Master Control, and enforces the own-request boundary', async () => {
    const reqA = await raiseJobChange(empA.employeeCode, hrViewer, true)
    const reqOwnSuper = await raiseJobChange(superEmp.employeeCode, hrViewer)
    const reqRaisedSuper = await raiseJobChange(empB.employeeCode, superViewer)
    const reqOwnMaster = await raiseJobChange(masterEmp.employeeCode, hrViewer, true)

    await expect(call(approvalsRouter.listAllPending, {}, { context: contextOf(hrViewer) })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(call(approvalsRouter.listAllPending, {}, { context: contextOf(superEssViewer) })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(call(approvalsRouter.override, { id: reqA, approve: true, scope: 'STEP', reason: 'Unauthorised override' }, { context: contextOf(hrViewer) })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(call(approvalsRouter.override, { id: reqA, approve: true, scope: 'STEP', reason: 'ESS Super Admin' }, { context: contextOf(superEssViewer) })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(call(approvalsRouter.export, { mode: 'override' }, { context: contextOf(hrViewer) })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    const superList = await call(approvalsRouter.listAllPending, { search: empA.employeeCode }, { context: contextOf(superViewer) })
    expect(superList.items.find((r) => r.id === reqA)).toMatchObject({ isOwn: false, canOverride: true })

    const ownList = await call(approvalsRouter.listAllPending, { search: superEmp.employeeCode }, { context: contextOf(superViewer) })
    expect(ownList.items.find((r) => r.id === reqOwnSuper)).toMatchObject({ isOwn: true, canOverride: false })
    expect((await call(approvalsRouter.get, { id: reqOwnSuper }, { context: contextOf(superViewer) })).overrideBlockedOwn).toBe(true)

    await expect(call(approvalsRouter.override, { id: reqOwnSuper, approve: true, scope: 'STEP', reason: 'Super Admin self' }, { context: contextOf(superViewer) })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(call(approvalsRouter.override, { id: reqRaisedSuper, approve: true, scope: 'STEP', reason: 'Super Admin raised' }, { context: contextOf(superViewer) })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // Master Control can see pending requests in ESS, including confidential figures while pending, and override its own request.
    const masterList = await call(approvalsRouter.listAllPending, { search: masterEmp.employeeCode }, { context: contextOf(masterEssViewer) })
    expect(masterList.items.find((r) => r.id === reqOwnMaster)).toMatchObject({ isOwn: true, canOverride: true })
    const masterPendingDetail = await call(approvalsRouter.get, { id: reqOwnMaster }, { context: contextOf(masterEssViewer) })
    expect(masterPendingDetail.canOverride).toBe(true)
    expect(masterPendingDetail.seesConfidential).toBe(true)
    const masterApproved = await call(approvalsRouter.override, { id: reqOwnMaster, approve: true, scope: 'FULL_REQUEST', reason: 'Master approved own request' }, { context: contextOf(masterEssViewer) })
    expect(masterApproved.status).toBe('APPROVED')
    expect(masterApproved.seesConfidential).toBe(false)
    expect(masterApproved.steps.every((s) => s.status === 'APPROVED' && s.isOverride && s.overrideScope === 'FULL_REQUEST')).toBe(true)

    // Master Control can override a request raised by Super Admin (step 0 was SKIPPED because empB has no manager; step 1 was held).
    const masterClosedRaised = await call(approvalsRouter.override, { id: reqRaisedSuper, approve: false, scope: 'STEP', reason: 'Master rejected missed request' }, { context: contextOf(masterEssViewer) })
    expect(masterClosedRaised.status).toBe('REJECTED')
    expect(masterClosedRaised.steps[1]).toMatchObject({ status: 'REJECTED', isOverride: true, comment: 'Master rejected missed request' })

    const exported = await call(approvalsRouter.export, { mode: 'override' }, { context: contextOf(superViewer) })
    expect(exported.name).toBe('approvals-override.xlsx')
    expect(exported.size).toBeGreaterThan(0)
  })

  it('overrides a missed manager step in STEP mode, advances to the role step, records overriddenForId in change history, and guards stale step ids', async () => {
    const empStep = await createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA })
    await employeesService.updateEmployee({ employeeCode: empStep.employeeCode, reportingManagerCode: managerEmp.employeeCode }, hrViewer)
    const reqId = await raiseJobChange(empStep.employeeCode, hrViewer)
    const before = await call(approvalsRouter.get, { id: reqId }, { context: contextOf(superViewer) })
    const openStepId = before.steps[0]?.status === 'OPEN' ? (await prisma.approvalRequestStep.findFirstOrThrow({ where: { requestId: reqId, status: 'OPEN' }, select: { id: true } })).id : undefined
    expect(before.steps[0]).toMatchObject({ status: 'OPEN', approver: { employeeCode: managerEmp.employeeCode }, isOverride: false })

    // Mark step due in the past so LATE filter matches
    await prisma.approvalRequestStep.updateMany({ where: { requestId: reqId, status: 'OPEN' }, data: { dueAt: new Date(Date.now() - 60_000) } })
    const lateList = await call(approvalsRouter.listAllPending, { filter: 'LATE', search: `#${reqId}` }, { context: contextOf(superViewer) })
    expect(lateList.items.map((r) => r.id)).toContain(reqId)
    expect(lateList.counts.late).toBeGreaterThanOrEqual(1)

    await expect(call(approvalsRouter.override, { id: reqId, approve: true, scope: 'STEP', reason: 'Stale test', expectedStepId: (openStepId ?? 0) + 999 }, { context: contextOf(superViewer) })).rejects.toMatchObject({ code: 'CONFLICT' })

    const afterStep1 = await call(approvalsRouter.override, { id: reqId, approve: true, scope: 'STEP', reason: 'Manager is travelling', expectedStepId: openStepId }, { context: contextOf(superViewer) })
    expect(afterStep1.status).toBe('PENDING')
    expect(afterStep1.steps[0]).toMatchObject({
      status: 'APPROVED',
      isOverride: true,
      overrideScope: 'STEP',
      decidedBy: { employeeCode: superEmp.employeeCode },
      overriddenFor: { employeeCode: managerEmp.employeeCode },
      comment: 'Manager is travelling',
    })
    expect(afterStep1.steps[1]?.status).toBe('OPEN')

    // Change history resolves overriddenForId to the manager's name
    const history = await changeHistoryService.listChangeHistory(superViewer, { model: 'ApprovalRequestStep', actorCode: superEmp.employeeCode, pageSize: 20 })
    const overriddenEntry = history.items.find((item) => item.changes.some((c) => c.field === 'overriddenForId' && c.after !== null))
    const resolvedName = overriddenEntry?.changes.find((c) => c.field === 'overriddenForId')?.after
    expect(typeof resolvedName).toBe('string')
    expect(String(resolvedName)).not.toMatch(/^#\d+$/)

    const decidedList = await approvalsService.listDecided(superViewer)
    expect(decidedList.find((r) => r.id === reqId)?.decision).toMatchObject({ status: 'APPROVED', isOverride: true, overrideScope: 'STEP' })
  })

  it('overrides a held request with no open step and supports HIRING full-request override while preserving termsHash', async () => {
    // 1. Held request (company B has no holder for roleId, and no fallback for company B)
    const reqHeld = await raiseJobChange(empB.employeeCode, hrViewer)
    const heldView = await call(approvalsRouter.get, { id: reqHeld }, { context: contextOf(superViewer) })
    expect(heldView.held).not.toBeNull()
    const heldList = await call(approvalsRouter.listAllPending, { filter: 'HELD', search: empB.employeeCode }, { context: contextOf(superViewer) })
    expect(heldList.items.map((r) => r.id)).toContain(reqHeld)
    const overriddenHeld = await call(approvalsRouter.override, { id: reqHeld, approve: true, scope: 'FULL_REQUEST', reason: 'Approver role not yet assigned' }, { context: contextOf(superViewer) })
    expect(overriddenHeld.status).toBe('APPROVED')
    expect(overriddenHeld.held).toBeNull()

    // 2. HIRING workflow override
    const writer = await vi.importActual<typeof import('../src/modules/letter-templates/letter-templates.service.js')>('../src/modules/letter-templates/letter-templates.service.js')
    vi.spyOn(writer, 'writeLetter').mockResolvedValue(Buffer.from('%PDF-1.4\n%%EOF'))
    const [hrHeadRole, ceoRole] = await Promise.all(['HR Head', 'CEO'].map((name) => prisma.role.upsert({ where: { name }, create: { name, ...createdBy(0) }, update: {}, select: { id: true } })))
    const [hodEmp, hrHeadEmp, ceoEmp] = await Promise.all([
      createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA }),
      createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA }),
      createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA }),
    ])
    await Promise.all([giveLogin(hodEmp.id, []), giveLogin(hrHeadEmp.id, [{ roleId: hrHeadRole!.id, companyId: companyA }]), giveLogin(ceoEmp.id, [{ roleId: ceoRole!.id, companyId: companyA }])])
    const post = await prisma.plantDepartment.findUniqueOrThrow({ where: { plantId_departmentId: { plantId: plantA, departmentId: deptA } } })
    await prisma.hodAppointment.updateMany({ where: { postId: post.id, endsAt: null }, data: { endsAt: new Date('2025-12-31'), ...by } })
    await prisma.hodAppointment.create({ data: { postId: post.id, employeeId: hodEmp.id, startsAt: new Date('2026-01-01'), ...by } })
    await chainsService.saveChain(chainsAdmin, { kind: 'HIRING', companyId: companyA, steps: [{ approverType: 'REPORTING_MANAGER' }, { approverType: 'HOD' }, { approverType: 'ROLE', roleId: hrHeadRole!.id }, { approverType: 'ROLE', roleId: ceoRole!.id }] })
    const cand = await createApprovedCandidate({
      firstName: 'Hiring Override', lastName: tag, mobile: '9000000881', personalEmail: `hire-ovr-${tag.toLowerCase()}@demo.example`,
      companyId: companyA, plantId: plantA, departmentId: deptA, designationId: designation,
      joiningType: 'OVERSEAS', employmentType: 'PERMANENT', workforceCategory: 'WHITE_COLLAR', annualCtc: 1_200_000,
      proposedJoiningDate: new Date('2099-02-01'), offerValidUntil: new Date('2099-01-25'),
    }, superViewer, { managerId: managerEmp.id, hodId: hodEmp.id })
    await attachReviewPayslip(cand.id)
    const initialView = await approvalView(cand.id, hrViewer)
    // the review is sent with the LOI it later sends (2026-12-13)
    const loi = (await prisma.letterTemplate.create({ data: { kind: 'LETTER_OF_INTENT', name: `LOI OVR ${tag}`, body: '{}', ...by } })).id
    await submitApproval(cand.id, managerEmp.id, hodEmp.id, loi, hrViewer, null, initialView.candidateUpdatedAt)
    const submitted = await approvalView(cand.id, hrViewer)
    const queue = await call(approvalsRouter.listAllPending, {
      feature: 'HIRING', search: `candidate #${cand.id}`,
    }, { context: contextOf(masterEssViewer) })
    expect(queue.items).toMatchObject([{
      id: submitted.row!.requestId, candidate: { id: cand.id }, canOverride: true, isOwn: false,
    }])

    const hireOverridden = await call(approvalsRouter.override, { id: submitted.row!.requestId, approve: true, scope: 'FULL_REQUEST', reason: 'Urgent executive override' }, { context: contextOf(superViewer) })
    expect(hireOverridden.status).toBe('APPROVED')
    expect(hireOverridden.steps).toHaveLength(4)
    expect(hireOverridden.steps.every((s) => s.status === 'APPROVED' && s.isOverride && s.overrideScope === 'FULL_REQUEST')).toBe(true)
    const sent = await offerLettersService.sendOffer(cand.id, loi, superViewer)
    expect(sent.candidate.loiNumber).toBeTruthy()
  })

  // the user, 2026-12-19: Master overrides a hiring review step by step - the HR Head step's override approves the review's
  // documents too (a rejected one included), so the real CEO can then approve; Master sees the review read-only first
  it('overrides hiring steps one by one; the HR Head step approves the documents and the CEO then approves normally', async () => {
    const writer = await vi.importActual<typeof import('../src/modules/letter-templates/letter-templates.service.js')>('../src/modules/letter-templates/letter-templates.service.js')
    vi.spyOn(writer, 'writeLetter').mockResolvedValue(Buffer.from('%PDF-1.4\n%%EOF'))
    const [hrHeadRole, ceoRole] = await Promise.all(['HR Head', 'CEO'].map((name) => prisma.role.upsert({ where: { name }, create: { name, ...createdBy(0) }, update: {}, select: { id: true } })))
    const [hodEmp, hrHeadEmp, ceoEmp] = await Promise.all([
      createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA }),
      createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA }),
      createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA }),
    ])
    await Promise.all([giveLogin(hodEmp.id, []), giveLogin(hrHeadEmp.id, [{ roleId: hrHeadRole!.id, companyId: companyA }]), giveLogin(ceoEmp.id, [{ roleId: ceoRole!.id, companyId: companyA }])])
    // a department of its own: the earlier hiring test appointed the HOD of deptA
    const deptS = (await createDepartment()).id
    await plantsService.addPlantDepartments(plantA, [deptS], SYSTEM_ACTOR)
    const post = await prisma.plantDepartment.findUniqueOrThrow({ where: { plantId_departmentId: { plantId: plantA, departmentId: deptS } } })
    await prisma.hodAppointment.create({ data: { postId: post.id, employeeId: hodEmp.id, startsAt: new Date('2026-01-01'), ...by } })
    await chainsService.saveChain(chainsAdmin, { kind: 'HIRING', companyId: companyA, steps: [{ approverType: 'REPORTING_MANAGER' }, { approverType: 'HOD' }, { approverType: 'ROLE', roleId: hrHeadRole!.id }, { approverType: 'ROLE', roleId: ceoRole!.id }] })
    const cand = await createApprovedCandidate({
      firstName: 'Hiring Steps', lastName: tag, mobile: '9000000882', personalEmail: `hire-steps-${tag.toLowerCase()}@demo.example`,
      companyId: companyA, plantId: plantA, departmentId: deptS, designationId: designation,
      joiningType: 'OVERSEAS', employmentType: 'PERMANENT', workforceCategory: 'WHITE_COLLAR', annualCtc: 1_200_000,
      proposedJoiningDate: new Date('2099-02-01'), offerValidUntil: new Date('2099-01-25'),
    }, superViewer, { managerId: managerEmp.id, hodId: hodEmp.id })
    await attachReviewPayslip(cand.id)
    // a document the HR Head rejected - the override approves it too (the user's choice)
    const rejected = await prisma.candidateDocument.create({ data: { candidateId: cand.id, type: 'OTHER_DOCUMENT', label: 'Experience letter', storageKey: `test/${cand.id}/other-${tag}`, fileName: 'experience.pdf', mimeType: 'application/pdf', sizeBytes: 1, verificationStatus: 'REJECTED', rejectionReason: 'Unreadable', reviewedById: hrHeadEmp.id, reviewedAt: new Date(), ...by }, select: { id: true } })
    const loi = (await prisma.letterTemplate.create({ data: { kind: 'LETTER_OF_INTENT', name: `LOI STEPS ${tag}`, body: '{}', ...by } })).id
    const view = await approvalView(cand.id, hrViewer)
    const review = await submitApproval(cand.id, managerEmp.id, hodEmp.id, loi, hrViewer, null, view.candidateUpdatedAt, { hrHeadId: hrHeadEmp.id, ceoId: ceoEmp.id })
    const requestId = (await approvalView(cand.id, hrViewer)).row!.requestId

    // the read-only view: Master / Super Admin only, with the proposed pay
    await expect(recruitmentInbox(hrViewer, { requestId })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect((await recruitmentInbox(masterEssViewer, { requestId }))[0]).toMatchObject({ requestId, stage: 0, pay: { annual: 1_200_000 }, record: { decisions: [], changes: [], heldReason: null } })
    // the reviewers' own queue carries no record
    expect((await recruitmentInbox(masterEssViewer))[0]?.record).toBeUndefined()
    expect((await reviewDocuments(masterEssViewer, requestId)).documents).toHaveLength(2)
    await expect(offerLettersService.previewReviewLoi(requestId, masterEssViewer)).resolves.toBeDefined()

    for (const stepNo of [1, 2]) {
      const after = await call(approvalsRouter.override, { id: requestId, approve: true, scope: 'STEP', reason: `Approver away (step ${stepNo})` }, { context: contextOf(masterEssViewer) })
      expect(after.steps.find((s) => s.stepNo === stepNo)).toMatchObject({ status: 'APPROVED', isOverride: true, overrideScope: 'STEP' })
    }
    const docsBefore = await prisma.candidateDocument.findMany({ where: { candidateId: cand.id, isDeleted: false }, select: { verificationStatus: true } })
    expect(docsBefore.some((d) => d.verificationStatus !== 'VERIFIED')).toBe(true)
    const afterHrHead = await call(approvalsRouter.override, { id: requestId, approve: true, scope: 'STEP', reason: 'HR Head on leave' }, { context: contextOf(masterEssViewer) })
    expect(afterHrHead.steps.find((s) => s.stepNo === 3)).toMatchObject({ status: 'APPROVED', isOverride: true })
    expect((await prisma.approvalRequestStep.findFirstOrThrow({ where: { requestId, stepNo: 3 }, select: { overriddenForId: true } })).overriddenForId).toBe(hrHeadEmp.id)
    expect(afterHrHead.steps.find((s) => s.stepNo === 4)?.status).toBe('OPEN')
    const docs = await prisma.candidateDocument.findMany({ where: { candidateId: cand.id, isDeleted: false }, select: { id: true, verificationStatus: true, reviewedById: true, rejectionReason: true } })
    expect(docs.length).toBe(2)
    expect(docs.every((d) => d.verificationStatus === 'VERIFIED' && d.reviewedById === masterEmp.id && d.rejectionReason === null)).toBe(true)

    // a document approved by anyone else still holds the CEO
    const ceoViewer = { ...userWith(ceoEmp, []), activeRoleId: ceoRole!.id }
    await prisma.candidateDocument.update({ where: { id: rejected.id }, data: { reviewedById: hrEmp.id } })
    await expect(decideApproval(review.id, 3, 'APPROVE', undefined, ceoViewer)).rejects.toThrow('approves every document')
    await prisma.candidateDocument.update({ where: { id: rejected.id }, data: { reviewedById: masterEmp.id } })
    await decideApproval(review.id, 3, 'APPROVE', undefined, ceoViewer)
    const done = await call(approvalsRouter.get, { id: requestId }, { context: contextOf(masterEssViewer) })
    expect(done.status).toBe('APPROVED')
    expect(done.steps.find((s) => s.stepNo === 4)).toMatchObject({ status: 'APPROVED', isOverride: false })
    expect((await prisma.approvalRequestStep.findFirstOrThrow({ where: { requestId, stepNo: 4 }, select: { decidedById: true } })).decidedById).toBe(ceoEmp.id)
  })

  it('overrides PAYROLL and enforces EXIT_CLEARANCE preconditions before allowing override', async () => {
    // 1. EXIT_CLEARANCE precondition guard
    const itRole = await createRole({ EXIT_CLEARANCE: 'WRITE' })
    const adminRole = await createRole({ EXIT_CLEARANCE: 'WRITE' })
    const finRole = await createRole({ EXIT_CLEARANCE: 'WRITE' })
    const hrExitRole = await createRole({ EXIT_MANAGEMENT: 'WRITE' })
    await chainsService.saveChain(chainsAdmin, {
      kind: 'SEPARATION',
      companyId: companyA,
      steps: [{ approverType: 'REPORTING_MANAGER' }, { approverType: 'HOD' }, { approverType: 'ROLE', roleId: hrExitRole.id }],
    })
    await separationsService.savePolicy(superViewer, {
      companyId: companyA, updatedAt: null, hrFinaliserRoleId: hrExitRole.id, terminationApprovalRequired: false, interviewEnabled: false, interviewReviewerRoleId: null,
      rules: [
        { label: 'IT', stage: 'IT', roleId: itRole.id, isRequired: true, isActive: true },
        { label: 'Admin', stage: 'ADMIN', roleId: adminRole.id, isRequired: true, isActive: true },
        { label: 'Finance', stage: 'FINANCE', roleId: finRole.id, isRequired: true, isActive: true },
      ],
    })
    const leaver = await createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA })
    await giveLogin(leaver.id, [])
    const lwd = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 40))
    await separationsService.submit(userWith(leaver, []), { requestedLwd: lwd, reason: 'Moving on' })
    const exitCase = (await separationsService.list(superViewer, { companyId: companyA, page: 1 })).items.find((i) => i.employee.employeeCode === leaver.employeeCode)!
    // Business preconditions remain enforced on override: missing notice terms still refuse approval until HR resolves them.
    await expect(call(approvalsRouter.override, { id: exitCase.approvalRequestId!, approve: true, scope: 'FULL_REQUEST', reason: 'Too early before notice resolution' }, { context: contextOf(superViewer) })).rejects.toMatchObject({ code: 'CONFLICT' })
    await separationsService.resolveNotice(superViewer, { id: exitCase.id, noticeMonths: '1M', reason: 'Standard confirmed notice' })
    await call(approvalsRouter.override, { id: exitCase.approvalRequestId!, approve: true, scope: 'FULL_REQUEST', reason: 'Approve exit by Super Admin' }, { context: contextOf(superViewer) })
    const afterExit = await separationsService.getCase(superViewer, exitCase.id)
    const itClearance = afterExit.clearances.find((c) => c.stage === 'IT')!
    expect(itClearance.approvalRequestId).not.toBeNull()
    const itCleared = await call(approvalsRouter.override, { id: itClearance.approvalRequestId!, approve: true, scope: 'STEP', reason: 'Super Admin clears IT' }, { context: contextOf(superViewer) })
    expect(itCleared.status).toBe('APPROVED')

    // 2. PAYROLL pay-run override: Super Admin overrides run sent by payroll preparer
    await madeUpSettings(2132, 'ZX')
    await roleComponents()
    const payMonth = new Date(Date.UTC(2133, 1, 1))
    const setup = await payrollService.getSetup(superViewer, { payMonth })
    const payCompany = await createCompany()
    await companiesService.updateCompany({ id: payCompany.id, isIndiaPayroll: true, pfEstablishmentCode: 'WBOVR0012345', esicEmployerCode: '12345678901239991' }, SYSTEM_ACTOR)
    const payPlant = (await createPlant(payCompany.id)).id
    const worker = await createEmployee({ companyId: payCompany.id, plantId: payPlant })
    const location = await workLocationIn('ZX')
    await placeAt(worker.id, location.id)
    await prisma.$transaction((tx) =>
      employeesService.saveSalary(worker.id, { salaryStructureId: null, effectiveFrom: new Date(Date.UTC(2026, 0, 1)), annualCtc: 300000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basicComponent, monthlyAmount: 25000 }] }, false, SYSTEM_ACTOR, tx),
    )
    const days = daysIn(setup.attendanceFrom, setup.attendanceTo)
    const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000)
    await prisma.attendanceDay.createMany({
      data: Array.from({ length: days }, (_, i) => ({ employeeId: worker.id, date: addDays(setup.attendanceFrom, i), status: 'PRESENT' as const, firstHalf: 'PRESENT' as const, secondHalf: 'PRESENT' as const, autoStatus: 'PRESENT' as const, punchCount: 0, workedMinutes: 0, lateMinutes: 0, earlyMinutes: 0, ...by })),
    })
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date(Date.UTC(2000, 0, 1)) })
    const payRole = await createRole({ PAYROLL: 'READ', SALARY: 'READ' })
    const payApprover = await createEmployee({ companyId: companyA, plantId: plantA, departmentId: deptA })
    await giveLogin(payApprover.id, [{ roleId: payRole.id, companyId: payCompany.id }])
    await chainsService.saveChain(superViewer, { kind: 'PAY_RUN', companyId: payCompany.id, steps: [{ approverType: 'ROLE', roleId: payRole.id, seesConfidential: true }] })

    const prepViewer = userWith(hrEmp, [{ access: { PAYROLL: 'WRITE', SALARY: 'WRITE' }, rows: [row(payCompany.id, null, null)] }])
    const createdRun = await payrollService.createRun(prepViewer, { companyId: payCompany.id, payMonth, expectedAttendanceFrom: setup.attendanceFrom, expectedAttendanceTo: setup.attendanceTo })
    const computedRun = await calculationService.compute(prepViewer, { runId: createdRun.id, expectedComputedAt: null })
    const openWarnings = (await checksService.listChecks(prepViewer, { runId: createdRun.id })).items.map((w) => ({ personId: w.personId, warning: w.warning }))
    if (openWarnings.length) await checksService.acknowledge(prepViewer, { runId: createdRun.id, items: openWarnings, comment: 'Test override acknowledgement' })
    await inputsService.closeInputs(prepViewer, { runId: createdRun.id })
    const sentRun = await payrollService.sendRun(prepViewer, { runId: createdRun.id })
    expect(computedRun.people).toBe(1)
    expect(sentRun.approval?.requestId).toBeTruthy()

    const payOverridden = await call(approvalsRouter.override, { id: sentRun.approval!.requestId, approve: true, scope: 'FULL_REQUEST', reason: 'Payroll head absent; Super Admin finalises' }, { context: contextOf(superViewer) })
    expect(payOverridden.status).toBe('APPROVED')
    expect((await payrollService.getRun(superViewer, { id: createdRun.id })).status).toBe('FINALISED')
  })
})
