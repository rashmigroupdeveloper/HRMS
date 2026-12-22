// Changes the Letter of Intent template of ONE approved hiring review, without starting its approval again (the user,
// 2026-12-22: candidate 52, from the template it was approved with to template 73).
//
// The template is kept only as `loiTemplateId` in the review's encrypted round snapshot (approval_submissions); it is not
// part of the approved terms' hash. So only that one value changes - the approval, its steps, decisions and approved terms
// stay as they are, and the LOI is then sent from the new template. Written through the app's own encryption
// (approvalsService.finalizeFeatureSnapshot) in an audited transaction, so the change history shows it (by System).
//
// RUN IT ON THE SERVER: the snapshot is encrypted with the server's key. Anywhere else it cannot be read, and the script
// stops before writing anything. Writes nothing unless --apply is passed:
//
//   node --conditions=development --import tsx scripts/change-review-loi.ts <candidateId> <templateId> [--apply]
//
// Refuses unless: the candidate's latest hiring review is APPROVED; no LOI or offer has been sent (no LOI / offer number);
// the template is an active Letter of Intent the candidate's company may send (the same list sending a review offers);
// and the candidate's LOI can be written from it now (nothing it prints is missing).
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { serializeAuditedDecision } from '#core/audit/capture'
import { approvalsService } from '#modules/approvals'
import { candidatesService, offerLettersService } from '#modules/candidates'
import { letterTemplatesService } from '#modules/letter-templates'

const args = process.argv.slice(2)
const apply = args.includes('--apply')
const [candidateId, templateId] = args.filter((a) => !a.startsWith('--')).map(Number)
if (!Number.isSafeInteger(candidateId) || !Number.isSafeInteger(templateId) || candidateId! <= 0 || templateId! <= 0) {
  console.error('Usage: scripts/change-review-loi.ts <candidateId> <templateId> [--apply]')
  process.exit(1)
}

// a refusal throws, so a transaction it happens in is rolled back; the message is printed at the end
class Refused extends Error {}
function stop(message: string): never {
  throw new Refused(`Refused - nothing written: ${message}`)
}
process.on('uncaughtException', (error) => {
  console.error(error instanceof Refused ? error.message : error)
  process.exit(1)
})

// the candidate's latest hiring review and the snapshot of its latest round
async function current(db: typeof prisma | Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) {
  const review = await db.recruitmentApproval.findFirst({
    where: { candidateId },
    orderBy: { id: 'desc' },
    select: { id: true, revision: true, requestId: true, request: { select: { status: true } } },
  })
  if (!review) stop(`candidate ${candidateId} has no hiring review`)
  const round = await db.approvalSubmission.findFirst({
    where: { requestId: review.requestId },
    orderBy: { roundNo: 'desc' },
    select: { roundNo: true, updatedAt: true },
  })
  if (!round) stop(`review ${review.id} has no submission snapshot`)
  return { review, round }
}

const candidate = await candidatesService.getCandidate(candidateId!)
if (candidate.loiNumber || candidate.offerNumber) stop('a Letter of Intent or offer has already been sent - send the review again instead')
const { review, round } = await current(prisma)
if (review.request.status !== 'APPROVED') stop(`the hiring review is ${review.request.status}, not APPROVED`)

let snapshot: Record<string, unknown>
try {
  snapshot = (await approvalsService.featureSnapshot(review.requestId, prisma)) as Record<string, unknown>
} catch {
  stop('the review snapshot cannot be decrypted here - run this on the server, with its own key')
}
if (!snapshot || snapshot.id !== candidateId) stop('the review snapshot is not this candidate\'s')
const before = snapshot.loiTemplateId
if (typeof before !== 'number') stop('the review was sent without an LOI template (before 2026-12-13)')

const allowed = (await letterTemplatesService.listTemplatesToSend('LETTER_OF_INTENT', candidate.joiningType, candidate.company.id)).templates
const target = allowed.find((t) => t.id === templateId)
if (!target) stop(`template ${templateId} is not an active Letter of Intent template the company ${candidate.company.code} may send`)
const was = allowed.find((t) => t.id === before)

console.log(`Candidate ${candidateId} (${candidate.company.code}) - hiring review ${review.id} v${review.revision}, request ${review.requestId}, round ${round.roundNo}: APPROVED`)
console.log(`LOI template now: ${before}${was ? ` "${was.name}"` : ''}`)
console.log(`LOI template to:  ${templateId} "${target.name}"`)
if (before === templateId) {
  console.log('Already this template - nothing to do.')
  process.exit(0)
}
const problem = await offerLettersService.loiProblem(candidate, templateId!)
if (problem) stop(`the LOI cannot be written from template ${templateId} now - ${problem}`)
console.log('The LOI can be written from the new template.')

if (!apply) {
  console.log('Dry run - nothing written. Run again with --apply to change it.')
  process.exit(0)
}

await prisma.$transaction(async (tx) => {
  await serializeAuditedDecision(tx)
  // nothing moved since it was read: the same review, still approved, the same round unchanged, no letter sent
  const again = await current(tx)
  if (again.review.id !== review.id || again.review.request.status !== 'APPROVED' || again.round.roundNo !== round.roundNo ||
      again.round.updatedAt.getTime() !== round.updatedAt.getTime()) stop('the review changed while the script ran - run it again')
  const sent = await tx.candidate.findUnique({ where: { id: candidateId }, select: { loiNumber: true, offerNumber: true } })
  if (sent?.loiNumber || sent?.offerNumber) stop('a letter was sent while the script ran')
  await approvalsService.finalizeFeatureSnapshot(review.requestId, round.roundNo, { ...snapshot, loiTemplateId: templateId }, SYSTEM_ACTOR, tx)
})

const after = ((await approvalsService.featureSnapshot(review.requestId, prisma)) as { loiTemplateId?: unknown }).loiTemplateId
if (after !== templateId) stop(`after writing the snapshot reads ${String(after)} - check the review`)
console.log(`Done: review ${review.id} now sends its LOI from template ${templateId}. The approval is unchanged.`)
await prisma.$disconnect()
