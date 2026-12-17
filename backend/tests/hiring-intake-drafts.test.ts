import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { candidatesService } from '#modules/candidates'
import { designationsService } from '#modules/organization'
import { saveDraft } from '../src/modules/candidates/intake-drafts/intake-drafts.schema.js'
import * as drafts from '../src/modules/candidates/intake-drafts/intake-drafts.service.js'
import { completeJoining, getChecklist } from '../src/modules/candidates/joining/joining.service.js'
import { createApprovedCandidate, prepareAcceptedOverseasCandidate } from './helpers/candidates.js'
import { createCompany, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

describe('hiring form drafts', () => {
  let hr: ReturnType<typeof userWith>
  let companyId: number
  let joiningCandidateId: number
  let otherCandidateId: number
  const candidateKey = { kind: 'CANDIDATE' } as const
  const vacancyKey = { kind: 'VACANCY' } as const

  beforeAll(async () => {
    const company = await createCompany()
    companyId = company.id
    const plant = await createPlant(company.id)
    const designation = await designationsService.createDesignation({ name: 'Test draft ' + company.code }, 0)
    hr = { ...userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true }), accountId: -100000 - company.id }
    const input = {
      companyId, plantId: plant.id, designationId: designation.id,
      firstName: 'Test candidate', mobile: '9000001274', joiningType: 'OVERSEAS' as const,
      employmentType: 'PERMANENT' as const, workforceCategory: 'WHITE_COLLAR' as const,
      annualCtc: 720000, proposedJoiningDate: new Date('2026-01-17'),
    }
    joiningCandidateId = (await createApprovedCandidate(input, hr)).id
    await prepareAcceptedOverseasCandidate(joiningCandidateId, company.code)
    otherCandidateId = (await createApprovedCandidate({ ...input, mobile: '9000001275' }, hr)).id
  })
  afterAll(() => prisma.$disconnect())

  it('round-trips partial web and mobile intake, isolates kinds and rejects a stale save or discard', async () => {
    const mobile = saveDraft.parse({
      ...candidateKey, expected: null, details: { section: 'candidate', values: { firstName: 'Draft candidate' }, pay: { FIRST: { '1': '350.00' } } },
    })
    const first = await drafts.save(hr, mobile, mobile.details, mobile.expected)
    expect(await drafts.get(hr, candidateKey)).toMatchObject({ ...first, details: mobile.details })
    await expect(drafts.save(hr, candidateKey, { section: 'candidate', values: {} }, null)).rejects.toMatchObject({ code: 'CONFLICT' })
    const vacancy = { section: 'placement', values: { title: 'Draft vacancy', companyId: String(companyId) } }
    const second = await drafts.save(hr, vacancyKey, vacancy, null)
    await expect(drafts.discard(hr, vacancyKey, first.revision)).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await drafts.get(hr, vacancyKey)).toMatchObject({ ...second, details: vacancy })
    const replacement = { ...mobile.details, values: { firstName: 'Revised draft' } }
    const third = await drafts.save(hr, candidateKey, replacement, first.revision)
    await expect(drafts.save(hr, candidateKey, mobile.details, first.revision)).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await drafts.get(hr, candidateKey)).toMatchObject({ ...third, details: replacement })
    expect(await drafts.get({ ...hr, accountId: hr.accountId - 10000 }, candidateKey)).toBeNull()
    await drafts.discard(hr, candidateKey, third.revision)
    expect(await drafts.get(hr, candidateKey)).toBeNull()
  })

  it('keeps joining drafts private and applies current candidate scope and status', async () => {
    const key = { kind: 'JOINING', candidateId: joiningCandidateId } as const
    const details = { section: 'joining', values: { workEmail: 'new-hire@example.test', 'task:2': '-' } }
    const saved = await drafts.save(hr, key, details, null)
    expect(await drafts.get(hr, key)).toMatchObject({ ...saved, details })
    expect(await drafts.get({ ...hr, accountId: hr.accountId - 10001 }, key)).toBeNull()
    const outside = { ...userWith({ id: 0, employeeCode: 'OUT' }, [{ access: { ONBOARDING: 'WRITE' }, rows: [row(-1, null, null)] }]), accountId: hr.accountId }
    await expect(drafts.get(outside, key)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(drafts.save(outside, key, details, saved.revision)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(drafts.discard(outside, key, saved.revision)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(drafts.get(hr, { kind: 'JOINING', candidateId: otherCandidateId })).rejects.toMatchObject({ code: 'CONFLICT' })
    await drafts.discard(hr, key, saved.revision)
  })

  it('keeps a joining draft on failure and clears the resumed revision in the employee creation transaction', async () => {
    const key = { kind: 'JOINING', candidateId: joiningCandidateId } as const
    const details = { section: 'joining', values: { workEmail: 'join-' + companyId + '@example.test' } }
    const saved = await drafts.save(hr, key, details, null)
    const checklist = await getChecklist(joiningCandidateId)
    expect(checklist.items.filter(item => item.required && !item.ok)).toEqual([])
    const activeTasks = await prisma.joiningTaskType.findMany({
      where: { isActive: true, OR: [{ joiningTypes: { isEmpty: true } }, { joiningTypes: { has: 'OVERSEAS' } }] }, select: { id: true },
    })
    const input = {
      candidateId: joiningCandidateId, dateOfJoining: new Date(checklist.localToday),
      salesClassification: 'NON_SALES' as const, workEmail: details.values.workEmail,
      appointmentTemplateId: null, noJoiningTasks: activeTasks.length === 0, skipTaskTypeIds: activeTasks.map(({ id }) => id),
    }
    await expect(completeJoining(input, hr)).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(completeJoining({ ...input, draftRevision: saved.revision, dateOfJoining: new Date('2099-01-01') }, hr)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(await drafts.get(hr, key)).toMatchObject({ revision: saved.revision })
    expect((await candidatesService.getCandidate(joiningCandidateId)).status).toBe('ACCEPTED')
    const joined = await completeJoining({ ...input, draftRevision: saved.revision }, hr)
    expect(joined.candidate.status).toBe('JOINED')
    expect(await prisma.hiringIntakeDraft.findUnique({
      where: { accountId_kind: { accountId: hr.accountId, kind: 'JOINING:' + joiningCandidateId } }, select: { id: true },
    })).toBeNull()
  })
})
