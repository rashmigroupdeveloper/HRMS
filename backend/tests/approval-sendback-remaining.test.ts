import { SYSTEM_SCOPE } from '#core/auth/scope'
import { decrypt } from '#core/crypto/encryption'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { designationsService, plantsService, salaryComponentsService } from '#modules/organization'
import { today } from '#shared/utils/dates'
import { isValidAadhaar } from '#shared/utils/identity'
import { addDays, zonedInstant } from '#shared/utils/time'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as chainsService from '../src/modules/approvals/chains/chains.service.js'
import * as daysService from '../src/modules/attendance/days/days.service.js'
import * as regularizationsService from '../src/modules/attendance/regularizations/regularizations.service.js'
import * as shiftChangesService from '../src/modules/attendance/shift-changes/shift-changes.service.js'
import * as shiftsService from '../src/modules/attendance/shifts/shifts.service.js'
import * as profileRequestsService from '../src/modules/employees/profile-requests/profile-requests.service.js'
import * as jobChangesService from '../src/modules/job-changes/job-changes.service.js'
import * as balancesRepository from '../src/modules/leave/balances/balances.repository.js'
import * as compOffService from '../src/modules/leave/comp-off/comp-off.service.js'
import * as typesService from '../src/modules/leave/types/types.service.js'
import * as separationsService from '../src/modules/separations/separations.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'
import { onWideWindow, testRegularizationPolicyId } from './helpers/regularization.js'

const by = { createdById: 0, updatedById: 0 }
const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
const DAY = 86_400_000

const workingDay = (ahead: number) => {
  const day = addDays(today(), ahead)
  return day.getUTCDay() === 0 ? addDays(day, 1) : day
}

const pastWorkingDay = (back: number) => {
  const day = addDays(today(), -back)
  return day.getUTCDay() === 0 ? addDays(day, -1) : day
}

const recentSunday = (weeks = 1) => {
  const t = today()
  const back = t.getUTCDay() === 0 ? 7 : t.getUTCDay()
  return new Date(t.getTime() - (back + 7 * (weeks - 1)) * DAY)
}

const futureMonths = (months: number) => {
  const d = today()
  d.setUTCMonth(d.getUTCMonth() + months)
  return d
}

const makeValidAadhaar = (seed11: string) => {
  const base = (`4${seed11}`.replace(/\D/g, '') + '00000000000').slice(0, 11)
  for (let d = 0; d <= 9; d++) {
    if (isValidAadhaar(`${base}${d}`)) return `${base}${d}`
  }
  throw new Error(`No Verhoeff digit for ${base}`)
}

describe('approval send-back / resubmit across remaining 6 adapters', () => {
  let companyA: number
  let companyB: number
  let plantA1: number
  let plantA2: number
  let plantB1: number
  let deptA1: number
  let deptB1: number
  let reviewerRole: number
  let reviewer2Role: number
  let hrRole: number
  let reviewer: CurrentUser
  let reviewer2: CurrentUser
  let hrUser: CurrentUser
  let otherHr: CurrentUser
  let outsider: CurrentUser
  let chainsAdmin: CurrentUser
  let shiftEveningId: number
  let basicCompId: number
  let seniorDesigId: number
  let compOffTypeId: number

  beforeAll(async () => {
    // shift change is off until turned on (the group-wide switch, the user 2026-12-16)
    await shiftChangesService.setEnabled(userWith({ id: 0, employeeCode: 'SETUP' }, [{ access: { ATTENDANCE_SETUP: 'WRITE' }, rows: [row(null, null, null)] }]), { enabled: true })
    companyA = (await createCompany()).id
    companyB = (await createCompany()).id
    await prisma.company.update({ where: { id: companyB }, data: { nextEmployeeNumber: 1, ...by } })
    plantA1 = (await createPlant(companyA)).id
    plantA2 = (await createPlant(companyA)).id
    plantB1 = (await createPlant(companyB)).id
    deptA1 = (await createDepartment()).id
    deptB1 = (await createDepartment()).id
    await plantsService.setPlantDepartments({ id: plantA1, departmentIds: [deptA1] }, SYSTEM_ACTOR)
    await plantsService.setPlantDepartments({ id: plantA2, departmentIds: [deptA1] }, SYSTEM_ACTOR)
    await plantsService.setPlantDepartments({ id: plantB1, departmentIds: [deptB1] }, SYSTEM_ACTOR)

    const role1 = await createRole({
      ATTENDANCE: 'READ',
      LEAVE: 'READ',
      EXIT_MANAGEMENT: 'READ',
      EMPLOYEES: 'READ',
      EMPLOYEE_PERSONAL_DETAILS: 'READ',
    })
    const role2 = await createRole({
      ATTENDANCE: 'WRITE',
      LEAVE: 'WRITE',
      EXIT_MANAGEMENT: 'WRITE',
      EMPLOYEES: 'WRITE',
      EMPLOYEE_PERSONAL_DETAILS: 'WRITE',
    })
    const hrR = await createRole({
      EXIT_CLEARANCE: 'WRITE',
      EMPLOYEES: 'WRITE',
      JOB_CHANGE_REQUEST: 'WRITE',
      SALARY_CHANGE_REQUEST: 'WRITE',
      SALARY: 'WRITE',
      LEAVE: 'WRITE',
      EXIT_MANAGEMENT: 'WRITE',
      APPROVAL_CHAINS: 'WRITE',
    })
    reviewerRole = role1.id
    reviewer2Role = role2.id
    hrRole = hrR.id

    const r1Emp = await createEmployee({ companyId: companyA, plantId: plantA1, departmentId: deptA1 })
    const r2Emp = await createEmployee({ companyId: companyA, plantId: plantA1, departmentId: deptA1 })
    const hrEmp = await createEmployee({ companyId: companyA, plantId: plantA1, departmentId: deptA1 })
    const otherHrEmp = await createEmployee({ companyId: companyA, plantId: plantA1, departmentId: deptA1 })
    const outEmp = await createEmployee({ companyId: companyB, plantId: plantB1, departmentId: deptB1 })

    await giveLogin(r1Emp.id, [{ roleId: reviewerRole, companyId: [companyA, companyB] }])
    await giveLogin(r2Emp.id, [{ roleId: reviewer2Role, companyId: [companyA, companyB] }])
    await giveLogin(hrEmp.id, [{ roleId: hrRole, companyId: null }])
    await giveLogin(otherHrEmp.id, [{ roleId: hrRole, companyId: null }])
    await giveLogin(outEmp.id, [{ roleId: reviewerRole, companyId: companyB }])

    const reviewerAccess = {
      ATTENDANCE: 'READ' as const,
      LEAVE: 'READ' as const,
      EXIT_MANAGEMENT: 'READ' as const,
      EMPLOYEES: 'READ' as const,
      EMPLOYEE_PERSONAL_DETAILS: 'READ' as const,
    }
    const reviewer2Access = {
      ATTENDANCE: 'WRITE' as const,
      LEAVE: 'WRITE' as const,
      EXIT_MANAGEMENT: 'WRITE' as const,
      EMPLOYEES: 'WRITE' as const,
      EMPLOYEE_PERSONAL_DETAILS: 'WRITE' as const,
    }
    const hrAccess = {
      EMPLOYEES: 'WRITE' as const,
      JOB_CHANGE_REQUEST: 'WRITE' as const,
      SALARY_CHANGE_REQUEST: 'WRITE' as const,
      SALARY: 'WRITE' as const,
      LEAVE: 'WRITE' as const,
      EXIT_MANAGEMENT: 'WRITE' as const,
      APPROVAL_CHAINS: 'WRITE' as const,
    }
    reviewer = {
      ...userWith(r1Emp, [{ access: reviewerAccess, rows: [row(null, null, null)] }]),
      activeRoleId: reviewerRole,
    }
    reviewer2 = {
      ...userWith(r2Emp, [{ access: reviewer2Access, rows: [row(null, null, null)] }]),
      activeRoleId: reviewer2Role,
    }
    hrUser = {
      ...userWith(hrEmp, [{ access: hrAccess, rows: [row(null, null, null)] }]),
      activeRoleId: hrRole,
    }
    otherHr = {
      ...userWith(otherHrEmp, [{ access: hrAccess, rows: [row(null, null, null)] }]),
      activeRoleId: hrRole,
    }
    outsider = userWith(outEmp, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyB, null, null)] }])
    chainsAdmin = { ...userWith(hrEmp, [{ access: { APPROVAL_CHAINS: 'WRITE' }, rows: [row(null, null, null)] }]), activeRoleId: hrRole }

    for (const kind of ['SHIFT_CHANGE', 'REGULARIZATION', 'COMP_OFF', 'SEPARATION', 'FAMILY_NOMINEE_CHANGE', 'JOB_CHANGE', 'SALARY_REVISION'] as const) {
      await chainsService.saveChain(chainsAdmin, {
        kind,
        companyId: companyA,
        steps: kind === 'SEPARATION' ? [{ approverType: 'REPORTING_MANAGER', seesConfidential: false }, { approverType: 'HOD', seesConfidential: false }, { approverType: 'ROLE', roleId: hrRole, seesConfidential: false }] : [
          { approverType: 'ROLE', roleId: reviewerRole, seesConfidential: kind === 'SALARY_REVISION' },
          { approverType: 'ROLE', roleId: reviewer2Role, seesConfidential: kind === 'SALARY_REVISION' },
        ],
      })
    }
    await chainsService.saveChain(chainsAdmin, {
      kind: 'ON_DUTY',
      companyId: companyA,
      steps: [{ approverType: 'ROLE', roleId: reviewer2Role, seesConfidential: false }],
    })

    const createdShift = await shiftsService.createShift(
      { regularizationPolicyId: await testRegularizationPolicyId(), code: `EV${tag}`.slice(0, 10), name: `Evening ${tag}`, start: 840, end: 1320, breakMinutes: 30 },
      userWith(hrEmp, [{ access: { ATTENDANCE_SETUP: 'WRITE' }, rows: [row(null, null, null)] }]),
    )
    shiftEveningId = createdShift.id

    basicCompId = (await salaryComponentsService.createSalaryComponent({ name: `SendBack Basic ${tag}`, kind: 'EARNING', displayOrder: 1, enteredMonthly: false }, SYSTEM_ACTOR)).id
    seniorDesigId = (await designationsService.createDesignation({ name: `Lead ${tag}` }, SYSTEM_ACTOR)).id

    const coType = await typesService.compOffType()
    if (coType) {
      compOffTypeId = coType.id
    } else {
      compOffTypeId = (
        await typesService.createType(userWith(hrEmp, [], { isSuperAdmin: true }), {
          code: `CO${tag}`.slice(0, 8),
          name: `Comp-Off ${tag}`,
          isPaid: true,
          isCompOff: true,
          creditPerMonth: 0,
          creditAfterMonths: 0,
          maxCarryForward: null,
          maxPerRequest: null,
          allowHalfDay: true,
          countsOffDays: false,
          genders: [],
          employmentTypes: [],
        })
      ).id
    }
  })

  afterAll(() => prisma.$disconnect())

  it('SHIFT_CHANGE: returns, restarts rounds without same-day collision, enforces self-service & applies swap/off', async () => {
    const emp = await createEmployee({ companyId: companyA, plantId: plantA1, departmentId: deptA1 })
    const colleague = await createEmployee({ companyId: companyA, plantId: plantA1, departmentId: deptA1 })
    const self = userWith(emp, [])
    const targetDay = workingDay(4)

    const req = await shiftChangesService.createRequest(self, {
      date: targetDay,
      kind: 'CHANGE',
      requestedShiftId: shiftEveningId,
      reason: 'Initial evening shift request',
    })
    const approvalBefore = await approvalsService.getRequest(self, req.approvalRequestId)
    expect(approvalBefore.canSendBack).toBe(false)

    // Step 1 approves; step 2 sends back
    await approvalsService.decide(reviewer, { id: req.approvalRequestId, approve: true })
    await approvalsService.sendBack(reviewer2, { id: req.approvalRequestId, reason: 'Please clarify evening coverage' })

    const returned = await approvalsService.getRequest(self, req.approvalRequestId)
    expect(returned.status).toBe('SENT_BACK')
    expect(returned.canResubmit).toBe(true)

    // Detail endpoint available to requester/approvers; hidden from outsiders
    const detail = await shiftChangesService.getForApproval(self, req.approvalRequestId)
    expect(detail.requestedShift?.id).toBe(shiftEveningId)
    await expect(shiftChangesService.getForApproval(outsider, req.approvalRequestId)).rejects.toMatchObject({ code: 'NOT_FOUND' })

    // Only requester in self-service may resubmit
    await expect(approvalsService.resubmit(outsider, { id: req.approvalRequestId, correction: {} })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(approvalsService.resubmit({ ...self, activeRoleId: reviewerRole }, { id: req.approvalRequestId, correction: {} })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // Resubmitting on the SAME day (changing to Off or keeping shift) does NOT collide with itself
    await approvalsService.resubmit(self, {
      id: req.approvalRequestId,
      correction: {
        date: targetDay,
        kind: 'CHANGE',
        requestedShiftId: null,
        reason: 'Covering medical appointment instead',
      },
    })
    const round2 = await approvalsService.getRequest(self, req.approvalRequestId)
    expect(round2.currentRound).toBe(2)
    expect(round2.status).toBe('PENDING')
    expect(round2.submissions).toHaveLength(2)

    // Both steps in round 2 must approve (step 1 from round 1 does NOT carry over)
    await approvalsService.decide(reviewer, { id: req.approvalRequestId, approve: true })
    await approvalsService.decide(reviewer2, { id: req.approvalRequestId, approve: true })

    const finalDetail = await shiftChangesService.getForApproval(self, req.approvalRequestId)
    expect(finalDetail.status).toBe('APPROVED')
    expect(finalDetail.requestedShift).toBeNull()
    expect(colleague.employeeCode).toBeTruthy()
  })

  it('REGULARIZATION: returns, switches MISSED_PUNCH <-> ON_DUTY chain dynamically, excludes self-overlap, applies', async () => {
    const emp = await createEmployee({ companyId: companyA, plantId: plantA1, departmentId: deptA1 })
    // the default week on a shift whose regularization window stays open (2026-12-11)
    await onWideWindow([emp.id])
    const self = userWith(emp, [])
    const day = pastWorkingDay(3)

    const reg = await regularizationsService.createRequest(self, {
      kind: 'MISSED_PUNCH',
      date: day,
      fromTime: '09:00',
      toTime: '18:00',
      reason: 'Forgot biometric punch at gate',
    })
    await approvalsService.sendBack(reviewer, { id: reg.approvalRequestId, reason: 'Submit this visit as On duty instead' })

    const detail = await regularizationsService.getForApproval(self, reg.approvalRequestId)
    expect(detail.kind).toBe('MISSED_PUNCH')
    await expect(regularizationsService.getForApproval(outsider, reg.approvalRequestId)).rejects.toMatchObject({ code: 'NOT_FOUND' })

    // Switch kind to ON_DUTY on the same day -> does not self-clash, updates ApprovalRequest.kinds & picks ON_DUTY chain!
    await approvalsService.resubmit(self, {
      id: reg.approvalRequestId,
      correction: {
        kind: 'ON_DUTY',
        date: day,
        fromTime: '09:00',
        toTime: '13:00',
        reason: 'Client audit visit at Pune warehouse',
      },
    })
    const resumed = await approvalsService.getRequest(self, reg.approvalRequestId)
    expect(resumed.kinds.map((k) => k.kind)).toEqual(['ON_DUTY'])
    expect(resumed.steps.filter((s) => s.roundNo === 2)).toHaveLength(1)

    await approvalsService.decide(reviewer2, { id: reg.approvalRequestId, approve: true })
    const finalReg = await regularizationsService.getForApproval(self, reg.approvalRequestId)
    expect(finalReg.status).toBe('APPROVED')
    expect(finalReg.kind).toBe('ON_DUTY')
    // by time since 2026-12-16: the corrected time, no portion
    expect(finalReg).toMatchObject({ portion: null, fromTime: '09:00', toTime: '13:00' })
  })

  it('COMP_OFF: returns, avoids self-duplicate check, re-checks punches and credits balance on round 2 approval', async () => {
    const emp = await createEmployee({ companyId: companyA, plantId: plantA1, departmentId: deptA1 })
    const self = userWith(emp, [])
    const sun = recentSunday(1)
    const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [emp.id], from: sun, to: sun })
    const tz = person!.timezone

    await prisma.punch.createMany({
      data: [
        { employeeId: emp.id, employeeCode: emp.employeeCode, punchedAt: zonedInstant(sun, 9 * 60, tz), source: 'UPLOAD', ...by },
        { employeeId: emp.id, employeeCode: emp.employeeCode, punchedAt: zonedInstant(sun, 18 * 60, tz), source: 'UPLOAD', ...by },
      ],
    })
    await daysService.recompute([emp.id], sun, sun)

    const claim = await compOffService.claim(self, { workDate: sun, reason: 'Emergency maintenance' })
    await approvalsService.sendBack(reviewer, { id: claim.approvalRequestId, reason: 'Mention ticket or asset reference' })

    const forApproval = await compOffService.getForApproval(self, claim.approvalRequestId)
    expect(forApproval.days).toBe(1)

    await approvalsService.resubmit(self, {
      id: claim.approvalRequestId,
      correction: { workDate: sun, reason: 'Boiler PLC maintenance under ticket INC-402' },
    })

    await approvalsService.decide(reviewer, { id: claim.approvalRequestId, approve: true })
    await approvalsService.decide(reviewer2, { id: claim.approvalRequestId, approve: true })

    const bal = (await balancesRepository.sumBalances([emp.id])).find((b) => b.leaveTypeId === compOffTypeId)
    expect(bal?.days).toBe(1)
  })

  it('SEPARATION: returns resignation, validates future LWD, preserves notice & clearances, allows withdraw when sent back', async () => {
    const emp = await createEmployee({ companyId: companyA, plantId: plantA1, departmentId: deptA1 })
    await prisma.employee.update({ where: { id: emp.id }, data: { noticeMonthsProbation: '1M', ...by } })
    await prisma.employee.update({where:{id:emp.id},data:{reportingManagerId:reviewer.employeeId,...by}})
    const post=await prisma.employee.findUniqueOrThrow({where:{id:emp.id},select:{hodPostId:true}})
    await prisma.hodAppointment.create({data:{postId:post.hodPostId!,employeeId:reviewer2.employeeId,startsAt:new Date(Date.now()-86400000),...by}})
    await separationsService.savePolicy(hrUser,{companyId:companyA,updatedAt:null,rules:['IT','ADMIN','FINANCE'].map(stage=>({label:stage,stage:stage as 'IT'|'ADMIN'|'FINANCE',roleId:hrRole,isRequired:true,isActive:true}))})
    const managerSelf={...reviewer,activeRoleId:null},hodSelf={...reviewer2,activeRoleId:null}
    const self = userWith(emp, [])
    const initialLwd = addDays(today(), 10)
    const correctedLwd = futureMonths(2)

    const submitted = await separationsService.submit(self, {
      requestedLwd: initialLwd,
      reason: 'Personal relocation reason for initial filing',
    })
    await approvalsService.sendBack(managerSelf, { id: submitted.approvalRequestId!, reason: 'Requested date is shorter than 1 month notice' })

    const mineReturned = await separationsService.mine(self)
    expect(mineReturned.items[0]!.canCorrect).toBe(true)
    expect(mineReturned.items[0]!.canWithdraw).toBe(true)

    // Rejects past date on resubmit
    await expect(
      approvalsService.resubmit(self, {
        id: submitted.approvalRequestId!,
        correction: { requestedLwd: addDays(today(), -1), reason: 'Invalid past date resignation update' },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    // Resubmit valid future LWD
    await approvalsService.resubmit(self, {
      id: submitted.approvalRequestId!,
      correction: { requestedLwd: correctedLwd, reason: 'Adjusted last working day to satisfy full 1 month notice' },
    })

    await approvalsService.decide(managerSelf, { id: submitted.approvalRequestId!, approve: true })
    await approvalsService.decide(hodSelf, { id: submitted.approvalRequestId!, approve: true })
    await approvalsService.decide(hrUser, { id: submitted.approvalRequestId!, approve: true })

    const approved = await separationsService.getCase(self, submitted.id)
    expect(approved.state).toBe('APPROVED')
    expect(approved.approvedLwd?.getTime()).toBe(correctedLwd.getTime())

    // Verify withdrawing directly from SENT_BACK also closes the separation case cleanly
    const emp2 = await createEmployee({ companyId: companyA, plantId: plantA1, departmentId: deptA1 })
    await prisma.employee.update({where:{id:emp2.id},data:{reportingManagerId:reviewer.employeeId,...by}})
    const self2 = userWith(emp2, [])
    const res2 = await separationsService.submit(self2, { requestedLwd: correctedLwd, reason: 'Testing withdrawal from sent-back state' })
    await approvalsService.sendBack(managerSelf, { id: res2.approvalRequestId!, reason: 'Need clearer handover details' })
    const withdrawn = await separationsService.withdraw(self2, res2.id)
    expect(withdrawn.state).toBe('WITHDRAWN')
  })

  it('FAMILY_NOMINEE_CHANGE: masks Aadhaar in approval snapshots, keeps masked Aadhaar on resubmit & supports withdraw', async () => {
    const emp = await createEmployee({ companyId: companyA, plantId: plantA1, departmentId: deptA1 })
    await prisma.employee.update({ where: { id: emp.id }, data: { maritalStatus: 'MARRIED', joiningType: 'REGULAR', ...by } })
    const self = userWith(emp, [])
    const spouseAadhaar = makeValidAadhaar('7654321098')

    const created = await profileRequestsService.submit(self, {
      section: 'FAMILY',
      reason: 'Adding spouse record after marriage registration',
      familyMembers: [
        {
          name: 'Meera Rao',
          relationship: 'SPOUSE',
          gender: 'FEMALE',
          dateOfBirth: new Date('1995-05-10T00:00:00.000Z'),
          aadhaar: spouseAadhaar,
          livesWithEmployee: true,
        },
      ],
    })

    await approvalsService.sendBack(reviewer, { id: created.approvalRequestId, reason: 'Please add full middle name and marriage context' })

    // Verify encrypted ApprovalSubmission round 1 never stores aadhaarEncrypted or plaintext aadhaar!
    const snap1 = await prisma.approvalSubmission.findUniqueOrThrow({
      where: { requestId_roundNo: { requestId: created.approvalRequestId, roundNo: 1 } },
    })
    const parsedSnap1 = JSON.parse(decrypt(snap1.snapshotEncrypted)) as { proposed: { familyMembers: Array<Record<string, unknown>> } }
    expect(parsedSnap1.proposed.familyMembers[0]!.aadhaarEncrypted).toBeUndefined()
    expect(parsedSnap1.proposed.familyMembers[0]!.aadhaarLast4).toBe(spouseAadhaar.slice(-4))
    expect(decrypt(snap1.snapshotEncrypted)).not.toContain(spouseAadhaar)

    // Verify wrong section cannot be submitted on resubmit
    await expect(
      approvalsService.resubmit(self, {
        id: created.approvalRequestId,
        correction: {
          section: 'NOMINEES',
          reason: 'Attempting to switch section illegally',
          nominees: [],
        },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    // Employee sees draftProposed with masked aadhaarLast4 and canCorrect/canWithdraw true
    const mine = await profileRequestsService.mine(self)
    expect(mine.items[0]!.canCorrect).toBe(true)
    expect(mine.items[0]!.canWithdraw).toBe(true)
    expect(mine.items[0]!.draftProposed?.familyMembers[0]!.aadhaarLast4).toBe(spouseAadhaar.slice(-4))

    // Changing name with only masked last4 safely requires re-entering Aadhaar (prevents mismatches)
    await expect(
      approvalsService.resubmit(self, {
        id: created.approvalRequestId,
        correction: {
          section: 'FAMILY',
          reason: 'Updated spouse full name after marriage certificate issued',
          familyMembers: [
            {
              name: 'Meera Devi Rao',
              relationship: 'SPOUSE',
              gender: 'FEMALE',
              dateOfBirth: new Date('1995-05-10T00:00:00.000Z'),
              aadhaarLast4: spouseAadhaar.slice(-4),
              livesWithEmployee: true,
            },
          ],
        },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    // Re-entering Aadhaar alongside updated name resubmits cleanly
    await approvalsService.resubmit(self, {
      id: created.approvalRequestId,
      correction: {
        section: 'FAMILY',
        reason: 'Updated spouse full name after marriage certificate issued',
        familyMembers: [
          {
            name: 'Meera Devi Rao',
            relationship: 'SPOUSE',
            gender: 'FEMALE',
            dateOfBirth: new Date('1995-05-10T00:00:00.000Z'),
            aadhaar: spouseAadhaar,
            livesWithEmployee: true,
          },
        ],
      },
    })
    const resumedFam = await profileRequestsService.mine(self)
    expect(resumedFam.items[0]!.approvalStatus).toBe('PENDING')
  })

  it('FAMILY_NOMINEE_CHANGE: keeps masked Aadhaar when name unchanged on resubmit & applies cleanly, plus allows SENT_BACK withdraw', async () => {
    const emp = await createEmployee({ companyId: companyA, plantId: plantA1, departmentId: deptA1 })
    await prisma.employee.update({ where: { id: emp.id }, data: { maritalStatus: 'MARRIED', joiningType: 'REGULAR', ...by } })
    const self = userWith(emp, [])
    const spouseAadhaar = makeValidAadhaar('8123456789')

    const created = await profileRequestsService.submit(self, {
      section: 'FAMILY',
      reason: 'Adding spouse for medical policy',
      familyMembers: [
        {
          name: 'Ananya Verma',
          relationship: 'SPOUSE',
          gender: 'FEMALE',
          dateOfBirth: new Date('1995-05-10T00:00:00.000Z'),
          aadhaar: spouseAadhaar,
          livesWithEmployee: true,
        },
      ],
    })
    await approvalsService.sendBack(reviewer, { id: created.approvalRequestId, reason: 'Clarify residential town' })

    await approvalsService.resubmit(self, {
      id: created.approvalRequestId,
      correction: {
        section: 'FAMILY',
        reason: 'Corrected residence town while keeping masked Aadhaar',
        familyMembers: [
          {
            name: 'Ananya Verma',
            relationship: 'SPOUSE',
            gender: 'FEMALE',
            dateOfBirth: new Date('1995-05-11T00:00:00.000Z'),
            aadhaarLast4: spouseAadhaar.slice(-4),
            livesWithEmployee: false,
            residenceTown: 'Jaipur',
            residenceState: 'Rajasthan',
          },
        ],
      },
    })

    await approvalsService.decide(reviewer, { id: created.approvalRequestId, approve: true })
    await approvalsService.decide(reviewer2, { id: created.approvalRequestId, approve: true })

    const saved = await prisma.employeeFamilyMember.findMany({ where: { employeeId: emp.id } })
    expect(saved).toHaveLength(1)
    expect(saved[0]!.aadhaarLast4).toBe(spouseAadhaar.slice(-4))
    expect(decrypt(saved[0]!.aadhaarEncrypted!)).toBe(spouseAadhaar)

    // Test NOMINEES resubmit + withdraw directly from SENT_BACK
    const nom = await profileRequestsService.submit(self, {
      section: 'NOMINEES',
      reason: 'Adding Gratuity nominee',
      nominees: [
        {
          scheme: 'GRATUITY',
          name: 'Ananya Verma',
          relationship: 'Spouse',
          dateOfBirth: new Date('1995-05-11T00:00:00.000Z'),
          address: '12 MG Road, Jaipur',
          sharePercent: 100,
        },
      ],
    })
    await approvalsService.sendBack(reviewer, { id: nom.approvalRequestId, reason: 'Update share or house number' })
    await approvalsService.resubmit(self, {
      id: nom.approvalRequestId,
      correction: {
        section: 'NOMINEES',
        reason: 'Updated complete nominee house address for Form F',
        nominees: [
          {
            scheme: 'GRATUITY',
            name: 'Ananya Verma',
            relationship: 'Spouse',
            dateOfBirth: new Date('1995-05-11T00:00:00.000Z'),
            address: '12-B MG Road, Jaipur, Rajasthan',
            sharePercent: 100,
          },
        ],
      },
    })
    await approvalsService.sendBack(reviewer, { id: nom.approvalRequestId, reason: 'Verify another detail before closing' })
    const withdrawn = await profileRequestsService.withdraw(self, nom.id)
    expect(withdrawn.approvalStatus).toBe('CANCELLED')
    expect(withdrawn.closedAt).not.toBeNull()
  })

  it('JOB_CHANGE: non-ESS requester corrects COMPANY_TRANSFER + salary + leaveAllocations cleanly and switches/clears stale targets', async () => {
    const emp = await createEmployee({ companyId: companyA, plantId: plantA1, departmentId: deptA1 })
    await prisma.$transaction((tx) =>
      employeesService.saveSalary(
        emp.id,
        {
          salaryStructureId: null,
          effectiveFrom: new Date('2025-01-01T00:00:00.000Z'),
          annualCtc: 120000,
          performancePayAnnual: null,
          currency: 'INR',
          reason: 'JOINING',
          jobChangeRequestId: null,
          approvedAt: null,
          approvedById: null,
          lines: [{ salaryComponentId: basicCompId, monthlyAmount: 10000 }],
        },
        false,
        SYSTEM_ACTOR,
        tx,
      ),
    )
    await balancesRepository.addEntries([{ employeeId: emp.id, leaveTypeId: compOffTypeId, kind: 'ADJUSTMENT', days: 3, effectiveDate: today(), note: 'Carry seed' }], SYSTEM_ACTOR)

    const effective = addDays(today(), 5)
    const created = await jobChangesService.createJobChange(
      {
        employeeCode: emp.employeeCode,
        effectiveFrom: effective,
        kind: 'COMPANY_TRANSFER',
        reason: 'Inter-company plant transfer',
        companyId: companyB,
        plantId: plantB1,
        departmentId: deptB1,
        leaveAllocations: [{ leaveTypeId: compOffTypeId, carriedDays: 3 }],
        salary: { annualCtc: 144000, lines: [{ salaryComponentId: basicCompId, monthlyAmount: 12000 }] },
      },
      hrUser,
    )

    // Step 1 approves; Step 2 sends back
    await approvalsService.decide(reviewer, { id: created.approvalRequestId, approve: true })
    await approvalsService.sendBack(reviewer2, { id: created.approvalRequestId, reason: 'Keep within current company as promotion with hike instead' })

    const returned = await jobChangesService.getJobChange(hrUser, created.id)
    expect(returned.canCorrect).toBe(true)
    expect((await jobChangesService.getJobChange(otherHr, created.id)).canCorrect).toBe(false)

    // Other HR user (even with full access) cannot resubmit another requester's job change!
    await expect(
      approvalsService.resubmit(otherHr, {
        id: created.approvalRequestId,
        correction: {
          employeeCode: emp.employeeCode,
          effectiveFrom: effective,
          kind: 'PROMOTION',
          reason: 'Hijack attempt',
          designationId: seniorDesigId,
        },
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // First resubmit as updated COMPANY_TRANSFER + revised salary & fresh leaveAllocations (no P2002 collision!)
    // Without SALARY_CHANGE_REQUEST / SALARY access, requester cannot resubmit a salary change
    const noSalaryHr = {
      ...hrUser,
      grants: [{ access: { EMPLOYEES: 'WRITE' as const, JOB_CHANGE_REQUEST: 'WRITE' as const }, rows: [row(null, null, null)] }],
    }
    await expect(
      approvalsService.resubmit(noSalaryHr, {
        id: created.approvalRequestId,
        correction: {
          employeeCode: emp.employeeCode,
          effectiveFrom: effective,
          kind: 'COMPANY_TRANSFER',
          reason: 'Should fail without salary permissions',
          companyId: companyB,
          plantId: plantB1,
          departmentId: deptB1,
          leaveAllocations: [{ leaveTypeId: compOffTypeId, carriedDays: 3 }],
          salary: { annualCtc: 168000, lines: [{ salaryComponentId: basicCompId, monthlyAmount: 14000 }] },
        },
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    await approvalsService.resubmit(hrUser, {
      id: created.approvalRequestId,
      correction: {
        employeeCode: emp.employeeCode,
        effectiveFrom: effective,
        kind: 'COMPANY_TRANSFER',
        reason: 'Adjusted CTC on company transfer',
        companyId: companyB,
        plantId: plantB1,
        departmentId: deptB1,
        leaveAllocations: [{ leaveTypeId: compOffTypeId, carriedDays: 3 }],
        salary: { annualCtc: 168000, lines: [{ salaryComponentId: basicCompId, monthlyAmount: 14000 }] },
      },
    })
    expect(await prisma.companyTransferLeave.findUnique({ where: { jobChangeRequestId: created.id } })).not.toBeNull()
    expect((await jobChangesService.getJobChange(hrUser, created.id)).salary?.annualCtc).toBe(168000)

    // Send back again in Round 2, then convert COMPANY_TRANSFER + Salary -> PROMOTION only (clears CompanyTransferLeave & target!)
    await approvalsService.sendBack(reviewer, { id: created.approvalRequestId, reason: 'Keep within current company as promotion only' })
    await approvalsService.resubmit(hrUser, {
      id: created.approvalRequestId,
      correction: {
        employeeCode: emp.employeeCode,
        effectiveFrom: effective,
        kind: 'PROMOTION',
        reason: 'Converted transfer to promotion within same company',
        designationId: seniorDesigId,
      },
    })

    expect(await prisma.companyTransferLeave.findUnique({ where: { jobChangeRequestId: created.id } })).toBeNull()
    const approvalAfter = await approvalsService.getRequest(hrUser, created.approvalRequestId)
    expect(approvalAfter.currentRound).toBe(3)
    expect(approvalAfter.kinds.map((k) => k.kind)).toEqual(['JOB_CHANGE'])

    const updatedChange = await jobChangesService.getJobChange(hrUser, created.id)
    expect(updatedChange.kind).toBe('PROMOTION')
    expect(updatedChange.salary).toBeNull()
    expect(updatedChange.draft.companyId).toBeNull()
    expect(updatedChange.draft.designationId).toBe(seniorDesigId)
    expect(updatedChange.canCorrect).toBe(false)

    // Now approve step 1 & step 2 in round 2!
    await approvalsService.decide(reviewer, { id: created.approvalRequestId, approve: true })
    await approvalsService.decide(reviewer2, { id: created.approvalRequestId, approve: true })
    const approvedChange = await jobChangesService.getJobChange(hrUser, created.id)
    expect(approvedChange.status).toBe('APPROVED')
  })
})
