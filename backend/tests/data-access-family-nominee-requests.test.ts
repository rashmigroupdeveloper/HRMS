import { decrypt, encrypt, last4 } from '#core/crypto/encryption'
import { prisma } from '#core/db/prisma'
import { approvalsService } from '#modules/approvals'
import { changeHistoryService } from '#modules/change-history'
import { employeesService } from '#modules/employees'
import type { CurrentUser } from '#core/rpc/procedures'
import { isValidAadhaar } from '#shared/utils/identity'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as formService from '../src/modules/employees/form/form.service.js'
import * as profileRequests from '../src/modules/employees/profile-requests/profile-requests.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

const by = { createdById: 0, updatedById: 0 }

const makeValidAadhaar = (seed11: string) => {
  const base = (`3${seed11}`.replace(/\D/g, '') + '00000000000').slice(0, 11)
  for (let d = 0; d <= 9; d++) {
    if (isValidAadhaar(`${base}${d}`)) return `${base}${d}`
  }
  throw new Error(`No Verhoeff digit for ${base}`)
}

const spouseDob = new Date('1994-06-15T00:00:00.000Z')
const childDob = new Date('2018-04-10T00:00:00.000Z')

describe('family & nominee change requests', () => {
  let companyA: number
  let companyB: number
  let plantA1: number
  let plantA2: number
  let plantB1: number
  let hrRoleId: number
  let emp: Awaited<ReturnType<typeof createEmployee>>
  let hrActor: Awaited<ReturnType<typeof createEmployee>>
  let plant2Hr: Awaited<ReturnType<typeof createEmployee>>
  let selfUser: CurrentUser
  let hrUser: CurrentUser
  let wrongPlantHr: CurrentUser
  let noPersonalHr: CurrentUser
  let keptSpouseAadhaar: string
  let newChildAadhaar: string

  beforeAll(async () => {
    companyA = (await createCompany()).id
    companyB = (await createCompany()).id
    plantA1 = (await createPlant(companyA)).id
    plantA2 = (await createPlant(companyA)).id
    plantB1 = (await createPlant(companyB)).id

    emp = await createEmployee({ companyId: companyA, plantId: plantA1 })
    hrActor = await createEmployee({ companyId: companyA, plantId: plantA1 })
    plant2Hr = await createEmployee({ companyId: companyB, plantId: plantB1 })

    hrRoleId = (await createRole({ EMPLOYEES: 'READ', EMPLOYEE_PERSONAL_DETAILS: 'WRITE' })).id
    await giveLogin(emp.id, [])
    await giveLogin(hrActor.id, [{ roleId: hrRoleId, companyId: companyA }])
    await giveLogin(plant2Hr.id, [{ roleId: hrRoleId, companyId: companyB }])

    selfUser = userWith(emp, [])
    hrUser = {
      ...userWith(hrActor, [{ access: { EMPLOYEES: 'READ', EMPLOYEE_PERSONAL_DETAILS: 'WRITE' }, rows: [row(companyA, plantA1, null, 'WRITE')] }]),
      activeRoleId: hrRoleId,
    }
    wrongPlantHr = {
      ...userWith(plant2Hr, [{ access: { EMPLOYEES: 'READ', EMPLOYEE_PERSONAL_DETAILS: 'WRITE' }, rows: [row(companyA, plantA2, null, 'WRITE')] }]),
      activeRoleId: hrRoleId,
    }
    noPersonalHr = {
      ...userWith(plant2Hr, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyA, plantA1, null, 'READ')] }]),
      activeRoleId: hrRoleId,
    }

    keptSpouseAadhaar = makeValidAadhaar('8123456789')
    newChildAadhaar = makeValidAadhaar('9123456789')

    await prisma.employee.update({
      where: { id: emp.id },
      data: { joiningType: 'REGULAR', gender: 'MALE', maritalStatus: 'MARRIED', spouseName: 'Meera Rao', marriageDate: new Date('2017-02-01T00:00:00.000Z'), ...by },
    })
    await prisma.employeeFamilyMember.create({
      data: {
        employeeId: emp.id,
        name: 'Meera Rao',
        relationship: 'SPOUSE',
        gender: 'FEMALE',
        dateOfBirth: spouseDob,
        aadhaarEncrypted: encrypt(keptSpouseAadhaar),
        aadhaarLast4: last4(keptSpouseAadhaar),
        livesWithEmployee: true,
        ...by,
      },
    })
    await prisma.employeeStatutory.create({
      data: {
        employeeId: emp.id,
        pfApplicable: true,
        esicApplicable: true,
        gratuityParentsNotDependent: true,
        gratuityNoFamily: false,
        ...by,
      },
    })
    await prisma.employeeNominee.create({
      data: {
        employeeId: emp.id,
        scheme: 'GRATUITY',
        name: 'Meera Rao',
        relationship: 'Spouse',
        dateOfBirth: spouseDob,
        address: '12 MG Road, Pune',
        sharePercent: 100,
        ...by,
      },
    })
  })

  afterAll(() => prisma.$disconnect())

  it('enforces self-service submit, keeps canonical immutable while pending, masks Aadhaar and blocks duplicate open sections', async () => {
    await expect(
      profileRequests.submit(hrUser, {
        section: 'FAMILY',
        reason: 'Trying to submit on active HR role',
        familyMembers: [{ name: 'Meera Rao', relationship: 'SPOUSE', aadhaarLast4: last4(keptSpouseAadhaar) }],
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // Same snapshot -> BAD_REQUEST (nothing changed)
    await expect(
      profileRequests.submit(selfUser, {
        section: 'FAMILY',
        reason: 'Nothing actually modified here',
        familyMembers: [
          {
            name: 'Meera Rao',
            relationship: 'SPOUSE',
            gender: 'FEMALE',
            dateOfBirth: spouseDob,
            aadhaarLast4: last4(keptSpouseAadhaar),
            livesWithEmployee: true,
          },
        ],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    // Submit valid FAMILY addition with kept Aadhaar + new child Aadhaar
    const created = await profileRequests.submit(selfUser, {
      section: 'FAMILY',
      reason: 'Adding newborn son Aarav with Aadhaar',
      familyMembers: [
        {
          name: 'Meera Rao',
          relationship: 'SPOUSE',
          gender: 'FEMALE',
          dateOfBirth: spouseDob,
          aadhaarLast4: last4(keptSpouseAadhaar),
          livesWithEmployee: true,
        },
        {
          name: 'Aarav Rao',
          relationship: 'SON',
          gender: 'MALE',
          dateOfBirth: childDob,
          aadhaar: newChildAadhaar,
          livesWithEmployee: true,
        },
      ],
    })

    expect(created.section).toBe('FAMILY')
    expect(created.approvalStatus).toBe('PENDING')
    expect(created.familyDiff?.items.find((i) => i.name === 'Aarav Rao')?.kind).toBe('ADDED')

    // Never expose plaintext Aadhaar in DTOs or ApprovalRequest summary
    const dtoStr = JSON.stringify(created)
    expect(dtoStr).not.toContain(keptSpouseAadhaar)
    expect(dtoStr).not.toContain(newChildAadhaar)
    const approvalRow = await prisma.approvalRequest.findUniqueOrThrow({ where: { id: created.approvalRequestId } })
    expect(approvalRow.summary).not.toContain(keptSpouseAadhaar)
    expect(approvalRow.summary).not.toContain(newChildAadhaar)

    // Canonical table still has only 1 member until approved
    const canonicalCount = await prisma.employeeFamilyMember.count({ where: { employeeId: emp.id } })
    expect(canonicalCount).toBe(1)

    // Second simultaneous FAMILY request is blocked by service / partial unique index
    await expect(
      profileRequests.submit(selfUser, {
        section: 'FAMILY',
        reason: 'Duplicate open family request',
        familyMembers: [{ name: 'Meera Rao', relationship: 'SPOUSE', aadhaarLast4: last4(keptSpouseAadhaar), livesWithEmployee: true }],
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' })

    // Concurrent NOMINEES request succeeds because sections are independent
    const nomReq = await profileRequests.submit(selfUser, {
      section: 'NOMINEES',
      reason: 'Adding joining-form general nominee',
      nominees: [
        { scheme: 'GENERAL', name: 'Meera Rao', relationship: 'Spouse', dateOfBirth: spouseDob, address: '12 MG Road, Pune' },
        { scheme: 'GRATUITY', name: 'Meera Rao', relationship: 'Spouse', dateOfBirth: spouseDob, address: '12 MG Road, Pune', sharePercent: 100 },
      ],
    })
    expect(nomReq.section).toBe('NOMINEES')
    expect(nomReq.approvalStatus).toBe('PENDING')

    // Withdraw FAMILY and confirm history + fresh resubmit
    const withdrawn = await profileRequests.withdraw(selfUser, created.id)
    expect(withdrawn.approvalStatus).toBe('CANCELLED')
    expect(withdrawn.closedAt).toBeTruthy()
    const withdrewNom = await profileRequests.withdraw(selfUser, nomReq.id)
    expect(withdrewNom.approvalStatus).toBe('CANCELLED')

    const mineAfter = await profileRequests.mine(selfUser)
    expect(mineAfter.items.length).toBeGreaterThanOrEqual(2)
  })

  it('enforces scope on list/get, prevents self-approval, applies changes on approval and preserves kept ciphertext', async () => {
    const submitted = await profileRequests.submit(selfUser, {
      section: 'FAMILY',
      reason: 'Resubmitting to add Aarav officially',
      familyMembers: [
        {
          name: 'Meera Rao',
          relationship: 'SPOUSE',
          gender: 'FEMALE',
          dateOfBirth: spouseDob,
          aadhaarLast4: last4(keptSpouseAadhaar),
          livesWithEmployee: true,
        },
        {
          name: 'Aarav Rao',
          relationship: 'SON',
          gender: 'MALE',
          dateOfBirth: childDob,
          aadhaar: newChildAadhaar,
          livesWithEmployee: true,
        },
      ],
    })

    // Wrong plant / missing EMPLOYEES+PERSONAL scope cannot list or inspect
    expect((await profileRequests.list(wrongPlantHr, { status: 'PENDING', page: 1, pageSize: 25 })).total).toBe(0)
    await expect(profileRequests.getBy(wrongPlantHr, { id: submitted.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(profileRequests.getBy(noPersonalHr, { id: submitted.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    // Scoped HR sees diff cleanly with masked last-4 Aadhaar
    const hrSeen = await profileRequests.getBy(hrUser, { approvalRequestId: submitted.approvalRequestId })
    expect(hrSeen.diffLocked).toBe(false)
    expect(hrSeen.familyDiff?.items.find((i) => i.name === 'Aarav Rao')?.proposed?.aadhaarLast4).toBe(last4(newChildAadhaar))
    expect(JSON.stringify(hrSeen)).not.toContain(newChildAadhaar)

    // No self-approval even if owner submits a request
    await expect(approvalsService.decide(selfUser, { id: submitted.approvalRequestId, approve: true })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    })

    // HR approves -> canonical family rows updated atomically + encrypted ciphertext matches
    await approvalsService.decide(hrUser, { id: submitted.approvalRequestId, approve: true })
    const savedMembers = await prisma.employeeFamilyMember.findMany({ where: { employeeId: emp.id }, orderBy: { id: 'asc' } })
    expect(savedMembers).toHaveLength(2)
    const meera = savedMembers.find((m) => m.name === 'Meera Rao')!
    const aarav = savedMembers.find((m) => m.name === 'Aarav Rao')!
    expect(decrypt(meera.aadhaarEncrypted!)).toBe(keptSpouseAadhaar)
    expect(decrypt(aarav.aadhaarEncrypted!)).toBe(newChildAadhaar)

    const updatedReq = await profileRequests.getBy(selfUser, { id: submitted.id })
    expect(updatedReq.approvalStatus).toBe('APPROVED')
    expect(updatedReq.appliedAt).toBeTruthy()
  })

  it('rejects stale approval cleanly if HR edits canonical records meanwhile (CONFLICT)', async () => {
    const req = await profileRequests.submit(selfUser, {
      section: 'FAMILY',
      reason: 'Updating Meera pre-existing note while HR also edits',
      familyMembers: [
        {
          name: 'Meera Rao',
          relationship: 'SPOUSE',
          gender: 'FEMALE',
          dateOfBirth: spouseDob,
          aadhaarLast4: last4(keptSpouseAadhaar),
          livesWithEmployee: true,
          preExistingDisease: 'None',
        },
        {
          name: 'Aarav Rao',
          relationship: 'SON',
          gender: 'MALE',
          dateOfBirth: childDob,
          aadhaarLast4: last4(newChildAadhaar),
          livesWithEmployee: true,
        },
      ],
    })

    // HR edits canonical family via HR form in the middle!
    const superAdmin = userWith(hrActor, [], { isSuperAdmin: true })
    await formService.saveForm(superAdmin, {
      employeeCode: emp.employeeCode,
      familyMembers: [
        {
          name: 'Meera Rao',
          relationship: 'SPOUSE',
          gender: 'FEMALE',
          dateOfBirth: spouseDob,
          aadhaarLast4: last4(keptSpouseAadhaar),
          livesWithEmployee: false,
          residenceTown: 'Mumbai',
          residenceState: 'Maharashtra',
        },
        {
          name: 'Aarav Rao',
          relationship: 'SON',
          gender: 'MALE',
          dateOfBirth: childDob,
          aadhaarLast4: last4(newChildAadhaar),
          livesWithEmployee: true,
        },
      ],
    })

    // Approval MUST abort cleanly with CONFLICT and leave HR's edit untouched
    await expect(approvalsService.decide(hrUser, { id: req.approvalRequestId, approve: true })).rejects.toMatchObject({
      code: 'CONFLICT',
    })
    const liveMeera = await prisma.employeeFamilyMember.findFirstOrThrow({ where: { employeeId: emp.id, name: 'Meera Rao' } })
    expect(liveMeera.livesWithEmployee).toBe(false)
    expect(liveMeera.residenceTown).toBe('Mumbai')

    // Employee withdraws stale request cleanly
    await profileRequests.withdraw(selfUser, req.id)
  })

  it('validates nominee shares, minor guardian, Gratuity family rules and saves Form F declarations atomically on approval', async () => {
    // Share != 100 rejected
    await expect(
      profileRequests.submit(selfUser, {
        section: 'NOMINEES',
        reason: 'Invalid share percentage split test',
        nominees: [
          { scheme: 'GRATUITY', name: 'Meera Rao', relationship: 'Spouse', dateOfBirth: spouseDob, address: '12 MG Road, Pune', sharePercent: 60 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    // Minor without guardian rejected
    await expect(
      profileRequests.submit(selfUser, {
        section: 'NOMINEES',
        reason: 'Adding minor nominee without guardian',
        nominees: [
          { scheme: 'GRATUITY', name: 'Aarav Rao', relationship: 'Son', dateOfBirth: childDob, address: '12 MG Road, Pune', sharePercent: 100 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    // Non-family outsider for GRATUITY rejected when dependent family exists
    await expect(
      profileRequests.submit(selfUser, {
        section: 'NOMINEES',
        reason: 'Nominating non-family friend for gratuity',
        nominees: [
          { scheme: 'GRATUITY', name: 'Vikram Sen', relationship: 'Friend', dateOfBirth: spouseDob, address: '5 Park St', sharePercent: 100 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    // Valid split: 50% Spouse + 50% Minor Son with Guardian + ESIC nominee + updated Gratuity Form F
    const validNomReq = await profileRequests.submit(selfUser, {
      section: 'NOMINEES',
      reason: 'Splitting Gratuity 50/50 between spouse and minor son plus ESIC nominee',
      nominees: [
        { scheme: 'GENERAL', name: 'Meera Rao', relationship: 'Spouse', dateOfBirth: spouseDob, address: '12 MG Road, Pune' },
        { scheme: 'GRATUITY', name: 'Meera Rao', relationship: 'Spouse', dateOfBirth: spouseDob, address: '12 MG Road, Pune', sharePercent: 50 },
        {
          scheme: 'GRATUITY',
          name: 'Aarav Rao',
          relationship: 'Son',
          dateOfBirth: childDob,
          address: '12 MG Road, Pune',
          sharePercent: 50,
          guardianName: 'Meera Rao',
          guardianAddress: '12 MG Road, Pune',
        },
        { scheme: 'ESIC', name: 'Meera Rao', relationship: 'Spouse', address: '12 MG Road, Pune' },
      ],
      gratuity: { gratuityParentsNotDependent: false },
    })

    expect(validNomReq.nomineeDiff?.nomineeItems.some((i) => i.name === 'Aarav Rao' && i.kind === 'ADDED')).toBe(true)
    expect(validNomReq.nomineeDiff?.gratuityChanges.some((c) => c.field === 'gratuityParentsNotDependent')).toBe(true)

    await approvalsService.decide(hrUser, { id: validNomReq.approvalRequestId, approve: true })
    const savedNominees = await prisma.employeeNominee.findMany({ where: { employeeId: emp.id } })
    expect(savedNominees).toHaveLength(4)
    const statutory = await prisma.employeeStatutory.findUniqueOrThrow({ where: { employeeId: emp.id } })
    expect(statutory.gratuityParentsNotDependent).toBe(false)
    expect(statutory.gratuityNoFamily).toBe(false)

    // Change history redacts encrypted snapshot/hash fields and gates EmployeeProfileChangeRequest behind EMPLOYEE_PERSONAL_DETAILS
    const historyWithoutPersonal = await changeHistoryService.listChangeHistory(
      userWith(hrActor, [{ access: { EMPLOYEES: 'READ', CHANGE_HISTORY: 'READ' }, rows: [row(companyA, null, null, 'READ')] }]),
      { employeeCode: emp.employeeCode, page: 1, pageSize: 50 },
    )
    const reqLogsNoAccess = historyWithoutPersonal.items.filter((i) => i.model === 'EmployeeProfileChangeRequest')
    expect(reqLogsNoAccess.length).toBeGreaterThan(0)
    for (const log of reqLogsNoAccess) {
      for (const ch of log.changes) {
        if (ch.before !== null) expect(ch.before).toBe('(hidden)')
        if (ch.after !== null) expect(ch.after).toBe('(hidden)')
      }
    }

    const historyWithPersonal = await changeHistoryService.listChangeHistory(
      userWith(hrActor, [
        { access: { EMPLOYEES: 'READ', CHANGE_HISTORY: 'READ', EMPLOYEE_PERSONAL_DETAILS: 'READ' }, rows: [row(companyA, null, null, 'READ')] },
      ]),
      { employeeCode: emp.employeeCode, page: 1, pageSize: 50 },
    )
    const reqCreateLog = historyWithPersonal.items.find((i) => i.model === 'EmployeeProfileChangeRequest' && i.action === 'CREATE')
    expect(reqCreateLog).toBeTruthy()
    expect(reqCreateLog!.changes.find((c) => c.field === 'beforeSnapshotEncrypted')?.after).toBe('(secret)')
    expect(reqCreateLog!.changes.find((c) => c.field === 'proposedSnapshotEncrypted')?.after).toBe('(secret)')
    expect(reqCreateLog!.changes.find((c) => c.field === 'beforeHash')?.after).toBe('(secret)')
    expect(JSON.stringify(historyWithPersonal)).not.toContain(keptSpouseAadhaar)
    expect(JSON.stringify(historyWithPersonal)).not.toContain(newChildAadhaar)

    const fullDetail = await employeesService.getByCodeFor(hrUser, emp.employeeCode)
    expect(fullDetail.familyMembers).toHaveLength(2)
    expect(fullDetail.nominees).toHaveLength(4)
  })
})
