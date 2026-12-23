import type { CurrentUser } from '#core/rpc/procedures'
import { SYSTEM_ACTOR, type ActorId, type CandidateStatus, type DbClient, type DocumentType, type JoiningType } from '#core/db/prisma'
import { sendMail } from '#core/mail/mailer'
import { validateLetterImage } from '#core/pdf/letter-images'
import { copyFile, deleteFile, isOldKey, namedOwner, readStoredFile, saveFile, type FilePlace } from '#core/storage/file-storage'
import { employeeDocumentsService, employeesService } from '#modules/employees'
import { cleanFileName, detectFileType, documentFileRefusal, type DetectedFileType } from '#shared/utils/file-type'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as candidatesService from '../candidates.service.js'
import * as documentsRepository from './documents.repository.js'
import { approvedReviewDocuments } from '../recruitment-approvals/recruitment-approvals.service.js'
import * as recruitmentRepository from '../recruitment-approvals/recruitment-approvals.repository.js'
import type { deleteDocumentInput, reviewDocumentInput, uploadDocumentInput, uploadPhotoInput } from './documents.schema.js'

// Business rules for documents collected before the joining day.
// Uploading, reviewing and deleting happen only while the candidate is ACCEPTED - except the signed offer letter,
// which HR uploads while the offer is out (OFFERED) to record a paper acceptance, and the hiring review's documents and
// the photo, from the draft on. Viewing works at any time.
// No document is ever erased: deleting hides it (who, when, why kept; the file stays) and it can be restored.

export const DOCUMENT_LABEL: Record<DocumentType, string> = {
  PHOTO: 'Photo',
  SIGNED_JOINING_FORM: 'Signed joining form',
  SIGNED_FORMS_PACK: 'Signed forms pack (all pages)',
  MEDICAL_FORM: 'Medical form',
  MEDICAL_FITNESS_CERTIFICATE: 'Medical fitness certificate',
  EPF_FORM_11: 'EPF Form 11',
  ESIC_FORM_1: 'ESIC Form 1',
  GRATUITY_FORM_F: 'Gratuity Form F',
  AADHAAR_COPY: 'Aadhaar copy',
  PAN_COPY: 'PAN copy',
  PASSPORT_COPY: 'Passport copy',
  BANK_PROOF: 'Bank proof',
  BGV_CONSENT_FORM: 'BGV consent form',
  SIGNED_OFFER_LETTER: 'Signed offer letter',
  EDUCATION_CERTIFICATE: 'Other education certificate',
  CLASS_X_MARKSHEET: 'Class X marksheet',
  CLASS_XII_MARKSHEET: 'Class XII marksheet',
  GRADUATION_CERTIFICATE: 'Graduation certificate',
  POST_GRADUATION_CERTIFICATE: 'Post-graduation certificate',
  EXPERIENCE_LETTER: 'Experience / relieving letter',
  DRIVING_LICENCE_COPY: 'Driving licence copy',
  VISA_COPY: 'Visa / residence permit',
  WORK_PERMIT_COPY: 'Work permit / labour card',
  TRADE_LICENCE_COPY: 'Trade / safety licence',
  POLICE_VERIFICATION: 'Police verification certificate',
  PREVIOUS_PAYSLIP: 'Payslips (last 3 months)',
  OTHER_DOCUMENT: 'Other document',
}

// --- The hiring review's documents (the user, 2026-12-18) ---
// Attached by HR from the draft on: the last 3 months' payslips (one or several files), education documents with the
// qualification written in their label, and any other document (its label says what it is) - at least one of them
// (2026-12-19: an "other document" alone is enough too). Every reviewer of the hiring
// review sees them; the review's HR Head approves each one before the HR Head step (and so the CEO step) is approved.
export const EDUCATION_DOCUMENT_TYPES = [
  'CLASS_X_MARKSHEET',
  'CLASS_XII_MARKSHEET',
  'GRADUATION_CERTIFICATE',
  'POST_GRADUATION_CERTIFICATE',
  'EDUCATION_CERTIFICATE',
] as const satisfies DocumentType[]
export const REVIEW_DOCUMENT_TYPES = ['PREVIOUS_PAYSLIP', ...EDUCATION_DOCUMENT_TYPES, 'OTHER_DOCUMENT'] as const satisfies DocumentType[]
export const isReviewDocument = (type: DocumentType) => (REVIEW_DOCUMENT_TYPES as readonly DocumentType[]).includes(type)
const isEducation = (type: DocumentType) => (EDUCATION_DOCUMENT_TYPES as readonly DocumentType[]).includes(type)

// The review's documents (not deleted), for its reviewers - never an ID, bank or medical document
export async function listReviewDocuments(candidateId: number, db?: DbClient) {
  return withPeople((await documentsRepository.list(candidateId, db)).filter((d) => !d.isDeleted && isReviewDocument(d.type)))
}
// What still keeps the review from being sent: payslips, an education document with its qualification written, or another
// document saying what it is - any one of them is enough (the user, 2026-12-19: "other documents" count too)
export async function reviewDocumentsMissing(candidateId: number, db?: DbClient) {
  const docs = (await documentsRepository.list(candidateId, db)).filter((d) => !d.isDeleted && d.verificationStatus !== 'REJECTED')
  return docs.some((d) => d.type === 'PREVIOUS_PAYSLIP' || ((isEducation(d.type) || d.type === 'OTHER_DOCUMENT') && !!d.label?.trim()))
    ? null
    : 'Attach a hiring review document - the candidate’s last 3 months’ payslips, an education document with its qualification written, or another document saying what it is'
}
// Before the HR Head / CEO step is approved: every review document approved by the review's HR Head - or by whoever
// overrode the HR Head step on their behalf (`approvedBy`: the HR Head first, then those overriders - 2026-12-19)
export async function assertReviewDocumentsApproved(candidateId: number, approvedBy: number[], db?: DbClient) {
  const docs = (await documentsRepository.list(candidateId, db)).filter((d) => !d.isDeleted && isReviewDocument(d.type))
  const waiting = docs.filter((d) => d.verificationStatus !== 'VERIFIED' || d.reviewedById === null || !approvedBy.includes(d.reviewedById))
  if (waiting.length) {
    const rejected = waiting.filter((d) => d.verificationStatus === 'REJECTED').length
    throw new ORPCError('CONFLICT', {
      message: `The HR Head approves every document of the review first - ${waiting.length} not approved yet${rejected ? ` (${rejected} rejected: HR replaces or removes them)` : ''}`,
    })
  }
  const missing = await reviewDocumentsMissing(candidateId, db)
  if (missing) throw new ORPCError('CONFLICT', { message: missing })
}
// The HR Head's verdict on a review document (the recruitment service checks who may give it)
export async function decideReviewDocument(candidateId: number, id: number, input: { approve: boolean; reason?: string }, actorId: ActorId, db?: DbClient) {
  const document = await documentsRepository.findById(id, db)
  if (!document || document.candidateId !== candidateId || document.isDeleted || !isReviewDocument(document.type)) throw new ORPCError('NOT_FOUND', { message: 'Document not found' })
  if (!input.approve && !input.reason?.trim()) throw new ORPCError('BAD_REQUEST', { message: 'Give the reason for rejecting the document' })
  return withPeopleOne(await documentsRepository.update(id, {
    verificationStatus: input.approve ? 'VERIFIED' : 'REJECTED', rejectionReason: input.approve ? null : input.reason!.trim(), reviewedAt: new Date(), reviewedById: actorId,
  }, actorId, db))
}
// A Super Admin / Master Control override of the HR Head step approves, in the HR Head's place, every review document not
// approved yet - one the HR Head rejected too (the user, 2026-12-19); recorded under the overrider's name
export async function approveReviewDocumentsForOverride(candidateId: number, actorId: ActorId, db?: DbClient) {
  const docs = (await documentsRepository.list(candidateId, db)).filter((d) => !d.isDeleted && isReviewDocument(d.type) && d.verificationStatus !== 'VERIFIED')
  const now = new Date()
  for (const d of docs) await documentsRepository.update(d.id, { verificationStatus: 'VERIFIED', rejectionReason: null, reviewedAt: now, reviewedById: actorId }, actorId, db)
}
export async function reviewDocumentFile(candidateId: number, id: number) {
  const document = await documentsRepository.findById(id)
  if (!document || document.candidateId !== candidateId || document.isDeleted || !isReviewDocument(document.type)) throw new ORPCError('NOT_FOUND', { message: 'Document not found' })
  return fileOf(document)
}

// Documents that must be uploaded AND verified before joining, per joining-form pack.
// ESIC Form 1 only when ESIC applies (the PF / ESIC section of the joining form).
const REQUIRED_DOCUMENTS: Record<JoiningType, DocumentType[]> = {
  REGULAR: [
    'PHOTO',
    'SIGNED_JOINING_FORM',
    'EPF_FORM_11',
    'ESIC_FORM_1',
    'GRATUITY_FORM_F',
    'AADHAAR_COPY',
    'PAN_COPY',
    'BANK_PROOF',
    'MEDICAL_FORM',
  ],
  CONSULTANT_INTERN: ['PHOTO', 'SIGNED_JOINING_FORM', 'AADHAAR_COPY', 'PAN_COPY', 'BANK_PROOF', 'MEDICAL_FORM'],
  OVERSEAS: ['PHOTO', 'SIGNED_JOINING_FORM', 'PASSPORT_COPY'],
}

// A copy the candidate uploads on their own page (not a form signed on paper on the joining day)
export function isCandidateDocument(type: DocumentType): boolean {
  return (CANDIDATE_DOCUMENT_TYPES as readonly DocumentType[]).includes(type)
}

// The pack's compulsory documents plus the ones the offer asks for (Candidate.extraRequiredDocuments, 2026-11-20)
export function requiredDocuments(pack: JoiningType, esicApplicable: boolean, extra: readonly DocumentType[] = []): DocumentType[] {
  const compulsory = REQUIRED_DOCUMENTS[pack].filter((type) => type !== 'ESIC_FORM_1' || esicApplicable)
  return [...compulsory, ...extra.filter((type) => !compulsory.includes(type))]
}

// For the offer form's "Documents needed" checklist: what every pack always needs (ticked and locked) and what an offer
// may ask for on top. No personal data.
export function documentRequirements() {
  return {
    compulsory: REQUIRED_DOCUMENTS,
    requestable: REQUESTABLE_DOCUMENTS.map((type) => ({ type, label: DOCUMENT_LABEL[type] })),
  }
}

// Stored as candidates/<id>-<name>/<document type>/<date>_<random>.<ext> (e.g. candidates/183-neha-das/AADHAAR_COPY/...)
function placeOf(candidate: { id: number; firstName: string; middleName: string | null; lastName: string | null }, type: DocumentType): FilePlace {
  const name = [candidate.firstName, candidate.middleName, candidate.lastName].filter(Boolean).join(' ')
  return { area: 'candidates', owner: [namedOwner(candidate.id, name)], what: type }
}

// The photo is saved under the candidate's name and joining date (the user, 2026-12-19), e.g. "Neha-Das_2027-01-05.jpg" -
// the name it downloads with, here and on the employee after joining; the uploaded name is not kept
function photoFileName(
  candidate: { firstName: string; middleName: string | null; lastName: string | null; proposedJoiningDate: Date },
  mimeType: DetectedFileType,
) {
  const name = [candidate.firstName, candidate.middleName, candidate.lastName].filter(Boolean).join(' ')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'candidate'
  return `${name}_${candidate.proposedJoiningDate.toISOString().slice(0, 10)}.${mimeType === 'image/png' ? 'png' : 'jpg'}`
}

function requirePreJoining(status: CandidateStatus, type: DocumentType) {
  if (type === 'SIGNED_OFFER_LETTER' && (status === 'OFFERED' || status === 'LOI_ACCEPTED' || status === 'ACCEPTED')) return
  // the hiring review's documents and the profile photo (2026-12-19) are attached from the draft on (2026-12-18)
  if ((isReviewDocument(type) || type === 'PHOTO') && ['DRAFT', 'OFFERED', 'LOI_ACCEPTED', 'ACCEPTED'].includes(status)) return
  if (status !== 'ACCEPTED') {
    throw new ORPCError('CONFLICT', {
      message: `Documents can be changed only after the offer is accepted and before joining; this candidate is ${status}`,
    })
  }
}

type DocumentRow = Awaited<ReturnType<typeof documentsRepository.list>>[number]

// The candidate on their own page (SYSTEM_ACTOR) - shown as such, not as "System"
const CANDIDATE_ONLINE = { employeeCode: null, name: 'Candidate (online)' }

// For the API: who uploaded / reviewed / deleted each document, as { employeeCode, name } (one lookup for all rows)
async function withPeople(rows: DocumentRow[]) {
  const person = await employeesService.lookupPeople(rows.flatMap((d) => [d.createdById, d.reviewedById, d.deletedById]))
  const byCandidate = (id: number | null) => (id === SYSTEM_ACTOR ? CANDIDATE_ONLINE : person(id))
  return rows.map(({ createdById, reviewedById, deletedById, ...d }) => ({
    ...d,
    uploadedBy: byCandidate(createdById),
    reviewedBy: person(reviewedById),
    deletedBy: byCandidate(deletedById),
  }))
}

async function withPeopleOne(row: DocumentRow) {
  const [document] = await withPeople([row])
  return document!
}

async function getDocument(id: number) {
  const document = await documentsRepository.findById(id)
  if (!document) throw new ORPCError('NOT_FOUND', { message: `No document found with id ${id}` })
  return document
}

// True if the candidate has uploaded this document and HR has not rejected or deleted it (pending or verified).
// since: only one uploaded from then on (the signed copy of the newest letter - not of the Letter of Intent before it)
export async function hasDocument(candidateId: number, type: DocumentType, since?: Date) {
  return (await documentsRepository.countNotRejected(candidateId, type, since)) > 0
}

// The candidate's photo for the printed joining form: the newest one not deleted or rejected, checked as an image
// the PDF can take (the same check as letter images) - or null, and the form's photo box stays empty for a paper photo
export async function printablePhotoOf(candidateId: number) {
  const photo = await documentsRepository.findPrintablePhoto(candidateId)
  if (!photo) return null
  const bytes = new Uint8Array(await readStoredFile(photo.storageKey))
  try {
    return { bytes, type: await validateLetterImage(bytes) }
  } catch (error) {
    console.warn(`[printed forms] candidate ${candidateId}'s photo cannot be printed - the box is left empty:`, error)
    return null
  }
}

// The documents with their storage keys, for the joining day (moved to the employee).
export function listForJoining(candidateId: number, db?: DbClient) {
  return documentsRepository.listForMove(candidateId, db)
}

// After the joining day copied them to the employee: the rows go in the joining transaction...
export async function removeAfterJoining(candidateId: number, db?: DbClient) {
  await documentsRepository.deleteAllOfCandidate(candidateId, db)
}

// ...and the candidate's files once it is saved (a file that cannot be deleted is only logged - the employee's copy
// is already in place).
export async function deleteFilesAfterJoining(documents: { storageKey: string }[]) {
  for (const { storageKey } of documents) {
    await deleteFile(storageKey).catch((error: unknown) => console.error(`Could not delete ${storageKey} after joining:`, error))
  }
}

// Gives files stored before the readable names (candidates/<uuid>) their readable name. For
// scripts/rename-stored-files.ts; returns how many were renamed.
export async function renameOldFiles(actorId: ActorId) {
  let renamed = 0
  for (const row of await documentsRepository.listStorageKeys()) {
    if (!isOldKey(row.storageKey)) continue
    const storageKey = await copyFile(row.storageKey, placeOf(row.candidate, row.type), {
      type: row.mimeType as DetectedFileType,
      storedOn: row.createdAt,
    })
    try {
      await documentsRepository.update(row.id, { storageKey }, actorId)
    } catch (error) {
      await deleteFile(storageKey)
      throw error
    }
    await deleteFile(row.storageKey)
    renamed++
  }
  return renamed
}

// All documents, deleted ones included (isDeleted). Empty once the candidate has joined - the documents then
// belong to the employee.
export async function listDocuments(candidateId: number, viewer: CurrentUser) {
  await candidatesService.getCandidateFor(viewer, candidateId)
  return withPeople(await documentsRepository.list(candidateId))
}

// Stores the file and records it as PENDING verification. Several files of one type are allowed
// (e.g. Aadhaar front and back).
// HR uploads a candidate's document (Onboarding Edit covering the candidate - data access)
export async function uploadDocumentFor(input: z.infer<typeof uploadDocumentInput>, viewer: CurrentUser) {
  await candidatesService.getCandidateFor(viewer, input.candidateId, 'WRITE')
  return uploadDocument(input, viewer.employeeId)
}

// (also the candidate on their joining-form page, by System)
export async function uploadDocument({ candidateId, type, file, label }: z.infer<typeof uploadDocumentInput>, actorId: ActorId) {
  const candidate = await candidatesService.getCandidate(candidateId)
  requirePreJoining(candidate.status, type)
  if (type === 'OTHER_DOCUMENT' && !label) throw new ORPCError('BAD_REQUEST', { message: 'Write what the document is' })

  const bytes = new Uint8Array(await file.arrayBuffer())
  const mimeType = detectFileType(bytes)
  const refusal = documentFileRefusal(type, mimeType)
  if (refusal || !mimeType) throw new ORPCError('BAD_REQUEST', { message: refusal ?? 'Only PDF, JPG or PNG files can be uploaded' })

  const storageKey = await saveFile(placeOf(candidate, type), mimeType, bytes)
  const fileName = type === 'PHOTO' ? photoFileName(candidate, mimeType) : cleanFileName(file.name)
  let document
  try {
    document = await documentsRepository.create(
      { candidateId, type, storageKey, fileName, mimeType, sizeBytes: bytes.byteLength, label: label ?? null },
      actorId,
    )
  } catch (error) {
    await deleteFile(storageKey) // no row -> no orphan file (only then: a saved row keeps its file - 2026-11-23, the review)
    throw error
  }
  return withPeopleOne(document)
}

// --- The candidate's photo (the user, 2026-12-19): opened only by the approvers of the hiring review and Master Control
// (candidatesService.seesPhoto); added or changed also by HR with Onboarding Edit covering the candidate, who do not see it ---
const PHOTO_HIDDEN = 'Only the approvers of the hiring review and Master Control see the candidate’s photo'

export async function photoFile(candidateId: number, viewer: CurrentUser) {
  if (!(await candidatesService.seesPhoto(viewer, candidateId))) throw new ORPCError('NOT_FOUND', { message: 'No photo found' })
  const photo = await documentsRepository.findPrintablePhoto(candidateId)
  if (!photo) throw new ORPCError('NOT_FOUND', { message: 'No photo found' })
  return fileOf(photo)
}

export async function uploadPhoto({ candidateId, file }: z.infer<typeof uploadPhotoInput>, viewer: CurrentUser) {
  const { allowed } = await candidatesService.mayChangePhoto(viewer, candidateId)
  // outside every way in reads as no candidate (never reveal it exists)
  if (!allowed) throw new ORPCError('NOT_FOUND', { message: `No candidate found with id ${candidateId}` })
  const { verificationStatus } = await uploadDocument({ candidateId, type: 'PHOTO', file }, viewer.employeeId)
  return { verificationStatus }
}

// The file itself, with its original name and type.
// HR downloads a candidate's document (Onboarding View covering the candidate - data access). A sensitive one also needs
// the access of what it shows, as on the employee (2026-11-23: ID / bank copies, medical documents, the signed joining form
// and offer letter opened with Onboarding View alone)
export async function downloadDocument(id: number, viewer: CurrentUser) {
  const document = await getDocument(id)
  const candidate = await candidatesService.getCandidateFor(viewer, document.candidateId)
  if (document.type === 'PHOTO' && !(await candidatesService.seesPhoto(viewer, candidate.id))) throw new ORPCError('FORBIDDEN', { message: PHOTO_HIDDEN })
  const missing = employeeDocumentsService.sensitiveAreasOf(document.type).filter((area) => !candidatesService.viewerHasAt(viewer, candidate, area, 'READ'))
  if (missing.length) {
    throw new ORPCError('FORBIDDEN', { message: `This document also needs the ${missing.map((a) => employeeDocumentsService.AREA_NAME[a]).join(' and ')} access` })
  }
  return fileOf(document)
}
async function fileOf(document: { storageKey: string; fileName: string; mimeType: string }) {
  const bytes = await readStoredFile(document.storageKey)
  return new File([new Uint8Array(bytes)], document.fileName, { type: document.mimeType })
}

// HR's verdict after checking the document against the original. Can be changed again before joining.
export async function reviewDocument({ id, status, rejectionReason }: z.infer<typeof reviewDocumentInput>, viewer: CurrentUser) {
  const actorId = viewer.employeeId
  const document = await getDocument(id)
  const candidate = await candidatesService.getCandidateFor(viewer, document.candidateId, 'WRITE')
  requirePreJoining(candidate.status, document.type)
  if (document.isDeleted) throw new ORPCError('CONFLICT', { message: 'This document is deleted - restore it first' })
  if (isReviewDocument(document.type)) {
    const review = await recruitmentRepository.findCurrent(candidate.id)
    if (review?.request.status === 'PENDING') throw new ORPCError('CONFLICT', { message: 'The hiring review’s HR Head approves this document in the review' })
    if (review?.request.status === 'APPROVED' && (await approvedReviewDocuments(review.requestId))?.some(file => file.id === id)) {
      throw new ORPCError('CONFLICT', { message: 'This file is part of the approved hiring review. Add a new file to record a correction.' })
    }
  }
  if (status === 'REJECTED' && !rejectionReason) {
    throw new ORPCError('BAD_REQUEST', { message: 'Give the reason for rejecting the document' })
  }
  const updated = await documentsRepository.update(
    id,
    {
      verificationStatus: status,
      rejectionReason: status === 'REJECTED' ? rejectionReason : null,
      reviewedAt: new Date(),
      reviewedById: actorId,
    },
    actorId,
  )
  // the candidate is told, so they can upload it again (the user, 2026-11-20) - only for a document they uploaded
  // themselves, on their open joining-form page, only when it newly becomes rejected, and not when they have already
  // uploaded a newer copy that is not rejected (nothing left for them to do)
  if (status === 'REJECTED' && document.verificationStatus !== 'REJECTED' && document.createdById === SYSTEM_ACTOR && candidate.joiningFormOpenedAt) {
    void hasDocument(candidate.id, document.type, document.createdAt)
      .then((replaced) => (replaced ? undefined : emailRejection(candidate, document.type, rejectionReason!)))
      .catch((error: unknown) => console.error(`[mail] the document-rejected e-mail to candidate ${candidate.id} failed:`, error))
  }
  return withPeopleOne(updated)
}

// "Please upload it again" to the candidate. In the background - a failure is only logged; HR sees the rejection on
// the candidate and the candidate sees it on their page. No new link: a new link would stop the one they have.
async function emailRejection(
  candidate: { firstName: string; personalEmail: string | null; company: { name: string } },
  type: DocumentType,
  reason: string,
) {
  if (!candidate.personalEmail) return
  await sendMail({
    kind: 'CANDIDATE_DOCUMENT_REUPLOAD',
    to: candidate.personalEmail,
    subject: `Please upload your ${DOCUMENT_LABEL[type].toLowerCase()} again - ${candidate.company.name}`,
    text: [
      `Dear ${candidate.firstName},`,
      '',
      `HR has checked the ${DOCUMENT_LABEL[type].toLowerCase()} you uploaded with your joining form and could not accept it:`,
      '',
      `  ${reason}`,
      '',
      'Please open your joining-form page with the link we e-mailed you before, go to "Documents" and upload a new one.',
      'If you cannot find the link, reply to HR and they will send you a new one.',
      '',
      `HR, ${candidate.company.name}`,
    ].join('\n'),
  })
}

// Deletes a wrong or rejected upload: it is hidden from the list and the checks, with who, when and why - the record
// and the file are kept, and it can be restored. A verified document is evidence and cannot be deleted (reject it first).
export async function deleteDocument(input: z.infer<typeof deleteDocumentInput>, viewer: CurrentUser) {
  await candidatesService.getCandidateFor(viewer, (await getDocument(input.id)).candidateId, 'WRITE')
  return deleteDocumentAs(input, viewer.employeeId)
}
// (also the candidate removing their own upload, by System)
async function deleteDocumentAs({ id, reason }: z.infer<typeof deleteDocumentInput>, actorId: ActorId) {
  const document = await getDocument(id)
  requirePreJoining((await candidatesService.getCandidate(document.candidateId)).status, document.type)
  if (document.isDeleted) throw new ORPCError('CONFLICT', { message: 'This document is already deleted' })
  if (document.verificationStatus === 'VERIFIED') {
    throw new ORPCError('CONFLICT', { message: 'A verified document cannot be deleted - reject it first' })
  }
  return withPeopleOne(await documentsRepository.update(id, { isDeleted: true, deletedAt: new Date(), deletedById: actorId, deleteReason: reason }, actorId))
}

// --- The candidate's own page (candidates.portal.*): only their documents ---

// Types the candidate uploads themselves; the statutory forms, the signed joining form, the medical form and the BGV
// consent are signed on paper and uploaded by HR
export const CANDIDATE_DOCUMENT_TYPES = [
  'PHOTO',
  'AADHAAR_COPY',
  'PAN_COPY',
  'PASSPORT_COPY',
  'BANK_PROOF',
  'CLASS_X_MARKSHEET',
  'CLASS_XII_MARKSHEET',
  'GRADUATION_CERTIFICATE',
  'POST_GRADUATION_CERTIFICATE',
  'EDUCATION_CERTIFICATE',
  'EXPERIENCE_LETTER',
  'DRIVING_LICENCE_COPY',
] as const satisfies DocumentType[]

// What an offer may ask for on top of the pack's compulsory documents (the user, 2026-11-20): the copies the candidate
// uploads, and the police verification certificate (HR uploads it)
export const REQUESTABLE_DOCUMENTS = [
  'PASSPORT_COPY',
  'CLASS_X_MARKSHEET',
  'CLASS_XII_MARKSHEET',
  'GRADUATION_CERTIFICATE',
  'POST_GRADUATION_CERTIFICATE',
  'EDUCATION_CERTIFICATE',
  'EXPERIENCE_LETTER',
  'DRIVING_LICENCE_COPY',
  'POLICE_VERIFICATION',
] as const satisfies DocumentType[]

// How many files the candidate may upload on their page (2026-11-23, the review: there was no limit): 10 of one type and
// 60 in all - enough for a re-upload after HR rejects a copy, and a multi-page certificate. Files they removed count too:
// a removed file is kept (only marked deleted), so upload-and-remove would have no end. HR's uploads do not count.
const MAX_OWN_UPLOADS_PER_TYPE = 10
const MAX_OWN_UPLOADS = 60

export async function assertCanUploadMore(candidateId: number, type: DocumentType) {
  const own = (await documentsRepository.list(candidateId)).filter((d) => d.createdById === SYSTEM_ACTOR)
  if (own.filter((d) => d.type === type).length >= MAX_OWN_UPLOADS_PER_TYPE) {
    throw new ORPCError('BAD_REQUEST', {
      message: `You have uploaded ${MAX_OWN_UPLOADS_PER_TYPE} files for "${DOCUMENT_LABEL[type]}" - the most allowed. Please contact HR if you need to send another.`,
    })
  }
  if (own.length >= MAX_OWN_UPLOADS) {
    throw new ORPCError('BAD_REQUEST', { message: `You have uploaded ${MAX_OWN_UPLOADS} files - the most allowed. Please contact HR if you need to send another.` })
  }
}

// The candidate's documents, deleted ones left out, with what they need to see (not who reviewed them)
export async function listForCandidate(candidateId: number) {
  return (await documentsRepository.list(candidateId))
    .filter((d) => !d.isDeleted)
    .map((d) => ({
      id: d.id,
      type: d.type,
      fileName: d.fileName,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      verificationStatus: d.verificationStatus,
      rejectionReason: d.rejectionReason,
      createdAt: d.createdAt,
      // uploaded by the candidate (they may remove it while it is not reviewed) - otherwise by HR
      uploadedByYou: d.createdById === SYSTEM_ACTOR,
    }))
}

// One of this candidate's (not deleted) documents; NOT_FOUND for anyone else's
async function getOwnDocument(candidateId: number, id: number) {
  const document = await documentsRepository.findById(id)
  if (!document || document.candidateId !== candidateId || document.isDeleted) throw new ORPCError('NOT_FOUND', { message: 'Document not found' })
  return document
}

export async function downloadOwnDocument(candidateId: number, id: number) {
  return fileOf(await getOwnDocument(candidateId, id))
}

// The candidate removes their own upload before HR has reviewed it (a wrong file); kept like any deleted document
export async function removeOwnDocument(candidateId: number, id: number) {
  const document = await getOwnDocument(candidateId, id)
  if (document.createdById !== SYSTEM_ACTOR) throw new ORPCError('FORBIDDEN', { message: 'Only a document you uploaded can be removed' })
  if (document.verificationStatus !== 'PENDING') {
    throw new ORPCError('CONFLICT', { message: 'HR has already checked this document - upload a new file instead, or contact HR' })
  }
  await deleteDocumentAs({ id, reason: 'Removed by the candidate' }, SYSTEM_ACTOR)
}

// Brings a deleted document back (same rules as deleting).
export async function restoreDocument(id: number, viewer: CurrentUser) {
  const actorId = viewer.employeeId
  const document = await getDocument(id)
  requirePreJoining((await candidatesService.getCandidateFor(viewer, document.candidateId, 'WRITE')).status, document.type)
  if (!document.isDeleted) throw new ORPCError('CONFLICT', { message: 'This document is not deleted' })
  return withPeopleOne(await documentsRepository.update(id, { isDeleted: false, deletedAt: null, deletedById: null, deleteReason: null }, actorId))
}
