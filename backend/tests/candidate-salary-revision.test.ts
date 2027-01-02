import { createHash } from 'node:crypto'
import { PDFDocument } from 'pdf-lib'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createdBy, prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { approvalsService } from '#modules/approvals'
import { candidatesService, offerLettersService } from '#modules/candidates'
import { designationsService, plantsService } from '#modules/organization'
import { saveChain } from '../src/modules/approvals/chains/chains.service.js'
import { getChecklist } from '../src/modules/candidates/joining/joining.service.js'
import { approvalView, decideApproval, submitApproval } from '../src/modules/candidates/recruitment-approvals/recruitment-approvals.service.js'
import { getRevision, listRevisions, raiseRevision } from '../src/modules/candidates/salary-revisions/salary-revisions.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { approveReviewDocuments, attachReviewPayslip, createApprovedCandidate } from './helpers/candidates.js'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { signaturePng } from './helpers/signature.js'
import { row as scopeRow, userWith } from './helpers/users.js'

// The user, 2027-01-02: HR asks for new pay after the CEO's approval, whether or not the Letter of Intent has gone out
describe('a salary revision for a candidate', () => {
  let company: Awaited<ReturnType<typeof createCompany>>
  let place: { companyId: number; plantId: number; departmentId: number }
  let designationId: number
  let manager: ReturnType<typeof userWith>
  let hod: ReturnType<typeof userWith>
  let hrHead: ReturnType<typeof userWith>
  let ceo: ReturnType<typeof userWith>
  let outsider: ReturnType<typeof userWith>
  let loi: number
  let offer: number
  const hr = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })

  beforeAll(async () => {
    const writer = await vi.importActual<typeof import('../src/modules/letter-templates/letter-templates.service.js')>('../src/modules/letter-templates/letter-templates.service.js')
    const file = await PDFDocument.create()
    file.addPage()
    vi.spyOn(writer, 'writeLetter').mockResolvedValue(Buffer.from(await file.save()))
    company = await createCompany()
    const plant = await createPlant(company.id)
    const department = await createDepartment()
    designationId = (await designationsService.createDesignation({ name: `Salary revision ${company.code}` }, SYSTEM_ACTOR)).id
    await plantsService.addPlantDepartments(plant.id, [department.id], SYSTEM_ACTOR)
    place = { companyId: company.id, plantId: plant.id, departmentId: department.id }
    const people = [await createEmployee(place), await createEmployee(place), await createEmployee(place), await createEmployee(place), await createEmployee(place)] as const
    const [hrHeadRole, ceoRole] = await Promise.all(
      ['HR Head', 'CEO'].map((name) => prisma.role.upsert({ where: { name }, create: { name, ...createdBy(0) }, update: {}, select: { id: true } })),
    )
    const plain = await createRole()
    const roles = [plain.id, plain.id, hrHeadRole!.id, ceoRole!.id, plain.id]
    for (const [i, person] of people.entries()) await giveLogin(person.id, [{ roleId: roles[i]!, companyId: company.id }])
    await prisma.hodAppointment.create({
      data: {
        postId: (await prisma.plantDepartment.findUniqueOrThrow({ where: { plantId_departmentId: { plantId: plant.id, departmentId: department.id } } })).id,
        employeeId: people[1].id,
        startsAt: new Date('2026-01-01'),
        ...createdBy(0),
      },
    })
    await saveChain(hr, { kind: 'HIRING', companyId: company.id, steps: [{ approverType: 'REPORTING_MANAGER' }, { approverType: 'HOD' }, { approverType: 'ROLE', roleId: hrHeadRole!.id }, { approverType: 'ROLE', roleId: ceoRole!.id }] })
    manager = userWith(people[0], [])
    hod = userWith(people[1], [])
    hrHead = { ...userWith(people[2], []), activeRoleId: hrHeadRole!.id }
    ceo = { ...userWith(people[3], []), activeRoleId: ceoRole!.id }
    outsider = userWith(people[4], [])
    loi = (await prisma.letterTemplate.create({ data: { kind: 'LETTER_OF_INTENT', name: `LOI ${company.code}`, body: '{}', ...createdBy(0) } })).id
    offer = (await prisma.letterTemplate.create({ data: { kind: 'OFFER_LETTER', name: `Offer ${company.code}`, body: '{}', ...createdBy(0) } })).id
  })

  const draft = () =>
    createApprovedCandidate(
      {
        firstName: 'QA revision', lastName: company.code, mobile: '9000000700', personalEmail: 'candidate-revision@demo.example', ...place, designationId,
        joiningType: 'OVERSEAS', employmentType: 'PERMANENT', workforceCategory: 'WHITE_COLLAR', annualCtc: 2_400_000,
        proposedJoiningDate: new Date('2099-01-15'), offerValidUntil: new Date('2099-01-10'),
        stagePays: [{ stage: 'CONFIRMED', annualCtc: 2_600_000, salaryLines: [] }],
      },
      hr,
      { managerId: manager.employeeId, hodId: hod.employeeId },
    )
  // an offer the CEO approved, its Letter of Intent not sent
  async function approved() {
    const c = await draft()
    await attachReviewPayslip(c.id)
    const view = await approvalView(c.id, hr)
    const r = await submitApproval(c.id, manager.employeeId, hod.employeeId, loi, hr, null, view.candidateUpdatedAt, { hrHeadId: hrHead.employeeId, ceoId: ceo.employeeId })
    await decideApproval(r.id, 0, 'APPROVE', undefined, manager)
    await decideApproval(r.id, 1, 'APPROVE', undefined, hod)
    await approveReviewDocuments(c.id, hrHead.employeeId)
    await decideApproval(r.id, 2, 'APPROVE', undefined, hrHead)
    await decideApproval(r.id, 3, 'APPROVE', undefined, ceo)
    return c
  }
  const read = (id: number) => candidatesService.getCandidate(id)
  async function raise(id: number, annualCtc = 2_700_000, confirmed = 3_000_000) {
    const { updatedAt } = await read(id)
    return raiseRevision(
      {
        candidateId: id, expectedUpdatedAt: updatedAt, reason: 'The candidate has a better offer', annualCtc, performancePayAnnual: null, salaryLines: [], salaryStructureId: null,
        stagePays: [{ stage: 'CONFIRMED', annualCtc: confirmed, performancePayAnnual: null, salaryLines: [] }], hrHeadId: hrHead.employeeId, ceoId: ceo.employeeId,
      } as Parameters<typeof raiseRevision>[0],
      hr,
    )
  }
  async function decide(requestId: number, who: ReturnType<typeof userWith>, approve = true) {
    const r = await approvalsService.getRequest(who, requestId)
    await approvalsService.decide(who, { id: requestId, approve, expectedStepId: r.expectedStepId ?? undefined, ...(!approve && { comment: 'Too high for this grade' }) })
  }
  const approveAll = async (requestId: number) => {
    for (const who of [manager, hod, hrHead, ceo]) await decide(requestId, who)
  }
  async function accept(link: string, id: number, kind: 'LETTER_OF_INTENT' | 'OFFER_LETTER') {
    const letter = await prisma.offerLetter.findFirstOrThrow({ where: { candidateId: id, kind }, orderBy: { id: 'desc' } })
    const code = '429618'
    await prisma.offerLetter.update({ where: { id: letter.id }, data: { otpHash: createHash('sha256').update(`${letter.id}:${code}`).digest('hex'), otpValidUntil: new Date(Date.now() + 60_000) } })
    await offerLettersService.acceptOnline({ token: new URL(link).pathname.split('/').at(-1)!, code, name: `QA revision ${company.code}`, signature: signaturePng() }, { ip: null, userAgent: null })
  }

  it('is refused before the CEO approves: HR edits the offer then', async () => {
    const c = await draft()
    expect((await listRevisions(hr, c.id)).blocked).toMatch(/CEO has not approved/)
    await expect(raise(c.id)).rejects.toThrow('CEO has not approved')
  })

  it('changes the pay before the LOI goes out, only on the last of the four approvals', async () => {
    const c = await approved()
    const form = await listRevisions(hr, c.id)
    expect(form).toMatchObject({ blocked: null, letterAgain: null, closesJoiningForm: false })
    expect(form.route?.map((s) => s.person?.employeeCode)).toEqual([manager, hod, hrHead, ceo].map((p) => p.employeeCode))
    const { requestId } = await raise(c.id)
    for (const who of [manager, hod, hrHead]) await decide(requestId, who)
    expect(await read(c.id)).toMatchObject({ annualCtc: 2_400_000 })
    await decide(requestId, ceo)
    const after = await read(c.id)
    expect(after).toMatchObject({ status: 'DRAFT', annualCtc: 2_700_000, stagePays: [{ stage: 'CONFIRMED', annualCtc: 3_000_000 }] })
    // the hiring review is still approved, for the new pay: the LOI goes out without a second review
    expect((await approvalView(c.id, hr)).ready).toBe(true)
    await offerLettersService.sendOffer(c.id, loi, hr)
    expect((await read(c.id)).status).toBe('OFFERED')
  })

  it('takes back a Letter of Intent already sent, and one already accepted', async () => {
    const c = await approved()
    const sent = await offerLettersService.sendOffer(c.id, loi, hr)
    expect((await listRevisions(hr, c.id)).letterAgain).toBe('LOI')
    await approveAll((await raise(c.id)).requestId)
    expect(await read(c.id)).toMatchObject({ status: 'DRAFT', annualCtc: 2_700_000, offerSentAt: null })
    // the old letter shows the old pay: its link no longer accepts
    await expect(accept(sent.link, c.id, 'LETTER_OF_INTENT')).rejects.toThrow()

    const second = await offerLettersService.sendOffer(c.id, loi, hr)
    await accept(second.link, c.id, 'LETTER_OF_INTENT')
    expect((await read(c.id)).status).toBe('LOI_ACCEPTED')
    await approveAll((await raise(c.id, 2_800_000, 3_100_000)).requestId)
    expect(await read(c.id)).toMatchObject({ status: 'DRAFT', annualCtc: 2_800_000, loiAcceptedAt: null })
  })

  it('opens an accepted offer again and closes the joining form until the new letter is accepted', async () => {
    const c = await approved()
    await accept((await offerLettersService.sendOffer(c.id, loi, hr)).link, c.id, 'LETTER_OF_INTENT')
    await accept((await offerLettersService.sendOffer(c.id, offer, hr)).link, c.id, 'OFFER_LETTER')
    expect((await read(c.id)).status).toBe('ACCEPTED')
    expect(await listRevisions(hr, c.id)).toMatchObject({ letterAgain: 'OFFER', closesJoiningForm: true })
    const { requestId } = await raise(c.id)
    // nobody joins on a pay still being decided
    expect((await getChecklist(c.id)).items.some((i) => !i.ok && /revision/i.test(i.label))).toBe(true)
    await approveAll(requestId)
    const after = await read(c.id)
    expect(after).toMatchObject({ status: 'LOI_ACCEPTED', annualCtc: 2_700_000, acceptedAt: null, joiningFormOpenedAt: null })
    expect(after.loiAcceptedAt).not.toBeNull()
    await accept((await offerLettersService.sendOffer(c.id, offer, hr)).link, c.id, 'OFFER_LETTER')
    expect((await read(c.id)).status).toBe('ACCEPTED')
  })

  it('changes nothing when rejected, and may be asked for again', async () => {
    const c = await approved()
    const { requestId } = await raise(c.id)
    await decide(requestId, manager, false)
    expect(await read(c.id)).toMatchObject({ status: 'DRAFT', annualCtc: 2_400_000 })
    const list = await listRevisions(hr, c.id)
    expect(list.blocked).toBeNull()
    expect(list.items[0]).toMatchObject({ status: 'REJECTED', decisionNote: 'Too high for this grade' })
    await raise(c.id)
  })

  it('is one at a time, holds the pay still while it waits, and refuses the pay the offer has', async () => {
    const c = await approved()
    await expect(raise(c.id, 2_400_000, 2_600_000)).rejects.toThrow('already has')
    const { requestId } = await raise(c.id)
    await expect(raise(c.id, 2_900_000)).rejects.toThrow('already waiting')
    await expect(approvalsService.sendBack(manager, { id: requestId, reason: 'Please correct this' } as Parameters<typeof approvalsService.sendBack>[1])).rejects.toThrow()
    await candidatesService.closeCandidateFor({ id: c.id, outcome: 'WITHDRAWN', reason: 'The position was closed.' }, hr)
    expect((await prisma.approvalRequest.findUniqueOrThrow({ where: { id: requestId } })).status).toBe('CANCELLED')
  })

  it('warns every approver about pay outside the vacancy range, never with an amount in the summary', async () => {
    const c = await approved()
    await prisma.approvedPosition.update({ where: { id: (await read(c.id)).approvedPosition!.id }, data: { annualCtcMax: 2_650_000 } })
    const { requestId } = await raise(c.id)
    const r = await approvalsService.getRequest(manager, requestId)
    expect(r.summary).toContain('outside the approved pay range')
    expect(r.summary).not.toMatch(/\d{5,}|\d,\d/)
    expect(await getRevision(manager, requestId)).toMatchObject({ outsideRange: true, pay: { range: { max: 2_650_000 } } })
    await approveAll(requestId)
    expect((await approvalView(c.id, hr)).ready).toBe(true)
    await offerLettersService.sendOffer(c.id, loi, hr)
  })

  it('shows the amounts to whoever decides now and to HR, and the request to nobody else', async () => {
    const c = await approved()
    const { requestId } = await raise(c.id)
    expect((await getRevision(manager, requestId)).pay).toMatchObject({
      before: [{ stage: 'PROBATION', annualCtc: 2_400_000 }, { stage: 'CONFIRMED', annualCtc: 2_600_000 }],
      after: [{ stage: 'PROBATION', annualCtc: 2_700_000 }, { stage: 'CONFIRMED', annualCtc: 3_000_000 }],
    })
    await expect(getRevision(outsider, requestId)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await decide(requestId, manager)
    // decided: the manager still sees the request, no longer the pay
    expect((await getRevision(manager, requestId)).pay).toBeNull()
    const viewer = userWith({ id: outsider.employeeId, employeeCode: 'HRVIEW' }, [{ access: { ONBOARDING: 'READ' }, rows: [scopeRow(company.id, null, null, 'READ')] }])
    expect((await listRevisions(viewer, c.id)).items[0]?.pay).not.toBeNull()
    await expect(raiseRevision({ candidateId: c.id } as Parameters<typeof raiseRevision>[0], viewer)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})
