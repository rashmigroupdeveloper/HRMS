import { scopeWhere, type DataScope } from '#core/auth/scope'
import { prisma, createdBy, updatedBy, type ActorId, type DbClient, type Prisma } from '#core/db/prisma'
const question = { id: true, companyId: true, code: true, prompt: true, answerKind: true, options: true, minRating: true, maxRating: true, isRequired: true, displayOrder: true, isActive: true } satisfies Prisma.ExitInterviewQuestionSelect
// data access: shared/company questionnaire definitions, no employee responses.
export function questions(companyId: number | null, db: DbClient = prisma) { return db.exitInterviewQuestion.findMany({ where: companyId === null ? { companyId: null } : { OR: [{ companyId }, { companyId: null }] }, select: question, orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }] }) }
export function findQuestion(id: number, db: DbClient = prisma) { return db.exitInterviewQuestion.findUnique({ where: { id }, select: question }) }
export function saveQuestion(id: number | undefined, data: Omit<Prisma.ExitInterviewQuestionUncheckedCreateInput, 'createdById' | 'updatedById'>, actorId: ActorId, db: DbClient = prisma) { return id ? db.exitInterviewQuestion.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: question }) : db.exitInterviewQuestion.create({ data: { ...data, ...createdBy(actorId) }, select: question }) }
// data access: one case subject; caller checks self or designated HR role and scope before decrypting answers.
export function findCase(id: number, db: DbClient = prisma) { return db.separationCase.findUnique({ where: { id }, select: { id: true, employeeId: true, companyId: true, state: true, finalisedAt: true, employee: { select: { companyId: true, plantId: true, departmentId: true } }, interview: { select: { id: true, reviewerRoleId: true, questionnaireSnapshot: true, answersEncrypted: true, submittedAt: true, declinedAt: true, reviewedAt: true, hrNotesEncrypted: true } } } }) }
export function create(data: Omit<Prisma.ExitInterviewUncheckedCreateInput, 'createdById' | 'updatedById'>, actorId: ActorId, db: DbClient = prisma) { return db.exitInterview.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } }) }
export function update(id: number, data: Prisma.ExitInterviewUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) { return db.exitInterview.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } }) }

export function inbox(scope: DataScope, reviewerRoleId: number, db: DbClient = prisma) {
  return db.exitInterview.findMany({ where: { reviewerRoleId, separationCase: { employee: scopeWhere(scope) } }, select: { separationCaseId: true, submittedAt: true, declinedAt: true, reviewedAt: true, separationCase: { select: { approvedLwd: true, employee: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true } }, company: { select: { code: true } } } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 200 })
}
