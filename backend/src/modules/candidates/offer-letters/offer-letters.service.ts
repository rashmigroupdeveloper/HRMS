import { serializeAuditedDecision } from '#core/audit/capture'
import { assertCapacity } from '../approved-positions/approved-positions.service.js'
import { approvedLoiTemplate, hasRecruitmentApproval, hasOnlineLoi, requireApprovedOffer, reviewHrHeadOf, reviewLoiFor } from '../recruitment-approvals/recruitment-approvals.service.js'
import type { CurrentUser } from '#core/rpc/procedures'
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { env } from '#core/config/env'
import { prisma, SYSTEM_ACTOR, type ActorId, type EmploymentType, type Salutation } from '#core/db/prisma'
import { notSentReason, registerAfterSent, sendMail } from '#core/mail/mailer'
import { InvalidLetterImageError, validateLetterImage } from '#core/pdf/letter-images'
import { signPdf } from '#core/pdf/signature-box'
import { copyFile, deleteFile, isOldKey, readStoredFile, saveFile, type FilePlace } from '#core/storage/file-storage'
import { employeesService } from '#modules/employees'
import { letterTemplatesService } from '#modules/letter-templates'
import { companiesService } from '#modules/organization'
import { today } from '#shared/utils/dates'
import { detectFileType } from '#shared/utils/file-type'
import { ORPCError } from '@orpc/server'
import { z } from 'zod'
import * as candidatesService from '../candidates.service.js'
import * as documentsService from '../documents/documents.service.js'
import * as offerLettersRepository from './offer-letters.repository.js'
import type { acceptOnlineInput, declineOnlineInput } from './offer-letters.schema.js'

// The offer letter: written from the template HR picks when sending the offer (its wording and letterhead), frozen as a PDF, e-mailed to the candidate
// with a secret link, and answered by the candidate online (with a one-time code) - or on paper, recorded by HR with
// the signed copy.
//
// - Sending gives the offer its number (RML/OFFER/2026/0001) the first time; every send is a new revision of the
//   letter with the same number. Changing the offer terms after sending moves it back to DRAFT (candidates service).
// - The link works only for the newest letter, while the candidate is OFFERED and the offer is valid.
// - After an online or paper acceptance the same token opens the candidate's joining form (candidates.portal.*) on a
//   page of its own, APP_URL/joining-form/<token>: a one-time code signs them in. HR can send a new link
//   (newLink) while the candidate is ACCEPTED - then it is the joining-form link.
// - Only the SHA-256 of the link token and of the one-time code are stored.

// Stored as offer-letters/<company code>/<offer number>/rev-<n>/<date>_<random>.pdf
// (e.g. offer-letters/RML/RML-OFFER-2026-0001/rev-0/2026-11-13_9e8f7a6b.pdf);
// the candidate's signature and the signed copy are beside it: .../rev-0-signature/ and .../rev-0-signed/
const placeOf = (companyCode: string, offerNumber: string, revision: number): FilePlace => ({
  area: 'offer-letters',
  owner: [companyCode, offerNumber],
  what: `rev-${revision}`,
})
const CODE_MINUTES = 10
const CODE_RESEND_SECONDS = 60
// At most 5 codes in a row; the count starts again once no code was asked for during CODE_WINDOW_MINUTES (the user,
// 2026-11-20 - a candidate whose e-mails do not arrive is not blocked for good), when a code is used, or with HR's new link
const MAX_CODES_PER_LINK = 5
const CODE_WINDOW_MINUTES = 30
const MAX_WRONG_CODES = 5

const SALUTATION: Record<Salutation, string> = { MR: 'Mr.', MS: 'Ms.', MRS: 'Mrs.', DR: 'Dr.' }
const EMPLOYMENT_TYPE: Record<EmploymentType, string> = {
  PERMANENT: 'Permanent',
  CONTRACT: 'Contract',
  TRAINEE: 'Trainee',
  CONSULTANT: 'Consultant',
  APPRENTICE: 'Apprentice',
}

type Candidate = Awaited<ReturnType<typeof candidatesService.getCandidate>>
type LetterRow = NonNullable<Awaited<ReturnType<typeof offerLettersRepository.findById>>>

function conflict(message: string): never {
  throw new ORPCError('CONFLICT', { message })
}

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')
const newToken = () => randomBytes(32).toString('base64url')
const linkOf = (token: string) => `${env.APP_URL.replace(/\/$/, '')}/offer/${token}`
// the same secret token, on the candidate's joining-form page (after acceptance)
const joiningFormLinkOf = (token: string) => `${env.APP_URL.replace(/\/$/, '')}/joining-form/${token}`
const codeHash = (letterId: number, code: string) => sha256(`${letterId}:${code}`)

const fullName = (c: { firstName: string; middleName: string | null; lastName: string | null }) =>
  [c.firstName, c.middleName, c.lastName].filter(Boolean).join(' ')

// "pr*****@gmail.com" - shown on the candidate's page so they know where the code went
function maskEmail(email: string) {
  const [user = '', domain = ''] = email.split('@')
  return `${user.slice(0, 2)}${'*'.repeat(Math.max(user.length - 2, 3))}@${domain}`
}

const pdfFile = (bytes: Uint8Array, name: string) => new File([new Uint8Array(bytes)], name, { type: 'application/pdf' })
// A letter is the full offer or the Letter of Intent sent before it (2026-11-16)
type SentKind = 'OFFER_LETTER' | 'LETTER_OF_INTENT'
const isLoi = (letter: { kind: string }) => letter.kind === 'LETTER_OF_INTENT'
const LETTER_WORD: Record<SentKind, string> = { OFFER_LETTER: 'offer letter', LETTER_OF_INTENT: 'Letter of Intent' }
const wordOf = (letter: { kind: string }) => LETTER_WORD[letter.kind as SentKind] ?? 'offer letter'
// the number on the letter: the LOI's own, or the offer's
const numberOf = (letter: { kind: string }, candidate: { offerNumber: string | null; loiNumber: string | null }) =>
  (isLoi(letter) ? candidate.loiNumber : candidate.offerNumber) ?? 'offer'
// The revision of the letter among the letters of its kind (0 = the first Letter of Intent / the first full offer)
const revisionOfKind = (letter: { candidateId: number; kind: SentKind | LetterRow['kind']; revision: number }) =>
  offerLettersRepository.countEarlier(letter.candidateId, letter.kind, letter.revision)
const fileNameOf = (offerNumber: string, revision: number, kind: string = 'OFFER_LETTER', signed = false) =>
  `${kind === 'LETTER_OF_INTENT' ? 'Letter of Intent' : 'Offer letter'} ${offerNumber.replace(/\//g, '-')}${revision > 0 ? ` rev ${revision}` : ''}${signed ? ' signed' : ''}.pdf`
// The letter's PDF: the copy the candidate signed when there is one, else (or with `original`) the letter as sent
async function letterFile(letter: LetterRow, candidate: Candidate, original = false) {
  const signedKey = original ? null : letter.signedStorageKey
  return pdfFile(await readStoredFile(signedKey ?? letter.storageKey), fileNameOf(numberOf(letter, candidate), await revisionOfKind(letter), letter.kind, signedKey !== null))
}

// --- Writing the letter ---

// The letter PDF of this candidate - the full offer, or the Letter of Intent - with this number
async function writeOfferLetter(candidate: Candidate, offerNumber: string, templateId: number, kind: SentKind = 'OFFER_LETTER') {
  const { money, noticeInWords, durationInWords, letterDate, ctcTable, stagePayTable } = letterTemplatesService
  const currency = candidate.ctcCurrency
  const name = fullName(candidate)
  const salutation = candidate.salutation ? SALUTATION[candidate.salutation] : undefined
  const totalCtc = candidate.annualCtc + (candidate.performancePayAnnual ?? 0)
  // Employment stages (2026-12-12): the offer's own salary is the first stage's - a trainee's training pay, else the
  // probation pay; the later stages' planned pay as the offer has it (a field a template uses but the offer lacks stops the
  // letter with "The letter needs: ...")
  const trainee = candidate.employmentType === 'TRAINEE' && candidate.trainingMonths !== null
  const own = { annualCtc: candidate.annualCtc, lines: candidate.salaryLines, performancePayAnnual: candidate.performancePayAnnual }
  const probation = trainee ? (candidate.stagePays.find((s) => s.stage === 'PROBATION') ?? null) : own
  const confirmed = candidate.stagePays.find((s) => s.stage === 'CONFIRMED') ?? null
  const perMonth = (annual: number) => money(annual / 12, currency)
  const stageRows = [
    ...(trainee ? [{ label: 'Training', months: candidate.trainingMonths, monthly: candidate.annualCtc / 12, annual: candidate.annualCtc }] : []),
    ...(probation ? [{ label: 'Probation', months: candidate.probationMonths, monthly: probation.annualCtc / 12, annual: probation.annualCtc }] : []),
    ...(confirmed ? [{ label: 'After confirmation', months: null, monthly: confirmed.annualCtc / 12, annual: confirmed.annualCtc }] : []),
  ]
  return letterTemplatesService.writeLetter({
    templateId,
    companyId: candidate.company.id,
    kind,
    title: `${kind === 'LETTER_OF_INTENT' ? 'Letter of Intent' : 'Offer letter'} ${offerNumber}`,
    values: {
      offer_number: offerNumber,
      loi_number: offerNumber,
      letter_date: letterDate(today()),
      salutation,
      name,
      first_name: candidate.firstName,
      address: candidate.address,
      email: candidate.personalEmail,
      mobile: candidate.mobile,
      company: candidate.company.name,
      designation: candidate.designation.name,
      // the candidate's position (2026-12-18), else - a candidate from before - the approved vacancy's (HR's LOIs, 2026-12-14)
      position: (candidate.position ?? candidate.approvedPosition?.position)?.name,
      department: candidate.department?.name,
      grade: candidate.grade?.name,
      location: candidate.workLocation?.name,
      employment_type: EMPLOYMENT_TYPE[candidate.employmentType],
      joining_date: letterDate(candidate.proposedJoiningDate),
      valid_until: letterDate(candidate.offerValidUntil),
      contract_end_date: letterDate(candidate.contractEndDate),
      contract_duration: durationInWords(candidate.proposedJoiningDate, candidate.contractEndDate),
      probation_months: candidate.probationMonths?.toString(),
      notice_probation: noticeInWords(candidate.noticeMonthsProbation),
      notice_confirmed: noticeInWords(candidate.noticeMonthsConfirmed),
      annual_ctc: money(candidate.annualCtc, currency),
      monthly_ctc: money(candidate.annualCtc / 12, currency),
      performance_pay: candidate.performancePayAnnual ? money(candidate.performancePayAnnual, currency) : undefined,
      total_ctc: money(totalCtc, currency),
      training_months: trainee ? candidate.trainingMonths!.toString() : undefined,
      notice_training: trainee ? noticeInWords(candidate.noticeMonthsTraining) : undefined,
      training_monthly_ctc: trainee ? perMonth(candidate.annualCtc) : undefined,
      training_annual_ctc: trainee ? money(candidate.annualCtc, currency) : undefined,
      probation_monthly_ctc: probation ? perMonth(probation.annualCtc) : undefined,
      probation_annual_ctc: probation ? money(probation.annualCtc, currency) : undefined,
      confirmed_monthly_ctc: confirmed ? perMonth(confirmed.annualCtc) : undefined,
      confirmed_annual_ctc: confirmed ? money(confirmed.annualCtc, currency) : undefined,
      // HR's percentage LOIs: "X% of your approved Fixed CTC during probation" - worked out, never stored
      probation_pay_percent: probation && confirmed && confirmed.annualCtc > 0 ? String(Math.round((probation.annualCtc / confirmed.annualCtc) * 10000) / 100) : undefined,
      probation_withheld_percent: probation && confirmed && confirmed.annualCtc > 0 ? String(Math.round((1 - probation.annualCtc / confirmed.annualCtc) * 10000) / 100) : undefined,
    },
    blocks: {
      ...(candidate.salaryLines.length && {
        ctc_table: ctcTable({
          name: [salutation, name].filter(Boolean).join(' '),
          designation: candidate.designation.name,
          currency,
          lines: candidate.salaryLines.map((l) => ({ name: l.salaryComponent.name, kind: l.salaryComponent.kind, monthlyAmount: l.monthlyAmount })),
          annualCtc: candidate.annualCtc,
          performancePayAnnual: candidate.performancePayAnnual,
        }),
      }),
      // the pay of each stage the offer covers, and the confirmed pay's breakup (2026-12-12)
      ...(stageRows.length > 1 && { stage_pay_table: stagePayTable(currency, stageRows) }),
      ...(confirmed?.lines.length && {
        confirmed_ctc_table: ctcTable({
          name: [salutation, name].filter(Boolean).join(' '),
          designation: candidate.designation.name,
          currency,
          lines: confirmed.lines.map((l) => ({ name: l.salaryComponent.name, kind: l.salaryComponent.kind, monthlyAmount: l.monthlyAmount })),
          annualCtc: confirmed.annualCtc,
          performancePayAnnual: confirmed.performancePayAnnual,
        }),
      }),
    },
  })
}

// The offer letter templates HR can pick for this offer, and the one to pre-select (a ready one for its joining type)
export async function listTemplatesForOffer(candidateId: number, kind: SentKind | 'APPOINTMENT_LETTER' = 'OFFER_LETTER', viewer: CurrentUser) {
  const candidate = await candidatesService.getCandidateFor(viewer, candidateId)
  const found = await letterTemplatesService.listTemplatesToSend(kind, candidate.joiningType, candidate.company.id)
  const list = kind === 'APPOINTMENT_LETTER' ? { ...found, suggestedId: appointmentGuess(candidate, found.templates) ?? found.suggestedId } : found
  // the LOI the approved hiring review was sent with - the only one it may be sent from (2026-12-13)
  const approvedTemplateId = kind === 'LETTER_OF_INTENT' ? await approvedLoiTemplate(candidate) : null
  // a Letter of Intent only before the full offer: from a draft whose LOI was not accepted yet
  return { ...list, approvedTemplateId, canSendLoi: candidate.status === 'DRAFT' && !candidate.loiAcceptedAt && !candidate.offerNumber }
}

// The appointment letter to pre-select in Complete joining (the user, 2026-12-14 - HR picks; a company may have several):
// a guess from the offer, by the template's name - a trainee's -> a trainee letter, an offer whose confirmed pay is above
// its own -> a percentage letter, else a full one - among the ready ones for the joining type first
const NOT_FULL = /trainee|intern|\bDET\b|\bITI\b|\bGET\b|percentage/i
function appointmentGuess(c: Candidate, templates: { id: number; name: string; ready: boolean; joiningType: string | null }[]) {
  const ready = templates.filter((t) => t.ready).sort((a, b) => Number(b.joiningType === c.joiningType) - Number(a.joiningType === c.joiningType))
  const confirmed = c.stagePays.find((s) => s.stage === 'CONFIRMED')
  const trainee = c.employmentType === 'TRAINEE'
  const percentage = !trainee && !!confirmed && confirmed.annualCtc > c.annualCtc
  const pick = trainee ? ready.find((t) => /trainee|intern|\bDET\b|\bITI\b|\bGET\b/i.test(t.name))
    : percentage ? ready.find((t) => /percentage/i.test(t.name))
    : (ready.find((t) => /full/i.test(t.name) && !NOT_FULL.test(t.name)) ?? ready.find((t) => !NOT_FULL.test(t.name)))
  return pick?.id ?? null
}

// The kind of letter a template writes (only the full offer and the Letter of Intent are sent to candidates)
async function sentKindOf(templateId: number): Promise<SentKind> {
  const { kind } = await letterTemplatesService.getTemplate(templateId)
  if (kind !== 'OFFER_LETTER' && kind !== 'LETTER_OF_INTENT') throw new ORPCError('BAD_REQUEST', { message: 'Pick an offer letter or Letter of Intent template' })
  return kind
}

// The letter as it would be sent now from template `templateId` (the number is filled in when it is sent).
// BAD_REQUEST lists what is missing.
export async function previewOfferLetter(candidateId: number, templateId: number, viewer: CurrentUser) {
  const candidate = await candidatesService.getCandidateFor(viewer, candidateId)
  const kind = await sentKindOf(templateId)
  const number = (kind === 'LETTER_OF_INTENT' ? candidate.loiNumber : candidate.offerNumber) ?? '(given when sent)'
  const pdf = await writeOfferLetter(candidate, number, templateId, kind)
  return pdfFile(pdf, `${kind === 'LETTER_OF_INTENT' ? 'Letter of Intent' : 'Offer letter'} preview.pdf`)
}

// The LOI a hiring review was sent with, as it would be sent now (the user, 2026-12-13: everyone who sees the review may
// open it - its Annexure shows the pay). NOT_FOUND outside the review.
export async function previewReviewLoi(requestId: number, viewer: CurrentUser) {
  const { candidateId, templateId } = await reviewLoiFor(viewer, requestId)
  const candidate = await candidatesService.getCandidate(candidateId)
  const pdf = await writeOfferLetter(candidate, candidate.loiNumber ?? '(given when sent)', templateId, 'LETTER_OF_INTENT')
  return pdfFile(pdf, 'Letter of Intent preview.pdf')
}

// Sending a hiring review (the user, 2026-12-22): its LOI is written once as a test, as it would be sent now, so a field
// the template prints but the offer lacks ("The letter needs: ...") or a template without its letterhead refuses the
// review - before an approver opens it and finds it cannot be made. Nothing is kept.
export async function assertLoiWritable(candidate: Candidate, templateId: number) {
  const problem = await loiProblem(candidate, templateId)
  if (problem) throw new ORPCError('BAD_REQUEST', { message: `The Letter of Intent cannot be made - ${problem}` })
}
// Why this candidate's LOI cannot be written from this template now ("The letter needs: ..."), or null when it can
export async function loiProblem(candidate: Candidate, templateId: number) {
  try {
    await writeOfferLetter(candidate, candidate.loiNumber ?? '(given when sent)', templateId, 'LETTER_OF_INTENT')
    return null
  } catch (error) {
    if (error instanceof ORPCError && error.code === 'BAD_REQUEST') return error.message
    throw error
  }
}

// --- E-mails ---

// E-mails the letter and the link. Never fails the step it belongs to: the offer is already sent - on a mail error
// HR sees the message and can share the link or send a new one. When the server has no mail server set up
// (SMTP_HOST), the e-mail is only saved to the outbox: HR is told it was not sent, and it is not recorded as e-mailed.
// `cc`: the colleagues HR copied (the user, 2026-12-22) - they get the same e-mail, the letter and its pay included, and
// are kept on the letter once it is delivered (2026-12-23, below).
// The letter's "e-mailed" time and the colleagues copied are recorded when the mail server accepts the e-mail - on this
// try, or on a later one by the worker when the mail server was away (OFFER_LETTER_EMAILED, the user 2026-12-23).
async function emailLetter(candidate: Candidate, letter: LetterRow, offerNumber: string, token: string, pdf: Uint8Array, actorId: ActorId, cc: Copied[] = []) {
  if (!candidate.personalEmail) return { emailedTo: null, emailError: null }
  const copies = [...new Set(cc.map((c) => c.email))].filter((email) => email !== candidate.personalEmail)
  const salutation = candidate.salutation ? `${SALUTATION[candidate.salutation]} ` : ''
  const rev = await revisionOfKind(letter)
  let result: Awaited<ReturnType<typeof sendMail>>
  try {
    result = await sendMail({
      kind: 'CANDIDATE_LETTER',
      afterSent: {
        action: LETTER_EMAILED,
        data: { letterId: letter.id, linkTokenHash: sha256(token), actorId, copiedIds: [...new Set(cc.map((c) => c.id))] } satisfies LetterEmailed,
      },
      to: candidate.personalEmail,
      ...(copies.length && { cc: copies }),
      subject: `${isLoi(letter) ? 'Letter of Intent' : 'Offer letter'} from ${candidate.company.name}`,
      text: [
        `Dear ${salutation}${fullName(candidate)},`,
        '',
        `Please find attached our ${wordOf(letter)} (${offerNumber}) for the position of ${candidate.designation.name} at ${candidate.company.name}.` +
          (rev > 0 ? ' It replaces the letter sent to you earlier.' : ''),
        // never promise the candidate an offer letter next (the user, 2026-12-13) - only that we go on
        ...(isLoi(letter) ? ['', 'Once you accept it, we will proceed with the next steps.'] : []),
        '',
        `To accept or decline ${isLoi(letter) ? 'it' : 'the offer'}, open this link:`,
        linkOf(token),
        '',
        `The offer is valid until ${letterTemplatesService.letterDate(candidate.offerValidUntil)}. For any question, reply to this e-mail.`,
        '',
        'Regards,',
        `HR - ${candidate.company.name}`,
      ].join('\n'),
      attachments: [{ filename: fileNameOf(offerNumber, rev, letter.kind), content: Buffer.from(pdf), contentType: 'application/pdf' }],
    })
  } catch (error) {
    // the mailer's message is plain words for HR (2026-12-14); the server's own text is in the log
    return { emailedTo: null, emailError: `The e-mail could not be sent: ${(error as Error).message}` }
  }
  // not sent - no mail server, this kind of e-mail switched off, or the address on the "never e-mail" list (2026-12-22)
  if (result !== 'SENT') return { emailedTo: null, emailError: notSentReason(result) }
  return { emailedTo: candidate.personalEmail, emailError: null }
}

type Copied = { id: number; employeeCode: string; name: string; email: string }

// The colleagues to copy on the letter's e-mail, by code: still employed, with an e-mail address on record (work, else
// personal). Refused by name otherwise - the letter is never sent with a copy that cannot go out.
// Not limited by data access: HR chooses whom to tell, as an employee does on their own request (section 8, item 9).
async function copiedColleagues(codes: string[] | undefined): Promise<Copied[]> {
  const unique = [...new Set((codes ?? []).map((c) => c.trim().toUpperCase()))]
  if (!unique.length) return []
  const ids = await employeesService.mapCodesToIds(unique)
  const unknown = unique.filter((code) => !ids.has(code))
  if (unknown.length) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${unknown.join(', ')}` })
  const contacts = (await employeesService.listMailContacts([...ids.values()])).filter((c) => c.status === 'ACTIVE' || c.status === 'ON_NOTICE')
  const missing = unique.filter((code) => !contacts.some((c) => c.employeeCode === code))
  if (missing.length) {
    throw new ORPCError('BAD_REQUEST', { message: `${missing.join(', ')} cannot be copied - no e-mail address on record, or no longer employed` })
  }
  return unique.map((code) => contacts.find((c) => c.employeeCode === code)!).map(({ id, employeeCode, name, email }) => ({ id, employeeCode, name, email }))
}

// Recording the letter's e-mail once it is delivered (the user, 2026-12-23): its "e-mailed" time and who was copied -
// they are copied on the e-mail telling HR of the candidate's online answer (emailHrAnswer). The colleagues of this
// e-mail replace the letter's earlier list (a new link with colleagues copied); nobody copied leaves it. An e-mail
// delivered late whose link a newer one replaced (newLink) records nothing: the newer e-mail's record stands.
const LETTER_EMAILED = 'OFFER_LETTER_EMAILED'
const letterEmailed = z.object({
  letterId: z.number().int(),
  linkTokenHash: z.string().length(64),
  actorId: z.number().int().min(0),
  copiedIds: z.array(z.number().int()),
})
type LetterEmailed = z.infer<typeof letterEmailed>
registerAfterSent(LETTER_EMAILED, async (data, db) => {
  const note = letterEmailed.parse(data)
  const letter = await offerLettersRepository.findByTokenHash(note.linkTokenHash, db)
  if (letter?.id !== note.letterId) return
  await offerLettersRepository.update(letter.id, { emailedAt: new Date(), emailedById: note.actorId }, note.actorId, db)
  if (note.copiedIds.length) await offerLettersRepository.replaceCcs(letter.id, note.copiedIds, note.actorId, db)
})

// --- HR: sending and the letters of an offer ---

// DRAFT -> OFFERED: writes the letter (a new revision), stores it, gives the offer its number the first time, and
// e-mails the letter with the candidate's link. Returns the link once - only its hash is kept.
// `cc`: employee codes of colleagues to copy on the e-mail (the user, 2026-12-22); kept on the letter once it is delivered,
// so they are copied on the candidate's online answer too (2026-12-23).
export async function sendOffer(candidateId: number, templateId: number, viewer: CurrentUser, cc?: string[]) {
  const actorId = viewer.employeeId
  const kind = await sentKindOf(templateId)
  const copied = await copiedColleagues(cc)
  const token = newToken()
  let storageKey: string | undefined
  let result
  try {
    result = await prisma.$transaction(
      async (tx) => {
        await serializeAuditedDecision(tx)
        const candidate = await candidatesService.getCandidateFor(viewer, candidateId, 'WRITE', tx)
        candidatesService.assertCanSend(candidate, kind)
        await requireApprovedOffer(candidate, tx)
        // the LOI goes out from the template its hiring review was approved with (the user, 2026-12-13)
        if (kind === 'LETTER_OF_INTENT') {
          const approvedTemplateId = await approvedLoiTemplate(candidate, tx)
          if (approvedTemplateId !== null && approvedTemplateId !== templateId) {
            conflict('This LOI was approved with another template - send that one, or send the hiring review again to use another.')
          }
        }
        await assertCapacity(candidate.approvedPositionId, candidate.id, tx)
        // compulsory for an LOI (the user, 2026-12-18); letters already issued before the rule go on as they are
        if (kind === 'LETTER_OF_INTENT' && (!candidate.workLocation || !candidate.position)) {
          conflict('Set the candidate’s work location and position, then send the hiring review again before sending the LOI.')
        }
        if (!candidate.personalEmail) conflict('A candidate email is required for online acceptance.')
        if (kind === 'OFFER_LETTER' && !(await hasOnlineLoi(candidate, tx))) {
          conflict('The candidate must accept the Letter of Intent online before HR can send the formal offer.')
        }
        // the LOI and the full offer each have their own number, given the first time
        let offerNumber = kind === 'LETTER_OF_INTENT' ? candidate.loiNumber : candidate.offerNumber
        if (!offerNumber) {
          const company = await companiesService.getCompany(candidate.company.id, tx)
          offerNumber = await letterTemplatesService.nextLetterNumber(company, kind, actorId, tx)
        }
        const pdf = new Uint8Array(await writeOfferLetter(candidate, offerNumber, templateId, kind))
        const latest = await offerLettersRepository.findLatest(candidateId, tx)
        const revision = latest ? latest.revision + 1 : 0
        storageKey = await saveFile(placeOf(candidate.company.code, offerNumber, revision), 'application/pdf', pdf)
        const letter = await offerLettersRepository.create(
          {
            candidateId,
            revision,
            kind,
            letterTemplateId: templateId,
            storageKey,
            sha256: sha256(pdf),
            sentAt: new Date(),
            sentById: actorId,
            linkTokenHash: sha256(token),
          },
          actorId,
          tx,
        )
        const updated =
          kind === 'LETTER_OF_INTENT'
            ? await candidatesService.recordLoiSent(candidateId, offerNumber, actorId, tx)
            : await candidatesService.recordOfferSent(candidateId, offerNumber, actorId, tx)
        return { letter, updated, pdf, offerNumber }
      },
      // writing the PDF takes a moment
      { timeout: 30_000 },
    )
  } catch (error) {
    // the letter's row rolled back -> no orphan file. Only here: once saved, the row points at the file, so a step
    // failing after it never deletes it (2026-11-23, the review)
    if (storageKey) await deleteFile(storageKey).catch(() => undefined)
    throw error
  }
  const email = await emailLetter(result.updated, result.letter, result.offerNumber, token, result.pdf, actorId, copied)
  // who was copied - only when the e-mail went out
  const ccNames = email.emailedTo ? copied.map(({ employeeCode, name }) => ({ employeeCode, name })) : []
  return { candidate: await candidatesService.toCandidateDetails(result.updated), link: linkOf(token), ...email, cc: ccNames }
}

// Gives letters stored before the readable names (offer-letters/<uuid>) their readable name. For
// scripts/rename-stored-files.ts; returns how many were renamed.
export async function renameOldFiles(actorId: ActorId) {
  let renamed = 0
  for (const row of await offerLettersRepository.listStorageKeys()) {
    if (!isOldKey(row.storageKey)) continue
    const place = placeOf(row.candidate.company.code, row.candidate.offerNumber ?? 'no-number', row.revision)
    const storageKey = await copyFile(row.storageKey, place, { type: 'application/pdf', storedOn: row.createdAt })
    try {
      await offerLettersRepository.update(row.id, { storageKey }, actorId)
    } catch (error) {
      await deleteFile(storageKey)
      throw error
    }
    await deleteFile(row.storageKey)
    renamed++
  }
  return renamed
}

// A new link for the newest letter (the old link stops working), e-mailed again. Also gives the candidate fresh
// one-time codes. While the offer is open; after acceptance (ACCEPTED) it is the link to the joining-form page.
// `cc`: colleagues copied on the letter's e-mail, as when it was first sent (the user, 2026-12-22) - the letter only,
// never the joining-form link. Once it is delivered they replace the letter's kept list (2026-12-23); none leaves it.
export async function newLink(candidateId: number, viewer: CurrentUser, cc?: string[]) {
  const actorId = viewer.employeeId
  const initial = await candidatesService.getCandidateFor(viewer, candidateId, 'WRITE')
  if (initial.status === 'ACCEPTED') {
    if (cc?.length) throw new ORPCError('BAD_REQUEST', { message: 'Colleagues can be copied only on the Letter of Intent or offer e-mail, not on the joining-form link' })
    return sendPortalLink(candidateId, actorId)
  }
  const copied = await copiedColleagues(cc)
  const token = newToken()
  const { candidate, updated } = await prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const candidate = await candidatesService.getCandidateFor(viewer, candidateId, 'WRITE', tx)
    candidatesService.assertCanAnswer(candidate)
    // Keep links for already-issued legacy offers working, but never resend an invalidated reviewed version.
    if (await hasRecruitmentApproval(candidateId, tx)) await requireApprovedOffer(candidate, tx)
    const letter = await offerLettersRepository.findLatest(candidateId, tx)
    if (!letter) conflict('This offer has no letter yet - send the offer first')
    const updated = await offerLettersRepository.update(letter.id,
      { linkTokenHash: sha256(token), otpHash: null, otpValidUntil: null, otpFailedAttempts: 0, otpSentCount: 0, otpSentAt: null, otpSentById: null }, actorId, tx)
    return { candidate, updated }
  })
  const pdf = new Uint8Array(await readStoredFile(updated.storageKey))
  const email = await emailLetter(candidate, updated, numberOf(updated, candidate), token, pdf, actorId, copied)
  // who was copied - only when the e-mail went out
  const ccNames = email.emailedTo ? copied.map(({ employeeCode, name }) => ({ employeeCode, name })) : []
  return { link: linkOf(token), ...email, cc: ccNames }
}

// Straight to the joining form, without a formal offer (the user, 2026-12-13 - the offer letter is optional): once the
// candidate accepted the Letter of Intent online and while no offer was sent, HR may skip the offer - with the same checks
// as sending it (the approved terms, the LOI accepted online, an e-mail address); the candidate becomes ACCEPTED and the
// joining form link is e-mailed at once (from the Letter of Intent's link, the newest letter)
export async function skipOffer(candidateId: number, viewer: CurrentUser) {
  const actorId = viewer.employeeId
  await prisma.$transaction(async (tx) => {
    await serializeAuditedDecision(tx)
    const candidate = await candidatesService.getCandidateFor(viewer, candidateId, 'WRITE', tx)
    if (candidate.status !== 'LOI_ACCEPTED') conflict(`The formal offer can be skipped only once the Letter of Intent is accepted; this candidate is ${candidate.status}`)
    if (candidate.offerNumber) conflict('A formal offer was already sent - continue with the offer')
    await requireApprovedOffer(candidate, tx)
    if (!candidate.personalEmail) conflict('A candidate email is required - the joining form link goes there.')
    if (!(await hasOnlineLoi(candidate, tx))) conflict('The candidate must accept the Letter of Intent online before the joining form is sent.')
    await candidatesService.recordOfferSkipped(candidateId, actorId, tx)
  })
  return sendPortalLink(candidateId, actorId)
}

// After acceptance: a new link to the candidate's joining form (the old one stops working), e-mailed to them -
// with HR's reason when the form was sent back. HR sees whether the e-mail went out, as for the offer e-mail.
export async function sendPortalLink(candidateId: number, actorId: ActorId, sentBackReason?: string) {
  const candidate = await candidatesService.getCandidate(candidateId)
  if (candidate.status !== 'ACCEPTED') conflict(`The joining form link is only for an accepted offer; this candidate is ${candidate.status}`)
  const letter = await offerLettersRepository.findLatest(candidateId)
  if (!letter) conflict('This offer has no letter yet - send the offer first')
  const token = newToken()
  await prisma.$transaction(async (tx) => {
    await offerLettersRepository.update(
      letter.id,
      { linkTokenHash: sha256(token), otpHash: null, otpValidUntil: null, otpFailedAttempts: 0, otpSentCount: 0, otpSentAt: null, otpSentById: null },
      actorId,
      tx,
    )
    // an offer whose joining form waits for HR (joiningFormOnAcceptance false) opens it now
    await candidatesService.recordJoiningFormOpened(candidateId, actorId, tx)
    // whoever is signed in with the old link is signed out (2026-11-23: a forwarded link's session stayed open)
    await candidatesService.endPortalSessions(candidateId, tx)
  })
  if (!candidate.personalEmail) return { link: joiningFormLinkOf(token), emailedTo: null, emailError: null }
  const salutation = candidate.salutation ? `${SALUTATION[candidate.salutation]} ` : ''
  let result: Awaited<ReturnType<typeof sendMail>>
  try {
    result = await sendMail({
      kind: 'CANDIDATE_JOINING_FORM',
      to: candidate.personalEmail,
      subject: sentBackReason ? `Please update your joining form - ${candidate.company.name}` : `Your joining form - ${candidate.company.name}`,
      text: [
        `Dear ${salutation}${fullName(candidate)},`,
        '',
        ...(sentBackReason
          ? ['HR has looked at your joining form and asks you to change the following:', '', sentBackReason, '', 'Please make the changes and submit the form again:']
          : ['Please fill in your joining form and upload your documents here:']),
        joiningFormLinkOf(token),
        '',
        'This link replaces any link sent to you earlier. You will get a one-time code by e-mail to open it.',
        '',
        'Regards,',
        `HR - ${candidate.company.name}`,
      ].join('\n'),
    })
  } catch (error) {
    // plain words for HR (the mailer, 2026-12-14); the server's own text is in the log
    return { link: joiningFormLinkOf(token), emailedTo: null, emailError: `The e-mail could not be sent: ${(error as Error).message}` }
  }
  if (result !== 'SENT') return { link: joiningFormLinkOf(token), emailedTo: null, emailError: notSentReason(result) }
  return { link: joiningFormLinkOf(token), emailedTo: candidate.personalEmail, emailError: null }
}

// Every letter sent for this offer, newest first, with the candidate's online answer and its proof
export async function listOfferLetters(candidateId: number, viewer: CurrentUser) {
  await candidatesService.getCandidateFor(viewer, candidateId)
  const rows = await offerLettersRepository.listByCandidate(candidateId)
  const person = await employeesService.lookupPeople(rows.flatMap((r) => [r.sentById, r.emailedById]))
  return rows.map((r, i) => ({
    id: r.id,
    revision: r.revision,
    // the full offer or the Letter of Intent (2026-11-16)
    kind: r.kind,
    // the template it was written from
    template: r.letterTemplate,
    // the newest letter - the only one the candidate can still answer
    isCurrent: i === 0,
    sha256: r.sha256,
    sentAt: r.sentAt,
    sentBy: person(r.sentById),
    emailedAt: r.emailedAt,
    emailedBy: person(r.emailedById),
    response: r.response,
    respondedAt: r.respondedAt,
    responseName: r.responseName,
    responseIp: r.responseIp,
    responseUserAgent: r.responseUserAgent,
    declineReason: r.declineReason,
    // the candidate signed it online: `download` gives that copy, and this is its fingerprint
    signed: r.signedStorageKey !== null,
    signedSha256: r.signedSha256,
  }))
}

async function getLetter(id: number) {
  const letter = await offerLettersRepository.findById(id)
  if (!letter) throw new ORPCError('NOT_FOUND', { message: `No offer letter found with id ${id}` })
  return letter
}

// One sent letter: the copy the candidate signed when there is one (the user, 2026-12-23), or (`original`) exactly as sent
export async function downloadOfferLetter(id: number, viewer: CurrentUser, original = false) {
  const letter = await getLetter(id)
  const candidate = await candidatesService.getCandidateFor(viewer, letter.candidateId)
  return letterFile(letter, candidate, original)
}

// OFFERED -> ACCEPTED on paper: HR first uploads the signed copy (document SIGNED_OFFER_LETTER) as proof.
export async function acceptOnPaper(candidateId: number, viewer: CurrentUser) {
  const actorId = viewer.employeeId
  const candidate = await candidatesService.getCandidateFor(viewer, candidateId, 'WRITE')
  if (await hasRecruitmentApproval(candidateId))
    conflict('The candidate must accept this letter online. HR cannot record acceptance on their behalf.')
  candidatesService.assertCanAnswer(candidate)
  // the newest letter says what was accepted: the Letter of Intent (the full offer follows) or the offer; its signed
  // copy is uploaded after it was sent (a signed Letter of Intent does not accept the full offer)
  const latest = await offerLettersRepository.findLatest(candidateId)
  if (!(await documentsService.hasDocument(candidateId, 'SIGNED_OFFER_LETTER', latest?.sentAt))) {
    throw new ORPCError('BAD_REQUEST', { message: 'Upload the signed letter first (document "Signed offer letter")' })
  }
  const accepted = latest && isLoi(latest) ? await candidatesService.recordLoiAccepted(candidateId, actorId) : await candidatesService.recordOfferAccepted(candidateId, actorId)
  return candidatesService.toCandidateDetails(accepted)
}

// --- The candidate's page (public): everything goes through the secret link ---

type LinkState = 'OPEN' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'REPLACED' | 'CLOSED'

async function findByToken(token: string) {
  const letter = await offerLettersRepository.findByTokenHash(sha256(token))
  if (!letter) throw new ORPCError('NOT_FOUND', { message: 'This link is not valid. Ask HR for a new one.' })
  const candidate = await candidatesService.getCandidate(letter.candidateId)
  const latest = await offerLettersRepository.findLatest(letter.candidateId)
  let state: LinkState = 'OPEN'
  // an accepted letter whose offer was closed afterwards (withdrawn, backed out, no-show...) is closed, not accepted
  // (2026-11-23, the review: a withdrawn candidate still saw "accepted")
  if (letter.response === 'ACCEPTED' && candidatesService.isClosed(candidate.status)) state = 'CLOSED'
  else if (letter.response) state = letter.response
  // a newer letter was sent, or HR is preparing one (the offer went back to draft)
  else if (letter.id !== latest?.id || candidate.status === 'DRAFT') state = 'REPLACED'
  // accepted on paper (HR recorded it with the signed copy): the link opens the joining form like an online acceptance
  else if (candidate.status === 'ACCEPTED') state = 'ACCEPTED'
  // a Letter of Intent accepted on paper (the full offer is still to come)
  else if (isLoi(letter) && candidate.status === 'LOI_ACCEPTED') state = 'ACCEPTED'
  else if (candidate.status !== 'OFFERED') state = 'CLOSED'
  else if (candidate.offerValidUntil && candidate.offerValidUntil < today()) state = 'EXPIRED'
  // only the newest letter's link opens the joining form (2026-11-23: an accepted Letter of Intent's link kept opening it,
  // and HR's "new link" could not stop it)
  return { letter, candidate, state, isLatest: letter.id === latest?.id }
}

function assertOpen(state: LinkState) {
  const message: Record<Exclude<LinkState, 'OPEN'>, string> = {
    ACCEPTED: 'You have already accepted this letter.',
    DECLINED: 'You have already declined this offer.',
    EXPIRED: 'This offer has expired. Please contact HR.',
    REPLACED: 'This letter has been replaced by a newer one. Please use the link in the latest e-mail.',
    CLOSED: 'This offer is no longer open. Please contact HR.',
  }
  if (state !== 'OPEN') conflict(message[state])
}

// What the candidate's page shows
export async function viewByToken(token: string) {
  const { letter, candidate, state, isLatest } = await findByToken(token)
  return {
    state,
    // the full offer or the Letter of Intent (2026-11-16), and the number on it
    kind: letter.kind as SentKind,
    offerNumber: numberOf(letter, candidate),
    // among the letters of its kind
    revision: await revisionOfKind(letter),
    sentAt: letter.sentAt,
    name: [candidate.salutation ? SALUTATION[candidate.salutation] : null, fullName(candidate)].filter(Boolean).join(' '),
    // what the candidate must type to accept
    fullName: fullName(candidate),
    company: candidate.company.name,
    designation: candidate.designation.name,
    joiningDate: candidate.proposedJoiningDate,
    validUntil: candidate.offerValidUntil,
    // where the one-time code goes; none = the offer can only be answered on paper / through HR
    codeEmail: candidate.personalEmail ? maskEmail(candidate.personalEmail) : null,
    respondedAt: letter.respondedAt,
    // the letter `download` gives has their signature on it
    signed: letter.signedStorageKey !== null,
    // accepted and not joined yet: the link opens the candidate's joining form (candidates.portal.*)
    joiningFormOpen: isPortalOpen(state, candidate, isLatest),
    // after accepting the offer, what the page tells the candidate (it shows no joining-form button - 2026-11-20):
    // EMAILED = the link to the joining form was e-mailed to them; FROM_HR = HR will send it
    joiningFormNext: state === 'ACCEPTED' && candidate.status === 'ACCEPTED' ? (candidate.joiningFormOpenedAt ? ('EMAILED' as const) : ('FROM_HR' as const)) : null,
  }
}

export async function downloadByToken(token: string) {
  const { letter, candidate } = await findByToken(token)
  return letterFile(letter, candidate)
}

// E-mails a 6-digit code (valid 10 minutes) to the candidate's address; a new one at most every 60 seconds and
// at most 5 in a row (again after 30 minutes without a code). The candidate does not wait for the mail server: the code is saved, the e-mail is started in
// the background and the answer is "sent" at once. A failed e-mail is only logged on the server - the candidate
// asks for a new code after a minute (unlike HR's offer e-mail, where HR is told whether it went out).
// After acceptance the same code signs the candidate in to their joining form, and signs the submitted form.
export async function sendCode(token: string) {
  const { letter, candidate, state, isLatest } = await findByToken(token)
  const forJoiningForm = isPortalOpen(state, candidate, isLatest)
  if (!forJoiningForm) assertOpen(state)
  if (!candidate.personalEmail) conflict('There is no e-mail address for you on this offer. Please contact HR.')
  if (letter.otpSentAt && Date.now() - letter.otpSentAt.getTime() < CODE_RESEND_SECONDS * 1000) {
    conflict('A code was sent less than a minute ago. Please wait a moment before asking for another.')
  }
  // the count of codes in a row: it starts again after CODE_WINDOW_MINUTES without a code
  const windowEnds = letter.otpSentAt ? letter.otpSentAt.getTime() + CODE_WINDOW_MINUTES * 60_000 : 0
  const sentInRow = windowEnds > Date.now() ? letter.otpSentCount : 0
  if (sentInRow >= MAX_CODES_PER_LINK) {
    const minutes = Math.ceil((windowEnds - Date.now()) / 60_000)
    conflict(`Too many codes were asked for. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}, or ask HR for a new link.`)
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const now = new Date()
  await offerLettersRepository.update(
    letter.id,
    {
      otpHash: codeHash(letter.id, code),
      otpValidUntil: new Date(now.getTime() + CODE_MINUTES * 60_000),
      otpFailedAttempts: 0,
      otpSentCount: sentInRow + 1,
      otpSentAt: now,
      otpSentById: SYSTEM_ACTOR,
    },
    SYSTEM_ACTOR,
  )
  void sendMail({
    kind: 'CANDIDATE_CODE',
    to: candidate.personalEmail,
    // the letter as sent - a Letter of Intent is not called an offer (2026-12-13)
    subject: forJoiningForm ? `Your code for your joining form - ${candidate.company.name}` : `Your code to answer the ${isLoi(letter) ? 'Letter of Intent' : 'offer'} from ${candidate.company.name}`,
    text: [
      `Your one-time code is ${code}`,
      '',
      `It is valid for ${CODE_MINUTES} minutes. If you did not ask for it, you can ignore this e-mail.`,
    ].join('\n'),
  }).catch((error: unknown) => console.error(`[mail] the one-time code e-mail for offer letter ${letter.id} failed:`, error))
  return { sentTo: maskEmail(candidate.personalEmail), validMinutes: CODE_MINUTES }
}

// Checks the code; a wrong one counts, and after 5 wrong tries the code stops working (ask for a new one)
async function checkCode(letter: LetterRow, code: string) {
  if (!letter.otpHash || !letter.otpValidUntil || letter.otpValidUntil < new Date()) {
    throw new ORPCError('BAD_REQUEST', { message: 'The code has expired or was not requested. Ask for a new code.' })
  }
  // every try is counted before the code is compared (a right one is cleared by codeUsed)
  const tries = await offerLettersRepository.takeCodeTry(letter.id, letter.otpHash, MAX_WRONG_CODES, SYSTEM_ACTOR)
  if (tries === null) throw new ORPCError('BAD_REQUEST', { message: 'Too many wrong tries - ask for a new code.' })
  const expected = Buffer.from(letter.otpHash, 'hex')
  const given = Buffer.from(codeHash(letter.id, code), 'hex')
  if (timingSafeEqual(expected, given)) {
    await offerLettersRepository.giveBackCodeTry(letter.id, SYSTEM_ACTOR)
    return
  }
  const failed = tries
  const dead = failed >= MAX_WRONG_CODES
  if (dead) await offerLettersRepository.update(letter.id, { otpHash: null, otpValidUntil: null }, SYSTEM_ACTOR)
  throw new ORPCError('BAD_REQUEST', {
    message: dead ? 'Wrong code. Too many wrong tries - ask for a new code.' : `Wrong code. ${MAX_WRONG_CODES - failed} tries left.`,
  })
}

// After acceptance the link opens the joining form while the candidate is ACCEPTED (until joining / withdrawal) - once
// it was opened for them: at acceptance, or by HR sending its link (joiningFormOnAcceptance, 2026-11-20)
function isPortalOpen(state: LinkState, candidate: Candidate, isLatest: boolean) {
  return isLatest && state === 'ACCEPTED' && candidate.status === 'ACCEPTED' && candidate.joiningFormOpenedAt !== null
}

// A used code is cleared; the count of codes sent starts again, so the candidate can sign in again on later days
function codeUsed(letterId: number) {
  return offerLettersRepository.update(letterId, { otpHash: null, otpValidUntil: null, otpFailedAttempts: 0, otpSentCount: 0 }, SYSTEM_ACTOR)
}

// Signing in to the joining form: the link (of an accepted offer, candidate still ACCEPTED) + the code.
// Returns the candidate's id.
export async function checkJoiningFormCode(token: string, code: string) {
  const { letter, candidate, state, isLatest } = await findByToken(token)
  if (!isPortalOpen(state, candidate, isLatest)) {
    conflict(state === 'OPEN' ? `The joining form opens once you have accepted the ${isLoi(letter) ? 'Letter of Intent' : 'offer'}.` : 'Your joining form is closed. Please contact HR.')
  }
  await checkCode(letter, code)
  await codeUsed(letter.id)
  return candidate.id
}

// Signing the submitted joining form: the code e-mailed to the signed-in candidate (asked for on their page). Only
// checked here - signingCodeUsed clears it once the form is saved, so a submit refused after the check keeps the code
// (2026-11-23, the review: a failed submit used it up)
export async function checkSigningCode(candidateId: number, code: string) {
  const letter = await offerLettersRepository.findLatest(candidateId)
  if (!letter) conflict('Your joining form is closed. Please contact HR.')
  await checkCode(letter, code)
}

// The form was submitted with the code: the code is used
export async function signingCodeUsed(candidateId: number) {
  const letter = await offerLettersRepository.findLatest(candidateId)
  if (letter) await codeUsed(letter.id)
}

const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase()

type Proof = { ip: string | null; userAgent: string | null }

// The candidate accepts online: right code + their full name typed as on the letter. The offer becomes ACCEPTED
// (by System); the letter keeps the proof (name, time, IP, browser) next to the SHA-256 of the exact PDF, and the
// candidate is e-mailed the accepted letter with that proof. Their signature (2026-12-23) is placed in the letter's
// signature box on a copy - the signed letter HR and the candidate open; the letter as sent is never changed.
export async function acceptOnline({ token, code, name, signature }: z.infer<typeof acceptOnlineInput>, proof: Proof) {
  const { letter, candidate, state } = await findByToken(token)
  assertOpen(state)
  const picture = await readSignature(signature)
  await checkCode(letter, code)
  if (!sameName(name, fullName(candidate))) {
    throw new ORPCError('BAD_REQUEST', { message: `Type your full name exactly as it is on the letter: ${fullName(candidate)}` })
  }
  const acceptedAt = new Date()
  const signed = await saveSignedLetter(letter, candidate, picture, name.trim(), acceptedAt)
  await prisma.$transaction(async (tx) => {
    await offerLettersRepository.update(
      letter.id,
      {
        response: 'ACCEPTED',
        ...signed.columns,
        respondedAt: acceptedAt,
        respondedById: SYSTEM_ACTOR,
        responseName: name.trim(),
        responseIp: proof.ip,
        responseUserAgent: proof.userAgent?.slice(0, 500) ?? null,
        // the code is used: cleared, and the count of codes starts again (as codeUsed), so the codes asked for while
        // answering do not use up the joining form's (2026-11-20)
        otpHash: null,
        otpValidUntil: null,
        otpFailedAttempts: 0,
        otpSentCount: 0,
      },
      SYSTEM_ACTOR,
      tx,
    )
    if (isLoi(letter)) await candidatesService.recordLoiAccepted(candidate.id, SYSTEM_ACTOR, tx)
    else await candidatesService.recordOfferAccepted(candidate.id, SYSTEM_ACTOR, tx)
  }).catch(async (error: unknown) => {
    // not accepted after all (e.g. HR changed the offer at the same moment): no orphan files
    await Promise.all([signed.columns.signatureStorageKey, signed.columns.signedStorageKey].map((key) => deleteFile(key).catch(() => undefined)))
    throw error
  })
  void emailAcceptance(candidate, letter, token, signed, { acceptedAt, name: name.trim(), ip: proof.ip }).catch((error: unknown) =>
    console.error(`[mail] the acceptance e-mail for offer letter ${letter.id} failed:`, error),
  )
  tellHr(candidate, letter, { accepted: true, at: acceptedAt })
  return viewByToken(token)
}

// The signature the candidate's page sends: a PNG that can be drawn on the letter, never larger than the page makes it
// (900 x 300, signature-image.ts). Checked before the one-time code, so a bad picture does not cost a try.
const MAX_SIGNATURE_WIDTH = 1200
const MAX_SIGNATURE_HEIGHT = 600
async function readSignature(file: Blob): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const refuse = (): never => {
    throw new ORPCError('BAD_REQUEST', { message: 'This signature picture could not be read. Please add your signature again.' })
  }
  if (detectFileType(bytes) !== 'image/png' || bytes.length < 33) return refuse()
  const size = new DataView(bytes.buffer)
  if (size.getUint32(16) > MAX_SIGNATURE_WIDTH || size.getUint32(20) > MAX_SIGNATURE_HEIGHT) return refuse()
  try {
    await validateLetterImage(bytes)
  } catch (error) {
    if (error instanceof InvalidLetterImageError) return refuse()
    throw error
  }
  return bytes
}

// Writes the signed copy of the letter and stores it with the signature; the caller saves the columns
async function saveSignedLetter(letter: LetterRow, candidate: Candidate, signature: Uint8Array, name: string, at: Date) {
  const number = numberOf(letter, candidate)
  const word = isLoi(letter) ? 'Letter of Intent' : 'offer letter'
  const pdf = await signPdf(new Uint8Array(await readStoredFile(letter.storageKey)), {
    signature,
    name,
    signedAt: acceptedTime(at),
    // a letter sent before the signature box (2026-12-23) is signed on a page of its own
    page: {
      title: `Acceptance of the ${word}`,
      lines: [
        `${isLoi(letter) ? 'Letter of Intent' : 'Offer letter'}: ${number}`,
        `Company: ${candidate.company.name}`,
        `Position: ${candidate.designation.name}`,
        `I have read this ${word} and accept it and its terms and conditions.`,
      ],
      caption: "Candidate's signature",
    },
  })
  const place = placeOf(candidate.company.code, number, letter.revision)
  const signatureStorageKey = await saveFile({ ...place, what: `${place.what}-signature` }, 'image/png', signature)
  try {
    const signedStorageKey = await saveFile({ ...place, what: `${place.what}-signed` }, 'application/pdf', pdf)
    return { pdf, columns: { signatureStorageKey, signedStorageKey, signedSha256: sha256(pdf) } }
  } catch (error) {
    await deleteFile(signatureStorageKey).catch(() => undefined)
    throw error
  }
}

type Answer = { accepted: boolean; at: Date; reason?: string | undefined }

// Started in the background, apart from the candidate's own e-mail: neither can stop the other or the answer
function tellHr(candidate: Candidate, letter: LetterRow, answer: Answer) {
  void emailHrAnswer(candidate, letter, answer).catch((error: unknown) =>
    console.error(`[mail] the e-mail to HR about the answer to offer letter ${letter.id} failed:`, error),
  )
}

// The candidate answered online (the user, 2026-12-23): told to the HR person who added the candidate, the one who sent
// this letter and the hiring review's HR Head, with the colleagues HR copied on the letter's e-mail in Cc - ONE e-mail,
// and each person once: someone who is HR and was copied too is only in the Cc (the user). Only those still employed and
// with an address on record (work, else personal); never the candidate's own address. Never the pay. An acceptance on
// paper is recorded by HR themselves, so it tells nobody. Not limited by data access: HR chose whom to tell (section 8, item 9).
async function emailHrAnswer(candidate: Candidate, letter: LetterRow, { accepted, at, reason }: Answer) {
  const hrIds = [candidate.createdById, letter.sentById, await reviewHrHeadOf(candidate.id)].filter((id): id is number => id !== null && id !== SYSTEM_ACTOR)
  const copiedIds = await offerLettersRepository.listCcEmployeeIds(letter.id)
  const contacts = (await employeesService.listMailContacts([...new Set([...hrIds, ...copiedIds])])).filter((c) => c.status === 'ACTIVE' || c.status === 'ON_NOTICE')
  const own = candidate.personalEmail?.trim().toLowerCase()
  const contactOf = (id: number) => contacts.find((c) => c.id === id && c.email.trim().toLowerCase() !== own)
  const once = <T extends { email: string }>(list: (T | undefined)[]) =>
    list.filter((c): c is T => !!c).filter((c, i, all) => all.findIndex((o) => o.email.trim().toLowerCase() === c.email.trim().toLowerCase()) === i)
  const cc = once(copiedIds.map(contactOf))
  const ccAddresses = new Set(cc.map((c) => c.email.trim().toLowerCase()))
  const hr = once([...new Set(hrIds)].map(contactOf)).filter((c) => !ccAddresses.has(c.email.trim().toLowerCase()))
  // everyone to tell is copied: the first of them is the To
  const to = hr.length ? hr : cc.slice(0, 1)
  const copies = hr.length ? cc : cc.slice(1)
  if (!to.length) {
    console.warn(`[mail] candidate ${candidate.id} answered offer letter ${letter.id}, but nobody in HR has an e-mail address to be told`)
    return
  }
  const word = isLoi(letter) ? 'Letter of Intent' : 'offer letter'
  const verb = accepted ? 'accepted' : 'declined'
  const next = !accepted
    ? null
    : isLoi(letter)
      ? 'Next step: send the formal offer, or go straight to the joining form.'
      : candidate.joiningFormOnAcceptance
        ? 'Next step: the candidate has the link to the joining form; you review it once it is submitted.'
        : 'Next step: send the candidate the link to the joining form.'
  await sendMail({
    kind: 'CANDIDATE_ANSWERED',
    to: to.map((c) => c.email).join(', '),
    ...(copies.length && { cc: copies.map((c) => c.email) }),
    subject: `${fullName(candidate)} ${verb} the ${word} (${numberOf(letter, candidate)})`,
    text: [
      to.length === 1 && !copies.length ? `Dear ${to[0]!.name},` : 'Dear colleagues,',
      '',
      `${fullName(candidate)} ${verb} the ${word} online on ${acceptedTime(at)}.`,
      '',
      `Position:     ${candidate.designation.name}`,
      `Company:      ${candidate.company.name}`,
      `Joining date: ${letterTemplatesService.letterDate(candidate.proposedJoiningDate)}`,
      ...(accepted ? [] : [`Reason:       ${reason || 'not given'}`]),
      ...(next ? ['', next] : []),
      ...(accepted ? ['', 'The letter with their signature is on the candidate page, under Letters sent.'] : []),
      '',
      `Open the candidate: ${env.APP_URL.replace(/\/$/, '')}/manage/onboarding/${candidate.id}`,
      '',
      'RashmiOne',
    ].join('\n'),
  })
}

const acceptedTime = (date: Date) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(date) + ' IST'

// After an online acceptance: the candidate gets their own copy of what they accepted - the letter itself and the
// proof. A copy outside our system: if the stored letter (or its SHA-256) were ever changed, it would no longer match.
// Started in the background like the code e-mail (the candidate does not wait); a failure is only logged.
async function emailAcceptance(candidate: Candidate, letter: LetterRow, token: string, signed: Awaited<ReturnType<typeof saveSignedLetter>>, accepted: { acceptedAt: Date; name: string; ip: string | null }) {
  const offerNumber = numberOf(letter, candidate)
  const loi = isLoi(letter)
  const rev = await revisionOfKind(letter)
  const salutation = candidate.salutation ? `${SALUTATION[candidate.salutation]} ` : ''
  await sendMail({
    kind: 'CANDIDATE_ACCEPTANCE',
    to: candidate.personalEmail!,
    subject: `You have accepted the ${loi ? 'Letter of Intent' : 'offer'} from ${candidate.company.name} (${offerNumber})`,
    text: [
      `Dear ${salutation}${fullName(candidate)},`,
      '',
      `Thank you for accepting our ${loi ? 'Letter of Intent' : 'offer'} for the position of ${candidate.designation.name} at ${candidate.company.name}.`,
      'This e-mail is your record of the acceptance. The letter with your signature is attached - please keep it.',
      '',
      `${loi ? 'Letter of Intent:' : 'Offer letter:    '} ${offerNumber}${rev > 0 ? ` (revision ${rev})` : ''}`,
      `Accepted on:      ${acceptedTime(accepted.acceptedAt)}`,
      `Name typed:       ${accepted.name}`,
      `From IP address:  ${accepted.ip ?? 'not known'}`,
      `Confirmed with:   a one-time code sent to ${candidate.personalEmail}`,
      `Signed letter:    ${signed.columns.signedSha256}`,
      `Letter as sent:   ${letter.sha256}`,
      '',
      'The last two are SHA-256 fingerprints - of the attached signed PDF and of the letter as it was sent to you: any change to a file would change its fingerprint.',
      '',
      ...(loi
        ? ['We will now proceed with the next steps and get in touch with you.', 'If you did not accept this Letter of Intent, reply to this e-mail at once.']
        : [
            `Your joining date is ${letterTemplatesService.letterDate(candidate.proposedJoiningDate)}.`,
            '',
            ...(candidate.joiningFormOnAcceptance
              ? ['Next step: please fill in your joining form and upload your documents here:', joiningFormLinkOf(token)]
              : ['Next step: HR will send you the link to your joining form, where you fill in your details and upload your documents.']),
            'If you did not accept this offer, reply to this e-mail at once.',
          ]),
      '',
      'Regards,',
      `HR - ${candidate.company.name}`,
    ].join('\n'),
    attachments: [{ filename: fileNameOf(offerNumber, rev, letter.kind, true), content: Buffer.from(signed.pdf), contentType: 'application/pdf' }],
  })
}

// The candidate declines online (right code; reason optional). The offer becomes DECLINED (by System).
export async function declineOnline({ token, code, reason }: z.infer<typeof declineOnlineInput>, proof: Proof) {
  const { letter, candidate, state } = await findByToken(token)
  assertOpen(state)
  await checkCode(letter, code)
  const declinedAt = new Date()
  await prisma.$transaction(async (tx) => {
    await offerLettersRepository.update(
      letter.id,
      {
        response: 'DECLINED',
        respondedAt: declinedAt,
        respondedById: SYSTEM_ACTOR,
        responseIp: proof.ip,
        responseUserAgent: proof.userAgent?.slice(0, 500) ?? null,
        declineReason: reason ?? null,
        otpHash: null,
        otpValidUntil: null,
      },
      SYSTEM_ACTOR,
      tx,
    )
    await candidatesService.recordOfferDeclined(candidate.id, reason ? `Declined online: ${reason}` : 'Declined online', SYSTEM_ACTOR, tx)
  })
  tellHr(candidate, letter, { accepted: false, at: declinedAt, reason })
  return viewByToken(token)
}
