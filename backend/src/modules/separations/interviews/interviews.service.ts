import { ORPCError } from '@orpc/server'
import { z } from 'zod'
import { assertGroupWide, assertWholeSlice, scopeOf, hasLevelAt } from '#core/auth/scope'
import { assertSelfService } from '#core/auth/access'
import { encrypt, decrypt } from '#core/crypto/encryption'
import { prisma, type ActorId, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { assetsService } from '#modules/assets'
import * as policyRepository from '../separations.repository.js'
import * as repository from './interviews.repository.js'
import * as schema from './interviews.schema.js'
const questionsSchema = z.array(schema.questionInput)
function configure(viewer: CurrentUser, companyId: number | null) { if (companyId === null) assertGroupWide(viewer, 'EXIT_INTERVIEWS', 'Shared exit questionnaire'); else assertWholeSlice(viewer, 'EXIT_INTERVIEWS', { companyId, plantId: null, departmentId: null }, 'Exit questionnaire') }
export async function questions(viewer: CurrentUser, companyId: number | null) { configure(viewer, companyId); return repository.questions(companyId) }
export async function saveQuestion(viewer: CurrentUser, input: z.infer<typeof schema.questionInput>) {
  configure(viewer, input.companyId)
  if (input.id) { const old = await repository.findQuestion(input.id); if (!old) throw new ORPCError('NOT_FOUND'); configure(viewer, old.companyId); if (old.companyId !== input.companyId) throw new ORPCError('CONFLICT', { message: 'Question ownership cannot change' }) }
  const { id, ...data } = input
  return repository.saveQuestion(id, { ...data, options: data.answerKind === 'CHOICE' ? data.options : [], minRating: data.answerKind === 'RATING' ? data.minRating : null, maxRating: data.answerKind === 'RATING' ? data.maxRating : null }, viewer.employeeId)
}
export async function createForCase(caseId: number, actorId: ActorId, tx: DbClient) {
  const r = await repository.findCase(caseId, tx)
  if (!r || r.interview) return
  const policy = await policyRepository.findPolicy(r.companyId, tx)
  if (!policy?.interviewEnabled) return
  if (!policy.interviewReviewerRoleId) throw new ORPCError('CONFLICT', { message: 'Configure an HR reviewer role before enabling exit feedback' })
  const rows = await repository.questions(r.companyId, tx)
  const unique = new Map(rows.filter(q => q.companyId === null).map(q => [q.code, q]))
  for (const q of rows.filter(q => q.companyId === r.companyId)) unique.set(q.code, q)
  const snapshot = [...unique.values()].filter(q => q.isActive).sort((a, b) => a.displayOrder - b.displayOrder)
  if (!snapshot.length) throw new ORPCError('CONFLICT', { message: 'Add exit feedback questions before approving an exit with interviews enabled' })
  await repository.create({ separationCaseId: r.id, reviewerRoleId: policy.interviewReviewerRoleId, questionnaireSnapshot: snapshot, answersEncrypted: encrypt('{}') }, actorId, tx)
}
async function forViewer(viewer: CurrentUser, id: number, write = false, db?: DbClient) {
  const r = await repository.findCase(id, db)
  if (!r?.interview) throw new ORPCError('NOT_FOUND', { message: 'Exit feedback not available' })
  const own = r.employeeId === viewer.employeeId
  if (own) assertSelfService(viewer)
  else if (viewer.activeRoleId !== r.interview.reviewerRoleId || !hasLevelAt(viewer, 'EXIT_INTERVIEWS', r.employee, write ? 'WRITE' : 'READ')) throw new ORPCError('NOT_FOUND', { message: 'Exit feedback not available within your HR review access' })
  return { r, i: r.interview, own }
}
export async function get(viewer: CurrentUser, id: number) {
  const { r, i, own } = await forViewer(viewer, id)
  return { id, canReview: !own && hasLevelAt(viewer, 'EXIT_INTERVIEWS', r.employee, 'WRITE'), questions: questionsSchema.parse(i.questionnaireSnapshot), answers: own || i.submittedAt ? z.record(z.string(), z.union([z.string(), z.number()])).parse(JSON.parse(decrypt(i.answersEncrypted))) : {}, submittedAt: i.submittedAt, declinedAt: i.declinedAt, reviewedAt: i.reviewedAt, own, hrNote: !own && i.hrNotesEncrypted ? decrypt(i.hrNotesEncrypted) : null }
}
export async function saveResponse(viewer: CurrentUser, input: z.infer<typeof schema.responseInput>) {
  assertSelfService(viewer)
  await prisma.$transaction(async tx => {
    await assetsService.lockCustody(viewer.employeeId, tx)
    const { i, own } = await forViewer(viewer, input.id, true, tx)
    if (!own) throw new ORPCError('FORBIDDEN')
    if (i.submittedAt || i.declinedAt) throw new ORPCError('CONFLICT', { message: 'This feedback was already submitted or declined' })
    const questions = questionsSchema.parse(i.questionnaireSnapshot)
    if (Object.keys(input.answers).some(k => !questions.some(q => q.code === k))) throw new ORPCError('BAD_REQUEST', { message: 'Unknown feedback question' })
    for (const q of questions) {
      const a = input.answers[q.code]
      const empty = a === undefined || typeof a === 'string' && !a.trim()
      if (empty) { if (input.submit && q.isRequired) throw new ORPCError('BAD_REQUEST', { message: `Answer: ${q.prompt}` }); continue }
      if (q.answerKind === 'TEXT' && typeof a !== 'string' || q.answerKind === 'CHOICE' && (typeof a !== 'string' || !q.options.includes(a)) || q.answerKind === 'RATING' && (typeof a !== 'number' || !Number.isInteger(a) || a < q.minRating! || a > q.maxRating!)) throw new ORPCError('BAD_REQUEST', { message: `Check the answer to: ${q.prompt}` })
    }
    await repository.update(i.id, { answersEncrypted: encrypt(JSON.stringify(input.answers)), ...(input.submit ? { submittedAt: new Date(), submittedById: viewer.employeeId } : {}) }, viewer.employeeId, tx)
  })
  return get(viewer, input.id)
}
export async function decline(viewer: CurrentUser, id: number) {
  assertSelfService(viewer)
  await prisma.$transaction(async tx => { await assetsService.lockCustody(viewer.employeeId, tx); const { i, own } = await forViewer(viewer, id, true, tx); if (!own) throw new ORPCError('FORBIDDEN'); if (i.submittedAt || i.declinedAt) throw new ORPCError('CONFLICT'); await repository.update(i.id, { declinedAt: new Date(), declinedById: viewer.employeeId, answersEncrypted: encrypt('{}') }, viewer.employeeId, tx) })
  return get(viewer, id)
}
export async function review(viewer: CurrentUser, input: z.infer<typeof schema.reviewInput>) {
  const { r } = await forViewer(viewer, input.id, true)
  await prisma.$transaction(async tx => { await assetsService.lockCustody(r.employeeId, tx); const { i, own } = await forViewer(viewer, input.id, true, tx); if (own) throw new ORPCError('FORBIDDEN'); if (!i.submittedAt && !i.declinedAt) throw new ORPCError('CONFLICT', { message: 'The employee has not submitted or declined feedback' }); await repository.update(i.id, { hrNotesEncrypted: encrypt(input.note), reviewedAt: new Date(), reviewedById: viewer.employeeId }, viewer.employeeId, tx) })
  return get(viewer, input.id)
}

export async function inbox(viewer: CurrentUser) {
  if (!viewer.activeRoleId) return []
  return (await repository.inbox(scopeOf(viewer, 'EXIT_INTERVIEWS'), viewer.activeRoleId)).map(r => ({ id: r.separationCaseId, employeeCode: r.separationCase.employee.employeeCode, name: [r.separationCase.employee.firstName, r.separationCase.employee.middleName, r.separationCase.employee.lastName].filter(Boolean).join(' '), companyCode: r.separationCase.company.code, lastWorkingDay: r.separationCase.approvedLwd, submittedAt: r.submittedAt, declinedAt: r.declinedAt, reviewedAt: r.reviewedAt }))
}
