import { once } from 'node:events'
import { createApp } from '../src/app.js'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { env } from '#core/config/env'
import { createdBy, prisma } from '#core/db/prisma'
import { candidatesService } from '#modules/candidates'
import { atsDraftInput } from '../src/modules/candidates/candidates.schema.js'
import * as positions from '../src/modules/candidates/approved-positions/approved-positions.service.js'
import { designationsService, plantsService } from '#modules/organization'
import { createRole, giveLogin } from './helpers/approvals.js'
import { testCandidateMasters } from './helpers/candidates.js'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

const secret = 'A'.repeat(43)
const previous = {
  secret: env.ATS_DRAFT_BRIDGE_SECRET,
  accountId: env.ATS_DRAFT_BRIDGE_ACCOUNT_ID,
  roleId: env.ATS_DRAFT_BRIDGE_ROLE_ID,
}

describe('ATS candidate draft bridge', () => {
  let company: Awaited<ReturnType<typeof createCompany>>
  let other: Awaited<ReturnType<typeof createCompany>>
  let plant: Awaited<ReturnType<typeof createPlant>>
  let otherPlant: Awaited<ReturnType<typeof createPlant>>
  let department: Awaited<ReturnType<typeof createDepartment>>
  let otherDepartment: Awaited<ReturnType<typeof createDepartment>>
  let manager: Awaited<ReturnType<typeof createEmployee>>
  let hod: Awaited<ReturnType<typeof createEmployee>>
  let otherManager: Awaited<ReturnType<typeof createEmployee>>
  let otherHod: Awaited<ReturnType<typeof createEmployee>>
  let hr: ReturnType<typeof userWith>
  let otherHr: ReturnType<typeof userWith>
  let designationId: number
  let otherDesignationId: number
  let masters: Awaited<ReturnType<typeof testCandidateMasters>>
  let accountId: number
  let roleId: number

  beforeAll(async () => {
    company = await createCompany(); plant = await createPlant(company.id); department = await createDepartment()
    other = await createCompany(); otherPlant = await createPlant(other.id); otherDepartment = await createDepartment()
    await plantsService.addPlantDepartments(plant.id, [department.id], 0)
    await plantsService.addPlantDepartments(otherPlant.id, [otherDepartment.id], 0)
    const place = { companyId: company.id, plantId: plant.id, departmentId: department.id }
    const otherPlace = { companyId: other.id, plantId: otherPlant.id, departmentId: otherDepartment.id }
    manager = await createEmployee(place); hod = await createEmployee(place)
    otherManager = await createEmployee(otherPlace); otherHod = await createEmployee(otherPlace)
    const bridge = await createEmployee(place)
    const role = await createRole({ ONBOARDING: 'WRITE' })
    const login = await giveLogin(bridge.id, [{ roleId: role.id, companyId: company.id }])
    accountId = login.id; roleId = role.id
    const recruiter = await createEmployee(place)
    const otherRecruiter = await createEmployee(otherPlace)
    hr = userWith(recruiter, [{ access: { ONBOARDING: 'WRITE' }, rows: [row(company.id, null, null)] }])
    otherHr = userWith(otherRecruiter, [{ access: { ONBOARDING: 'WRITE' }, rows: [row(other.id, null, null)] }])
    const loginRole = await createRole()
    await giveLogin(manager.id, [{ roleId: loginRole.id, companyId: company.id }])
    await giveLogin(hod.id, [{ roleId: loginRole.id, companyId: company.id }])
    await giveLogin(otherManager.id, [{ roleId: loginRole.id, companyId: other.id }])
    await giveLogin(otherHod.id, [{ roleId: loginRole.id, companyId: other.id }])
    const post = await prisma.plantDepartment.findUniqueOrThrow({ where: { plantId_departmentId: { plantId: plant.id, departmentId: department.id } }, select: { id: true } })
    const otherPost = await prisma.plantDepartment.findUniqueOrThrow({ where: { plantId_departmentId: { plantId: otherPlant.id, departmentId: otherDepartment.id } }, select: { id: true } })
    await prisma.hodAppointment.create({ data: { postId: post.id, employeeId: hod.id, startsAt: new Date('2026-01-01'), ...createdBy(0) } })
    await prisma.hodAppointment.create({ data: { postId: otherPost.id, employeeId: otherHod.id, startsAt: new Date('2026-01-01'), ...createdBy(0) } })
    designationId = (await designationsService.createDesignation({ name: `ATS ${company.code}` }, 0)).id
    otherDesignationId = (await designationsService.createDesignation({ name: `ATS ${other.code}` }, 0)).id
    masters = await testCandidateMasters()
    env.ATS_DRAFT_BRIDGE_SECRET = secret
    env.ATS_DRAFT_BRIDGE_ACCOUNT_ID = accountId
    env.ATS_DRAFT_BRIDGE_ROLE_ID = roleId
  })

  afterAll(async () => {
    if (roleId) await prisma.role.update({ where: { id: roleId }, data: { isSuperAdmin: false } })
    env.ATS_DRAFT_BRIDGE_SECRET = previous.secret
    env.ATS_DRAFT_BRIDGE_ACCOUNT_ID = previous.accountId
    env.ATS_DRAFT_BRIDGE_ROLE_ID = previous.roleId
  })

  async function vacancy(owner: typeof hr, input: { companyId: number; plantId: number; departmentId: number; managerId: number; hodId: number; reference: string }) {
    return positions.createPosition(owner, {
      title: 'ATS bridge vacancy', approvalReference: input.reference, approvedOn: new Date('2026-01-01'),
      companyId: input.companyId, plantId: input.plantId, departmentId: input.departmentId,
      managerId: input.managerId, hodId: input.hodId, annualCtcMin: 600000, annualCtcMax: 900000, currency: 'INR', openings: 2,
    })
  }

  function packet(selectionId: string, approvedPositionId: number, approvalReference: string, extra: Record<string, unknown> = {}) {
    return atsDraftInput.parse({
      selectionId, approvalReference,
      terms: {
        ...masters, approvedPositionId, hiringReason: 'NEW_POSITION', firstName: 'Selected', lastName: 'Applicant',
        mobile: '9000000701', personalEmail: 'selected.applicant@demo.example', companyId: company.id, plantId: plant.id,
        departmentId: department.id, designationId, joiningType: 'OVERSEAS', employmentType: 'PERMANENT',
        workforceCategory: 'WHITE_COLLAR', annualCtc: 720000, ctcCurrency: 'INR', proposedJoiningDate: '2099-01-15',
        ...extra,
      },
    })
  }

  it('reads current scoped masters and registers the existing vacancy reference exactly once', async ({ onTestFinished }) => {
    const server = createApp().listen(0, '127.0.0.1')
    onTestFinished(() => { server.close() })
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing test server')
    const rpc = async (name: string, json: unknown, status = 200, token = secret) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/rpc/candidates/ats/${name}`, {
        method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({ json }),
      })
      expect(response.status).toBe(status)
      return (await response.json()).json
    }
    const requesterEmail = `manager-${company.id}@example.com`
    const hodEmail = `hod-${company.id}@example.com`
    await prisma.employee.update({ where: { id: manager.id }, data: { workEmail: requesterEmail } })
    await prisma.employee.update({ where: { id: hod.id }, data: { workEmail: hodEmail } })
    await rpc('masters', {}, 401, 'B'.repeat(43))
    const data = await rpc('masters', { requesterEmail })
    expect(data.placements).toMatchObject([{ company: { id: company.id }, manager: { id: manager.id }, hodEmail }])
    expect(data.catalog.designation).toContainEqual(expect.objectContaining({ id: designationId }))
    await prisma.employee.update({ where: { id: otherManager.id }, data: { workEmail: 'other-' + requesterEmail } })
    expect((await rpc('masters', { requesterEmail: 'other-' + requesterEmail })).placements).toEqual([])
    await prisma.employee.update({ where: { id: manager.id }, data: { workEmail: null } })
    expect((await rpc('masters', { requesterEmail })).placements).toEqual([])
    const approvalReference = 'ATS-' + randomUUID()
    const packet = {
      ...masters, approvalReference, title: 'Automatic registration', approvedOn: '2026-01-01', openings: 2,
      managerId: manager.id, hodId: hod.id, companyId: company.id, plantId: plant.id, departmentId: department.id,
      annualCtcMin: 500000, annualCtcMax: 2400000, currency: 'INR', gradeId: null, oumisPostId: null, costCenterId: null,
    }
    await rpc('vacancy', packet, 401, 'B'.repeat(43))
    await rpc('vacancy', { ...packet, companyId: other.id, plantId: otherPlant.id, departmentId: otherDepartment.id }, 403)
    const [one, two] = await Promise.all([rpc('vacancy', packet), rpc('vacancy', packet)])
    expect(one).toEqual(two)
    expect(one.approvalReference).toBe(approvalReference)
    const lookup = { approvedPositionId: one.approvedPositionId, approvalReference }
    expect(await rpc('progress', lookup)).toMatchObject({ ...lookup, capacity: { openings: 2, reserved: 0, joined: 0, closed: false } })
    await rpc('progress', { ...lookup, approvalReference: 'ATS-' + randomUUID() }, 404)
    await rpc('vacancy', { ...packet, openings: 3 }, 409)
    await rpc('vacancy', { ...packet, managerId: hod.id }, 409)
    const saved = await positions.getPosition(hr, one.approvedPositionId)
    await positions.updatePosition(hr, { ...packet, approvedOn: saved.approvedOn, approvalReference: 'Corrected-' + approvalReference,
      id: saved.id, expectedUpdatedAt: saved.updatedAt })
    await rpc('vacancy', packet, 409)
    expect(await prisma.approvedPosition.count({ where: { approvalReference } })).toBe(0)
  })

  it('creates one ordinary draft and returns the same candidate on an identical retry', async () => {
    const position = await vacancy(hr, { companyId: company.id, plantId: plant.id, departmentId: department.id, managerId: manager.id, hodId: hod.id, reference: `ATS-${company.code}` })
    const selectionId = randomUUID()
    const background = { dateOfBirth: '1995-03-13', totalExperienceYears: 4.5, lastCompany: 'Prior Ltd', existingAnnualCtc: 550000, finalInterviewer: 'Reviewer', recruiterName: 'Recruiter' }
    const incoming = packet(selectionId, position.id, position.approvalReference, background)
    const first = await candidatesService.acceptAtsDraft(incoming)
    const retry = await candidatesService.acceptAtsDraft(incoming)
    expect(await candidatesService.getCandidateDetails(first.candidateId, hr)).toMatchObject({ ...background, dateOfBirth: new Date(background.dateOfBirth) })
    expect(retry).toEqual(first)
    const draft = await candidatesService.getCandidateDetails(first.candidateId, hr)
    expect(draft).toMatchObject({ status: 'DRAFT', approvedPositionId: position.id, firstName: 'Selected' })
    expect(await prisma.recruitmentApproval.count({ where: { candidateId: first.candidateId } })).toBe(0)
    expect(await prisma.candidate.count({ where: { atsSelectionId: selectionId } })).toBe(1)
  })

  it('refuses a reused selection whose terms or vacancy reference changed', async () => {
    const position = await vacancy(hr, { companyId: company.id, plantId: plant.id, departmentId: department.id, managerId: manager.id, hodId: hod.id, reference: `ATS-CHG-${company.code}` })
    const selectionId = randomUUID()
    await candidatesService.acceptAtsDraft(packet(selectionId, position.id, position.approvalReference))
    await expect(candidatesService.acceptAtsDraft(packet(selectionId, position.id, position.approvalReference, { annualCtc: 730000 }))).rejects.toThrow('different candidate terms')
    await expect(candidatesService.acceptAtsDraft(packet(randomUUID(), position.id, 'OTHER-REF'))).rejects.toThrow('vacancy reference')
  })

  it('projects hiring progress without salary or contact fields, and hides a receipt outside the bridge placement', async () => {
    const position = await vacancy(hr, { companyId: company.id, plantId: plant.id, departmentId: department.id, managerId: manager.id, hodId: hod.id, reference: `ATS-PRG-${company.code}` })
    const selectionId = randomUUID()
    const receipt = await candidatesService.acceptAtsDraft(packet(selectionId, position.id, position.approvalReference, { mobile: '9000000702' }))
    const progress = await candidatesService.getAtsProgress(selectionId)
    expect(progress).toMatchObject({
      selectionId, candidateId: receipt.candidateId, approvedPositionId: position.id, status: 'DRAFT', employeeId: null,
      capacity: { openings: 2, reserved: 0, joined: 0, closed: false },
    })
    expect(progress).not.toHaveProperty('annualCtc')
    expect(progress).not.toHaveProperty('mobile')
    expect(progress).not.toHaveProperty('personalEmail')

    const outside = await vacancy(otherHr, { companyId: other.id, plantId: otherPlant.id, departmentId: otherDepartment.id, managerId: otherManager.id, hodId: otherHod.id, reference: `ATS-OUT-${other.code}` })
    await expect(candidatesService.acceptAtsDraft(atsDraftInput.parse({
      selectionId: randomUUID(), approvalReference: outside.approvalReference,
      terms: {
        ...masters, approvedPositionId: outside.id, hiringReason: 'NEW_POSITION', firstName: 'Outside', mobile: '9000000703',
        companyId: other.id, plantId: otherPlant.id, departmentId: otherDepartment.id, designationId: otherDesignationId,
        joiningType: 'OVERSEAS', employmentType: 'PERMANENT', workforceCategory: 'WHITE_COLLAR', annualCtc: 720000,
        ctcCurrency: 'INR', proposedJoiningDate: '2099-01-15',
      },
    }))).rejects.toThrow()
    await prisma.candidate.update({ where: { id: receipt.candidateId }, data: { companyId: other.id, plantId: otherPlant.id, departmentId: otherDepartment.id } })
    await expect(candidatesService.getAtsProgress(selectionId)).rejects.toThrow('not found')
  })

  it('refuses a Super Admin role on the pinned bridge account', async () => {
    await prisma.role.update({ where: { id: roleId }, data: { isSuperAdmin: true } })
    await expect(candidatesService.getAtsProgress(randomUUID())).rejects.toThrow('unavailable')
    await prisma.role.update({ where: { id: roleId }, data: { isSuperAdmin: false } })
  })
})
