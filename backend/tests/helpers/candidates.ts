import { candidatesService } from '#modules/candidates'
import { letterTemplatesService } from '#modules/letter-templates'
import { createdBy, prisma } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { createEmployee } from './organization.js'
import { saveJoiningForm } from '../../src/modules/candidates/joining-form/joining-form.service.js'
import { saveJoiningFormInput } from '../../src/modules/candidates/joining-form/joining-form.schema.js'

type Full = Parameters<typeof candidatesService.createCandidate>[0]
type Input = Omit<Full, 'approvedPositionId' | 'hiringReason' | 'workLocationId' | 'positionId'> & Partial<Pick<Full, 'workLocationId' | 'positionId'>>

// The work location and position every candidate needs (compulsory since 2026-12-18) - one of each, made once per run
let masters: Promise<{ workLocationId: number; positionId: number }> | undefined
export function testCandidateMasters() {
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  masters ??= Promise.all([
    prisma.workLocation.create({ data: { name: `Test posting ${tag}`, ...createdBy(0) }, select: { id: true } }),
    prisma.position.create({ data: { name: `Test position ${tag}`, ...createdBy(0) }, select: { id: true } }),
  ]).then(([location, position]) => ({ workLocationId: location.id, positionId: position.id }))
  return masters
}
// Synthetic fixtures only: old tests exercise candidate subsystems rather than the vacancy intake form.
export async function createApprovedCandidate(input: Input, viewer: CurrentUser, reviewers?: { managerId: number; hodId: number }) {
  const employee = reviewers && input.departmentId ? null : await createEmployee({ companyId:input.companyId,plantId:input.plantId,...(input.departmentId && {departmentId:input.departmentId}) })
  const departmentId = input.departmentId ?? employee!.department!.id
  const position = await prisma.approvedPosition.create({data:{
    title:'Synthetic approved test position',approvalReference:`TEST-${Date.now()}-${Math.random()}`,approvedOn:new Date('2026-01-01'),
    companyId:input.companyId,plantId:input.plantId,departmentId,managerId:reviewers?.managerId??employee!.id,hodId:reviewers?.hodId??employee!.id,
    annualCtcMin:1,annualCtcMax:2_000_000_000,currency:input.ctcCurrency??'INR',openings:1,...createdBy(0),
  },select:{id:true}})
  return candidatesService.createCandidate({
    ...(await testCandidateMasters()),
    ...input,
    departmentId,
    approvedPositionId: position.id,
    hiringReason: 'NEW_POSITION',
    // confirmed pay is required on an HRMS offer (2026-12-27); tests that pass their own stage pay keep it
    stagePays: input.stagePays ?? [{ stage: 'CONFIRMED', annualCtc: input.annualCtc, performancePayAnnual: input.performancePayAnnual ?? null, salaryLines: [] }],
  }, viewer)
}

// A shared Letter of Intent template for hiring reviews (the review is sent with one since 2026-12-13) - made once per run
let loiTemplate: Promise<number> | undefined
export function testLoiTemplateId() {
  loiTemplate ??= letterTemplatesService
    .createTemplate({ kind: 'LETTER_OF_INTENT', name: `Test LOI ${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Letter of Intent.' }] }] } }, 0)
    .then((t) => t.id)
  return loiTemplate
}

// A historical overseas hire without a personal e-mail, ready for the HR Complete joining form.
export async function prepareAcceptedOverseasCandidate(id: number, tag: string) {
  await prisma.candidate.update({
    where: { id },
    data: { status: 'ACCEPTED', acceptedAt: new Date(), acceptedById: 0 },
    select: { id: true },
  })
  await saveJoiningForm(saveJoiningFormInput.parse({
    candidateId: id,
    personal: { gender: 'MALE', dateOfBirth: new Date('1990-07-14') },
    addresses: ['PERMANENT', 'PRESENT'].map(type => ({ type, houseNo: 'Test house 3', cityOrVillage: 'Dubai', countryCode: 'AE' })),
    emergencyContacts: [{ name: 'Test contact', relationship: 'Friend', mobile: '9000000634' }],
    identityDocuments: [{ type: 'PASSPORT', number: 'TEST' + tag, issuingCountry: 'AE' }],
    bankAccount: { bankName: 'Test Bank', accountHolderName: 'Test Candidate', accountNumber: 'TESTACC' + tag, accountType: 'SAVINGS' },
    qualifications: [{ qualification: 'Test degree', institute: 'Test college', yearOfPassing: 2012 }],
    noFamilyMembers: true,
    nominees: [{ scheme: 'GENERAL', name: 'Test nominee', relationship: 'Friend' }],
  }), { actorId: 0, isCandidate: false })
}

// The hiring review's documents (2026-12-18): a synthetic payslip row (no file is read unless downloaded), and the HR
// Head's approval of every review document
export async function attachReviewPayslip(candidateId: number) {
  return prisma.candidateDocument.create({ data: { candidateId, type: 'PREVIOUS_PAYSLIP', storageKey: `test/${candidateId}/${Date.now()}-${Math.random()}`, fileName: 'payslips.pdf', mimeType: 'application/pdf', sizeBytes: 1, ...createdBy(0) }, select: { id: true } })
}
export async function approveReviewDocuments(candidateId: number, hrHeadId: number) {
  await prisma.candidateDocument.updateMany({ where: { candidateId }, data: { verificationStatus: 'VERIFIED', reviewedAt: new Date(), reviewedById: hrHeadId, updatedById: 0 } })
}
