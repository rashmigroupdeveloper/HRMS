import { createHash } from 'node:crypto'
import { ORPCError } from '@orpc/server'
import { z } from 'zod'
import { serializeAuditedDecision } from '#core/audit/capture'
import { hasLevelAt } from '#core/auth/scope'
import { createdBy, prisma, updatedBy, type DbClient, type Prisma, type RecruitmentApproval } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { assertCanSend, getCandidate, getCandidateFor, viewerHasAt } from './candidates.service.js'

type Candidate = Awaited<ReturnType<typeof getCandidate>>
const names = ['Reporting Manager', 'HOD', 'HR Head', 'CEO'] as const
type Name = typeof names[number]
const decision = z.object({
  actorId: z.number(), actorName: z.string(), stages: z.array(z.enum(names)), at: z.string(),
  action: z.enum(['APPROVE', 'RETURN', 'REJECT']), reason: z.string().nullable(),
})
type Decision = z.infer<typeof decision>
const decisions = (row: RecruitmentApproval) => z.array(decision).parse(row.decisions)
const place = (c: Candidate) => ({ companyId: c.company.id, plantId: c.plant.id, departmentId: c.department?.id ?? null })
const draft = (c: Candidate) => c.status === 'DRAFT' || c.status === 'LOI_ACCEPTED'
const conflict = (message: string): never => { throw new ORPCError('CONFLICT', { message }) }
const forbidden = (): never => { throw new ORPCError('FORBIDDEN', { message: 'This approval is not assigned to you.' }) }

export function approvalTermsHash(c: Candidate) {
  return createHash('sha256').update(JSON.stringify([
    c.salutation, c.firstName, c.middleName, c.lastName, c.personalEmail, c.mobile, c.address,
    c.company.id, c.plant.id, c.department?.id, c.workLocation?.id, c.designation.id, c.grade?.id,
    c.joiningType, c.employmentType, c.workforceCategory, c.proposedJoiningDate, c.offerValidUntil,
    c.contractEndDate, c.probationMonths, c.noticeMonthsProbation, c.noticeMonthsConfirmed,
    c.annualCtc, c.performancePayAnnual, c.ctcCurrency,
    c.salaryLines.map(l => [l.salaryComponent.id, l.monthlyAmount]).sort((a, b) => a[0]! - b[0]!),
  ])).digest('hex')
}

const current = (db: DbClient, candidateId: number) => db.recruitmentApproval.findFirst({ where: { candidateId }, orderBy: { revision: 'desc' } })
const personSelect = { id: true, firstName: true, middleName: true, lastName: true, employeeCode: true } as const
type Person = Pick<Candidate, 'firstName' | 'middleName' | 'lastName'>
const fullName = (p: Person) => [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ')
const active = { status: 'ACTIVE', dateOfLeaving: null, account: { is: { disabledAt: null } } } satisfies Prisma.EmployeeWhereInput
const roleScope = (c: Candidate): Prisma.UserAccountRoleScopeWhereInput => ({
  level: 'WRITE',
  AND: [
    { OR: [{ companyId: null }, { companyId: c.company.id }] },
    { OR: [{ plantId: null }, { plantId: c.plant.id }] },
    { OR: c.department ? [{ departmentId: null }, { departmentId: c.department.id }] : [{ departmentId: null }] },
  ],
})
const belongs = (c: Candidate) => ({ companyId: c.company.id, plantId: c.plant.id })

async function activeHod(db: DbClient, c: Candidate) {
  if (!c.department) return null
  const at = new Date()
  return db.hodAppointment.findFirst({
    where: { post: { plantId: c.plant.id, departmentId: c.department.id, isActive: true },
      startsAt: { lte: at }, OR: [{ endsAt: null }, { endsAt: { gt: at } }], employee: active },
    select: { employee: { select: personSelect } },
  }).then(x => x?.employee ?? null)
}

function hodFallback(c: Candidate): Prisma.EmployeeWhereInput {
  return { account: { is: { disabledAt: null, roles: { some: {
    role: { name: { in: ['HOD', 'Department Head', 'Head of Department'], mode: 'insensitive' }, isSuperAdmin: false },
    scopes: { some: roleScope(c) },
  } } } } }
}

export async function approverOptions(id: number, kind: 'manager' | 'hod', q: string, viewer: CurrentUser) {
  const c = await getCandidateFor(viewer, id, 'WRITE')
  const suggested = kind === 'hod' ? await activeHod(prisma, c) : null
  const eligible: Prisma.EmployeeWhereInput = kind === 'manager'
    ? belongs(c)
    : { OR: [...(suggested ? [{ id: suggested.id }] : []), hodFallback(c)] }
  const list = await prisma.employee.findMany({
    where: { AND: [active, eligible, { id: { not: viewer.employeeId } },
      ...(q ? [{ OR: [
        { firstName: { contains: q, mode: 'insensitive' as const } },
        { lastName: { contains: q, mode: 'insensitive' as const } },
        { employeeCode: { contains: q, mode: 'insensitive' as const } },
      ] }] : [])] },
    select: personSelect, orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }], take: 35,
  })
  const view = (p: typeof list[number]) => ({ id: p.id, name: fullName(p), code: p.employeeCode })
  return { people: list.map(view), suggested: suggested && suggested.id !== viewer.employeeId ? view(suggested) : null }
}

type RoleConfiguration = { hrHead: number; ceo: number }
async function roleConfiguration(db: DbClient): Promise<RoleConfiguration> {
  const roles = await db.role.findMany({
    where: { isSuperAdmin: false, name: { in: ['HR Head', 'CEO'], mode: 'insensitive' } }, select: { name: true, id: true },
  })
  const hr = roles.filter(r => r.name.toLowerCase() === 'hr head')
  const ceo = roles.filter(r => r.name.toLowerCase() === 'ceo')
  if (hr.length !== 1 || ceo.length !== 1) return conflict('Set up one HR Head role and one CEO role in Roles & access before submitting.')
  return { hrHead: hr[0]!.id, ceo: ceo[0]!.id }
}

async function rolePeople(db: DbClient, c: Candidate, roleId: number, excluded: number[]) {
  return db.employee.findMany({
    where: { AND: [active, { id: { notIn: excluded }, account: { is: { disabledAt: null, roles: { some: {
      roleId, scopes: { some: roleScope(c) },
    } } } } }] }, select: { id: true },
  })
}

function excluded(row: RecruitmentApproval) {
  return [row.createdById, row.managerId, row.hodId, ...decisions(row).map(d => d.actorId)]
}

async function allowed(db: DbClient, c: Candidate, row: RecruitmentApproval, viewer: CurrentUser) {
  if (row.status !== 'PENDING' || row.termsHash !== approvalTermsHash(c) || !draft(c) || viewer.employeeId === row.createdById) return false
  if (row.stage === 0 || row.stage === 1) {
    if (viewer.employeeId !== (row.stage === 0 ? row.managerId : row.hodId)) return false
    const scope: Prisma.EmployeeWhereInput[] = [active, { id: viewer.employeeId }]
    if (row.stage === 0) scope.push(belongs(c))
    if (row.stage === 1 || row.managerId === row.hodId) {
      const appointed = await activeHod(db, c)
      scope.push({ OR: [...(appointed ? [{ id: appointed.id }] : []), hodFallback(c)] })
    }
    return !!await db.employee.findFirst({ where: { AND: scope }, select: { id: true } })
  }
  if (row.stage !== 2 && row.stage !== 3) return false
  const roleId = row.stage === 2 ? row.hrHeadRoleId : row.ceoRoleId
  if (viewer.activeRoleId !== roleId || excluded(row).includes(viewer.employeeId)) return false
  if (!(await rolePeople(db, c, roleId, [])).some(p => p.id === viewer.employeeId)) return false
  // Do not let an HR Head who also holds CEO leave nobody independent to complete the last stage.
  if (row.stage === 2 && !(await rolePeople(db, c, row.ceoRoleId, [...excluded(row), viewer.employeeId])).length) return false
  return true
}

export async function approvalView(id: number, viewer: CurrentUser) {
  const c = await getCandidateFor(viewer, id)
  const row = await current(prisma, id)
  const resolves = row ? await prisma.employee.findMany({ where: { id: { in: [row.managerId, row.hodId] } }, select: personSelect }) : []
  const label = (id: number) => { const p = resolves.find(x => x.id === id); return p ? fullName(p) : 'Unavailable' }
  return {
    candidateUpdatedAt: c.updatedAt.toISOString(),
    loiConfirmed: await hasOnlineLoi(c, prisma),
    ready: !!row && row.status === 'APPROVED' && (row.termsHash === approvalTermsHash(c) || ['ACCEPTED','JOINED'].includes(c.status)),
    changed: !!row && draft(c) && row.termsHash !== approvalTermsHash(c),
    canSubmit: draft(c) && hasLevelAt(viewer, 'ONBOARDING', place(c), 'WRITE'),
    row: row ? {
      id: row.id, revision: row.revision, status: row.status, stage: row.stage, submittedAt: row.createdAt,
      manager: { id: row.managerId, name: label(row.managerId), code: resolves.find(x=>x.id===row.managerId)?.employeeCode ?? '' },
      hod: { id: row.hodId, name: label(row.hodId), code: resolves.find(x=>x.id===row.hodId)?.employeeCode ?? '' },
      decisions: decisions(row),
    } : null,
    history: (await prisma.recruitmentApproval.findMany({ where: { candidateId: id }, orderBy: { revision: 'desc' }, take: 20 }))
      .map(r => ({ revision: r.revision, status: r.status, decisions: decisions(r) })),
  }
}

export async function submitApproval(id: number, managerId: number, hodId: number, viewer: CurrentUser, expected: number | null, expectedCandidate: string) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const c = await getCandidateFor(viewer, id, 'WRITE', tx)
    if (c.updatedAt.toISOString() !== expectedCandidate) return conflict('The candidate changed. Reload and review the updated terms before submitting.')
    if (!draft(c)) return conflict('Only a draft or LOI-accepted candidate can be submitted.')
    if (!c.personalEmail) return conflict('Enter the candidate’s personal email so they can confirm the LOI and offer online.')
    if (!c.department) return conflict('Set the candidate’s department before submitting.')
    assertCanSend(c)
    if ([managerId, hodId].includes(viewer.employeeId)) return conflict('The person submitting cannot approve their own request.')
    const suggested = await activeHod(tx, c)
    const [manager, hod] = await Promise.all([
      tx.employee.findFirst({ where: { AND: [active, belongs(c), { id: managerId }] }, select: { id: true } }),
      tx.employee.findFirst({ where: { AND: [active, { id: hodId }, { OR: [ ...(suggested ? [{ id: suggested.id }] : []), hodFallback(c)] }] }, select: { id: true } }),
    ])
    if (!manager || !hod) return conflict('Select an active Reporting Manager at this site and an eligible HOD.')
    const r = await roleConfiguration(tx)
    const omit = [viewer.employeeId, managerId, hodId]
    const [hr, ceo] = await Promise.all([rolePeople(tx,c,r.hrHead,omit),rolePeople(tx,c,r.ceo,omit)])
    if (!hr.some(h => ceo.some(x => x.id !== h.id))) return conflict('Assign separate HR Head and CEO approvers with access to this placement before submitting.')
    const row = await current(tx, id)
    if ((row?.id ?? null) !== expected) return conflict('This approval changed. Reload before submitting again.')
    const termsHash = approvalTermsHash(c)
    if (row && row.termsHash === termsHash && row.managerId === managerId && row.hodId === hodId && ['APPROVED','PENDING'].includes(row.status))
      return conflict('This version is already submitted or approved.')
    if (row && (row.status === 'PENDING' || row.status === 'APPROVED')) await tx.recruitmentApproval.update({
      where: { id: row.id }, data: { status: 'SUPERSEDED', ...updatedBy(viewer.employeeId) },
    })
    return tx.recruitmentApproval.create({
      data: { candidateId: id, revision: (row?.revision ?? 0) + 1, termsHash, managerId, hodId,
        hrHeadRoleId: r.hrHead, ceoRoleId: r.ceo, status: 'PENDING', ...createdBy(viewer.employeeId) },
      select: { id: true, revision: true },
    })
  })
}

export function advanceRecruitment(stage: number, managerId: number, hodId: number, action: Decision['action']) {
  if (!Number.isInteger(stage) || stage < 0 || stage > 3) return conflict('The approval step is no longer open.')
  const combined = stage === 0 && managerId === hodId
  const stages: Name[] = combined ? ['Reporting Manager','HOD'] : [names[stage]!]
  const next = action === 'APPROVE' ? stage + (combined ? 2 : 1) : stage
  return { stages, next, status: action === 'RETURN' ? 'RETURNED' : action === 'REJECT' ? 'REJECTED' : next === 4 ? 'APPROVED' : 'PENDING' }
}

async function decideInTransaction(tx: DbClient, id: number, stage: number, action: Decision['action'], reason: string | undefined, viewer: CurrentUser) {
  const row = await tx.recruitmentApproval.findUnique({ where: { id } })
  if (!row || row.stage !== stage || row.status !== 'PENDING') return conflict('An approval step changed. Refresh your inbox before trying again.')
  const c = await getCandidate(row.candidateId, tx)
  if (!await allowed(tx, c, row, viewer)) return forbidden()
  if (action !== 'APPROVE' && !reason?.trim()) return conflict('Add a reason so HR knows what to change.')
  const next = advanceRecruitment(row.stage, row.managerId, row.hodId, action)
  await tx.recruitmentApproval.update({ where: { id }, data: {
    stage: next.next, status: next.status, ...updatedBy(viewer.employeeId),
    decisions: [...decisions(row), { actorId: viewer.employeeId, actorName: viewer.name, stages: next.stages,
      at: new Date().toISOString(), action, reason: reason?.trim() || null }],
  } })
  return { status: next.status }
}

export async function decideApproval(id: number, stage: number, action: Decision['action'], reason: string | undefined, viewer: CurrentUser) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    return decideInTransaction(tx, id, stage, action, reason, viewer)
  })
}

export async function approveHiringBatch(items: { id: number; stage: number }[], viewer: CurrentUser) {
  if (!items.length || items.length > 25 || new Set(items.map(i=>i.id)).size !== items.length)
    return conflict('Choose between 1 and 25 distinct requests.')
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const ordered = [...items].sort((a,b)=>a.id-b.id)
    for (const item of ordered) await decideInTransaction(tx, item.id, item.stage, 'APPROVE', undefined, viewer)
    return { count: ordered.length }
  })
}

export async function recruitmentInbox(viewer: CurrentUser) {
  const rows = await prisma.recruitmentApproval.findMany({
    where: { status: 'PENDING', OR: [
      { stage: 0, managerId: viewer.employeeId }, { stage: 1, hodId: viewer.employeeId },
      ...(viewer.activeRoleId === null ? [] : [{ stage: 2, hrHeadRoleId: viewer.activeRoleId }, { stage: 3, ceoRoleId: viewer.activeRoleId }]),
    ] },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  const output = []
  for (const row of rows) {
    const c = await getCandidate(row.candidateId)
    if (!await allowed(prisma, c, row, viewer)) continue
    const seesPay = viewerHasAt(viewer, c, 'SALARY', 'READ')
    output.push({
      id: row.id, stage: row.stage, createdAt: row.createdAt, revision: row.revision, candidateId: c.id, name: fullName(c),
      stageLabel: row.stage === 0 && row.managerId === row.hodId ? 'Reporting Manager + HOD' : names[row.stage]!,
      company: c.company.name, site: c.plant.name, designation: c.designation.name, department: c.department?.name ?? null,
      joiningDate: c.proposedJoiningDate, employmentType: c.employmentType, grade: c.grade?.name ?? null,
      pay: seesPay ? { annual: c.annualCtc, performance: c.performancePayAnnual, currency: c.ctcCurrency } : null,
      decisions: decisions(row).map(({ actorName, stages, at, action }) => ({ actorName, stages, at, action })),
    })
  }
  return output
}

export async function requireApprovedOffer(candidate: Candidate, tx: DbClient) {
  const row = await current(tx, candidate.id)
  if (row?.status !== 'APPROVED' || row.stage !== 4 || row.termsHash !== approvalTermsHash(candidate) ||
    !names.every(stage => decisions(row).some(d => d.action === 'APPROVE' && d.stages.includes(stage))))
    return conflict('CEO approval of the current offer terms is required before sending any letter.')
}

export async function invalidateRecruitment(previous: Candidate, next: Candidate, tx: DbClient, actorId: number) {
  if (['ACCEPTED','JOINED'].includes(previous.status) || approvalTermsHash(previous) === approvalTermsHash(next)) return
  const row = await current(tx, next.id)
  if (row && ['PENDING','APPROVED'].includes(row.status))
    await tx.recruitmentApproval.update({ where: { id: row.id }, data: { status: 'SUPERSEDED', ...updatedBy(actorId) } })
}

export function hasOnlineLoi(c: Candidate, tx: DbClient) {
  return !!c.loiAcceptedAt && c.loiAcceptedById === 0 ? hasOnlineLetter(c.id, 'LETTER_OF_INTENT', tx) : Promise.resolve(false)
}

export function hasOnlineOffer(c: Candidate, tx: DbClient) {
  return !!c.acceptedAt && c.acceptedById === 0 ? hasOnlineLetter(c.id, 'OFFER_LETTER', tx) : Promise.resolve(false)
}
async function hasOnlineLetter(candidateId: number, kind: 'LETTER_OF_INTENT' | 'OFFER_LETTER', tx: DbClient) {
  const latest = await tx.offerLetter.findFirst({
    where: { candidateId, kind }, orderBy: { revision: 'desc' },
    select: { response: true, respondedById: true, responseName: true },
  })
  return latest?.response === 'ACCEPTED' && latest.respondedById === 0 && !!latest.responseName
}
