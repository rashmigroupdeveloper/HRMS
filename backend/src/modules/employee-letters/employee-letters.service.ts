import { createHash } from 'node:crypto'
import { env } from '#core/config/env'
import { prisma, SYSTEM_ACTOR, type ActorId, type DbClient } from '#core/db/prisma'
import { sendMail } from '#core/mail/mailer'
import type { CurrentUser } from '#core/rpc/procedures'
import { copyFile, deleteFile, readStoredFile, saveFile } from '#core/storage/file-storage'
import { employeesSchemas, employeesService } from '#modules/employees'
import { letterTemplatesService } from '#modules/letter-templates'
import { companiesService } from '#modules/organization'
import { today } from '#shared/utils/dates'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as lettersRepository from './employee-letters.repository.js'
import type { EmployeeLetterKind, writeEmployeeLetterInput } from './employee-letters.schema.js'

// Letters issued to an employee (2026-11-16): appointment, confirmation, experience, relieving, salary certificate. HR picks a template
// (wording + letterhead, Letter templates page), previews the PDF filled with the employee's details and issues it: it gets a
// number of its own series (RML/APPT/2026/0001...), is kept exactly as issued (employees/<code>/<kind>/...) and e-mailed
// to the employee. The appointment letter is issued automatically on the joining day (issueAppointmentOnJoining).
// Seeing others' letters: "Employee · Documents & letters" View; issuing: its Edit (the router); one's own: always.

// (and the annual CTC statement, which payroll issues - B3)
type WrittenKind = EmployeeLetterKind | 'CTC_STATEMENT'
const KIND_NAME: Record<WrittenKind, string> = {
  APPOINTMENT_LETTER: 'Appointment letter',
  CONFIRMATION_LETTER: 'Confirmation letter',
  EXPERIENCE_LETTER: 'Experience letter',
  RELIEVING_LETTER: 'Relieving letter',
  SALARY_CERTIFICATE: 'Salary certificate',
  CTC_STATEMENT: 'CTC statement',
}
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const fileNameOf = (kind: WrittenKind, number: string) => `${KIND_NAME[kind]} ${number.replace(/\//g, '-')}.pdf`
const pdfFile = (bytes: Uint8Array, name: string) => new File([new Uint8Array(bytes)], name, { type: 'application/pdf' })

type Details = Awaited<ReturnType<typeof employeesService.getForLetter>>
// The whole months from `from` to the end of `to` (01 Dec 2026 to 31 May 2027 is "6") - the appointment letter's
// probation / training months (2026-12-14); undefined without both days
function monthsBetween(from: Date | null, to: Date | null) {
  if (!from || !to) return undefined
  const end = new Date(to.getTime() + 86_400_000)
  const months = (end.getUTCFullYear() - from.getUTCFullYear()) * 12 + end.getUTCMonth() - from.getUTCMonth() + (end.getUTCDate() - from.getUTCDate()) / 30
  return String(Math.max(0, Math.round(months)))
}
// The employee's details for a letter - a confirmation letter with the salary of its own date, the confirmation's
// (HR's "with salary revision": the probation review saved it just before), every other the salary in force today
const detailsFor = (employeeCode: string, kind: WrittenKind, letterDate: Date | undefined) =>
  employeesService.getForLetter(employeeCode, undefined, kind === 'CONFIRMATION_LETTER' ? (letterDate ?? today()) : undefined)
type WriteInput = z.infer<typeof writeEmployeeLetterInput>

// What the kind of letter needs before it can be written
function checkCanWrite(kind: WrittenKind, details: Details, lastWorkingDay: Date | undefined) {
  const e = details.employee
  if (kind === 'CONFIRMATION_LETTER' && !e.confirmationDate) {
    throw new ORPCError('BAD_REQUEST', { message: 'Set the confirmation date first ("Edit details" on the profile)' })
  }
  if (kind === 'EXPERIENCE_LETTER' || kind === 'RELIEVING_LETTER') {
    if (!lastWorkingDay) throw new ORPCError('BAD_REQUEST', { message: 'Give the last working day' })
    if (lastWorkingDay < e.dateOfJoining) throw new ORPCError('BAD_REQUEST', { message: 'The last working day cannot be before the date of joining' })
  }
  if ((kind === 'APPOINTMENT_LETTER' || kind === 'SALARY_CERTIFICATE' || kind === 'CTC_STATEMENT') && !details.salary) {
    throw new ORPCError('BAD_REQUEST', { message: `This employee has no salary recorded - ${kind === 'SALARY_CERTIFICATE' ? 'a salary certificate' : kind === 'CTC_STATEMENT' ? 'a CTC statement' : 'an appointment letter'} states it` })
  }
}

// The letter PDF: the template filled with the employee's details (a CTC statement: with what the year paid - `paid`)
async function writePdf(kind: WrittenKind, templateId: number, details: Details, letterNumber: string, letterDate: Date, lastWorkingDay: Date | undefined, paid?: letterTemplatesService.PaidTableInput) {
  const { money, noticeInWords, durationInWords, letterDate: inWords, ctcTable, paidTable, stagePayTable } = letterTemplatesService
  const e = details.employee
  const s = details.salary
  const d = details.dates
  const salutation = e.salutation ? employeesSchemas.SALUTATION_LABEL[e.salutation] : undefined
  // HR's appointment letters (2026-12-14): the probation and training in months, from the saved dates; a trainee's
  // probation starts the day after the training's planned end
  const nextDay = (date: Date) => new Date(date.getTime() + 86_400_000)
  const probationFrom = d.probationStartDate ?? (d.trainingEndDate ? nextDay(d.trainingEndDate) : e.dateOfJoining)
  const trainee = d.trainingEndDate !== null && d.probationStartDate === null
  // the pay of each stage, as on the offer: the salary in force is the first stage's (a trainee's training pay, else the
  // probation pay); the later stages' planned pay as the employee's record has it
  const own = s && { annualCtc: s.annualCtc, performancePayAnnual: s.performancePayAnnual, lines: s.lines }
  const probation = trainee ? (details.stagePays.find((p) => p.stage === 'PROBATION') ?? null) : own
  const confirmed = details.stagePays.find((p) => p.stage === 'CONFIRMED') ?? null
  const currency = s?.currency ?? 'INR'
  const perMonth = (annual: number) => money(annual / 12, currency)
  const share = (part: number, whole: number) => String(Math.round((part / whole) * 10000) / 100)
  const trainingMonths = trainee ? monthsBetween(e.dateOfJoining, d.trainingEndDate) : undefined
  const probationMonths = monthsBetween(probationFrom, e.probationEndDate)
  const stageRows = [
    ...(trainee && s ? [{ label: 'Training', months: trainingMonths ? Number(trainingMonths) : null, monthly: s.annualCtc / 12, annual: s.annualCtc }] : []),
    ...(probation ? [{ label: 'Probation', months: probationMonths ? Number(probationMonths) : null, monthly: probation.annualCtc / 12, annual: probation.annualCtc }] : []),
    ...(confirmed ? [{ label: 'After confirmation', months: null, monthly: confirmed.annualCtc / 12, annual: confirmed.annualCtc }] : []),
  ]
  const tableOf = (pay: { annualCtc: number; performancePayAnnual: number | null; lines: { monthlyAmount: number; salaryComponent: { name: string; kind: Parameters<typeof ctcTable>[0]['lines'][number]['kind'] } }[] }) =>
    ctcTable({
      name: [salutation, details.name].filter(Boolean).join(' '),
      designation: e.designation?.name ?? '',
      currency,
      lines: pay.lines.map((l) => ({ name: l.salaryComponent.name, kind: l.salaryComponent.kind, monthlyAmount: l.monthlyAmount })),
      annualCtc: pay.annualCtc,
      performancePayAnnual: pay.performancePayAnnual,
    })
  return letterTemplatesService.writeLetter({
    templateId,
    companyId: e.company.id,
    kind,
    title: `${KIND_NAME[kind]} ${letterNumber}`,
    values: {
      letter_number: letterNumber,
      letter_date: inWords(letterDate),
      salutation,
      name: details.name,
      first_name: e.firstName,
      employee_code: e.employeeCode,
      address: details.address,
      company: e.company.name,
      designation: e.designation?.name,
      department: e.department?.name,
      grade: e.grade?.name,
      location: e.workLocation?.name,
      employment_type: employeesSchemas.EMPLOYMENT_TYPE_LABEL[e.employmentType],
      joining_date: inWords(e.dateOfJoining),
      probation_end_date: inWords(e.probationEndDate),
      contract_end_date: inWords(e.contractEndDate),
      contract_duration: durationInWords(e.dateOfJoining, e.contractEndDate),
      confirmation_date: inWords(e.confirmationDate),
      last_working_day: inWords(lastWorkingDay),
      notice_probation: noticeInWords(e.noticeMonthsProbation),
      notice_confirmed: noticeInWords(e.noticeMonthsConfirmed),
      annual_ctc: s ? money(s.annualCtc, s.currency) : undefined,
      monthly_ctc: s ? money(s.annualCtc / 12, s.currency) : undefined,
      performance_pay: s?.performancePayAnnual ? money(s.performancePayAnnual, s.currency) : undefined,
      total_ctc: s ? money(s.annualCtc + (s.performancePayAnnual ?? 0), s.currency) : undefined,
      salary_from: s ? inWords(s.effectiveFrom) : undefined,
      currency: s?.currency,
      probation_months: probationMonths,
      position: e.position?.name,
      email: e.workEmail ?? e.personalEmail ?? undefined,
      permanent_address: details.permanentAddress,
      training_months: trainingMonths,
      notice_training: trainee ? noticeInWords(d.noticeMonthsTraining) : undefined,
      training_monthly_ctc: trainee && s ? perMonth(s.annualCtc) : undefined,
      training_annual_ctc: trainee && s ? money(s.annualCtc, currency) : undefined,
      probation_monthly_ctc: probation ? perMonth(probation.annualCtc) : undefined,
      probation_annual_ctc: probation ? money(probation.annualCtc, currency) : undefined,
      confirmed_monthly_ctc: confirmed ? perMonth(confirmed.annualCtc) : undefined,
      confirmed_annual_ctc: confirmed ? money(confirmed.annualCtc, currency) : undefined,
      // HR's percentage letters: "X% of your approved Fixed CTC during probation" - worked out, never stored
      probation_pay_percent: probation && confirmed && confirmed.annualCtc > 0 ? share(probation.annualCtc, confirmed.annualCtc) : undefined,
      probation_withheld_percent: probation && confirmed && confirmed.annualCtc > 0 ? share(confirmed.annualCtc - probation.annualCtc, confirmed.annualCtc) : undefined,
      tax_year: paid?.taxYear,
      paid_months: paid ? String(paid.months) : undefined,
      paid_total: paid ? money(paid.lines.reduce((sum, l) => sum + Math.round(l.amount * 100), 0) / 100, paid.currency) : undefined,
    },
    blocks: {
      // the salary breakup - a confirmation letter's is the salary of its confirmation date (HR's "with salary revision")
      ...((kind === 'APPOINTMENT_LETTER' || kind === 'SALARY_CERTIFICATE' || kind === 'CTC_STATEMENT' || kind === 'CONFIRMATION_LETTER') && s?.lines.length && {
        ...(paid && { paid_table: paidTable(paid) }),
        ctc_table: tableOf(s),
      }),
      // the appointment letter: the pay of each stage, and the confirmed pay's breakup (2026-12-14)
      ...(kind === 'APPOINTMENT_LETTER' && stageRows.length > 1 && { stage_pay_table: stagePayTable(currency, stageRows) }),
      ...(kind === 'APPOINTMENT_LETTER' && confirmed?.lines.length && { confirmed_ctc_table: tableOf(confirmed) }),
    },
  })
}

// Writing a letter for an employee: "Employee · Documents & letters" Edit covering where they are (data access, 2026-11-18)
async function assertMayWrite(viewer: CurrentUser, employeeCode: string) {
  employeesService.assertPart(viewer, await employeesService.getEmployeeFor(viewer, employeeCode), 'EMPLOYEE_DOCUMENTS', 'WRITE')
}

// The templates of this kind HR can pick for the employee, and the one to pre-select (for their joining type)
export async function templatesFor(viewer: CurrentUser, employeeCode: string, kind: EmployeeLetterKind) {
  await assertMayWrite(viewer, employeeCode)
  return templatesOf(employeeCode, kind)
}
async function templatesOf(employeeCode: string, kind: EmployeeLetterKind) {
  const { employee } = await employeesService.getForLetter(employeeCode)
  return letterTemplatesService.listTemplatesToSend(kind, employee.joiningType, employee.company.id)
}

// The letter as it would be issued now (the number is given when it is issued)
export async function previewLetter({ employeeCode, kind, templateId, letterDate, lastWorkingDay }: WriteInput, viewer: CurrentUser) {
  await assertMayWrite(viewer, employeeCode)
  await checkExitLetter({ employeeCode, kind, templateId, letterDate, lastWorkingDay })
  const details = await detailsFor(employeeCode, kind, letterDate)
  checkCanWrite(kind, details, lastWorkingDay)
  const pdf = await writePdf(kind, templateId, details, '(given when issued)', letterDate ?? today(), lastWorkingDay)
  return pdfFile(pdf, `${KIND_NAME[kind]} (preview).pdf`)
}

// Issues the letter: numbered, stored, recorded, then e-mailed to the employee (work e-mail, else personal)
export async function issueLetter(input: WriteInput, viewer: CurrentUser) {
  await assertMayWrite(viewer, input.employeeCode)
  await checkExitLetter(input)
  return issue(input, viewer.employeeId)
}
// a company transfer (2026-11-20): the employee's files move to the folder of their new code. Each file is copied and its
// row pointed at the copy, inside the caller's transaction; the caller deletes the old files once the transaction is
// saved (oldKeys) - or the copies if it fails (newKeys). A file missing on disk keeps its key (it cannot be copied).
export async function moveFilesToCode(employeeId: number, employeeCode: string, actorId: ActorId, tx: DbClient) {
  const moved = { oldKeys: [] as string[], newKeys: [] as string[] }
  for (const row of await lettersRepository.listFiles(employeeId, tx)) {
    let key: string
    try {
      key = await copyFile(row.storageKey, { area: 'employees', owner: [employeeCode], what: row.kind }, { type: 'application/pdf' })
    } catch (error) {
      console.error(`[letters] ${row.storageKey} could not be copied to the new folder - it keeps its key:`, error)
      continue
    }
    moved.newKeys.push(key)
    moved.oldKeys.push(row.storageKey)
    await lettersRepository.updateStorageKey(row.id, key, actorId, tx)
  }
  return moved
}

// (also the joining day's appointment letter, by System; and payroll's CTC statements - `statement`)
type IssueInput = Omit<WriteInput, 'kind'> & { kind: WrittenKind }
type Statement = { paid: letterTemplatesService.PaidTableInput; ctcStatementBatchId?: number }
async function issue({ employeeCode, kind, templateId, letterDate, lastWorkingDay }: IssueInput, actorId: ActorId, probationReviewId?: number, statement?: Statement) {
  const details = await detailsFor(employeeCode, kind, letterDate)
  checkCanWrite(kind, details, lastWorkingDay)
  const e = details.employee
  let storageKey: string | undefined
  let saved
  try {
    saved = await prisma.$transaction(
      async (tx) => {
        const company = await companiesService.getCompany(e.company.id, tx)
        const letterNumber = await letterTemplatesService.nextLetterNumber(company, kind, actorId, tx)
        const date = letterDate ?? today()
        const pdf = new Uint8Array(await writePdf(kind, templateId, details, letterNumber, date, lastWorkingDay, statement?.paid))
        storageKey = await saveFile({ area: 'employees', owner: [e.employeeCode], what: kind }, 'application/pdf', pdf)
        const letter = await lettersRepository.create(
          {
            employeeId: e.id,
            ...(probationReviewId !== undefined && { probationReviewId }),
            ...(statement?.ctcStatementBatchId !== undefined && { ctcStatementBatchId: statement.ctcStatementBatchId }),
            kind,
            letterTemplateId: templateId,
            letterNumber,
            letterDate: date,
            lastWorkingDay: lastWorkingDay ?? null,
            storageKey,
            sha256: sha256(pdf),
            issuedAt: new Date(),
            issuedById: actorId,
          },
          actorId,
          tx,
        )
        return { letter, pdf }
      },
      { timeout: 30_000 },
    )
  } catch (error) {
    // the letter's row rolled back -> no orphan file. Only here: once saved, the row points at the file, so a step
    // failing after it (recording the e-mail) never deletes it (2026-11-23, the review)
    if (storageKey) await deleteFile(storageKey).catch(() => undefined)
    throw error
  }
  const { letter, pdf } = saved
  // (a CTC statement shows the salary: a link to self-service, never the PDF)
  const emailedTo = kind === 'CTC_STATEMENT' ? await emailLink(details, kind, letter.letterNumber) : await emailLetter(details, kind as EmployeeLetterKind, letter.letterNumber, pdf)
  if (emailedTo) await lettersRepository.setEmailedTo(letter.id, emailedTo, actorId)
  return { ...letter, emailedTo }
}

// E-mails the letter as an attachment; returns where it went, or null (no address, or the e-mail failed - logged)
async function emailLetter(details: Details, kind: EmployeeLetterKind, letterNumber: string, pdf: Uint8Array) {
  const e = details.employee
  const to = e.workEmail ?? e.personalEmail
  if (!to) return null
  try {
    const result = await sendMail({
      kind: 'EMPLOYEE_LETTER',
      to,
      subject: `${KIND_NAME[kind]} - ${e.company.name}`,
      text: [`Dear ${details.name},`, '', `Please find attached your ${KIND_NAME[kind].toLowerCase()} (${letterNumber}).`, '', 'You can also see it in RashmiOne under My profile > Letters.'].join('\n'),
      attachments: [{ filename: fileNameOf(kind, letterNumber), content: Buffer.from(pdf), contentType: 'application/pdf' }],
    })
    // not e-mailed (no mail server - only saved in the outbox folder, 2026-11-23; this kind switched off or the address
    // on the "never e-mail" list, 2026-12-22): the letter is not marked as sent
    return result === 'SENT' ? to : null
  } catch (error) {
    console.error(`[mail] ${kind} ${letterNumber} to ${e.employeeCode} failed:`, error)
    return null
  }
}

// "Your <letter> is ready" with a link to self-service - for a letter that shows the salary (a CTC statement, B3)
async function emailLink(details: Details, kind: WrittenKind, letterNumber: string) {
  const e = details.employee
  const to = e.workEmail ?? e.personalEmail
  if (!to) return null
  try {
    const result = await sendMail({
      kind: 'CTC_STATEMENT',
      to,
      subject: `Your ${KIND_NAME[kind].toLowerCase()} - ${e.company.name}`,
      text: [
        `Dear ${details.name},`,
        '',
        `Your ${KIND_NAME[kind].toLowerCase()} (${letterNumber}) is ready. Open it in Employee self-service, under My profile > Letters:`,
        `${env.APP_URL}/ess/me?tab=letters`,
        '',
        'It is not attached to this e-mail because it shows your salary.',
      ].join('\n'),
    })
    return result === 'SENT' ? to : null
  } catch (error) {
    console.error(`[mail] ${kind} ${letterNumber} to ${e.employeeCode} failed:`, error)
    return null
  }
}

// --- B3, the annual CTC statement (approved by the user 2026-12-10) ---
// Written for #modules/payroll, which owns the paid figures, the whole-company batch and the access (Payroll Edit +
// Salary View over the whole company): the same numbering (RML/CTC/2027/0001), storage and record as every letter.

export type CtcStatementInput = { employeeCode: string; templateId: number; letterDate: Date; paid: letterTemplatesService.PaidTableInput }

// The statement as it would be issued now (the number is given when it is issued)
export async function previewCtcStatement({ employeeCode, templateId, letterDate, paid }: CtcStatementInput) {
  const details = await employeesService.getForLetter(employeeCode)
  checkCanWrite('CTC_STATEMENT', details, undefined)
  const pdf = await writePdf('CTC_STATEMENT', templateId, details, '(given when issued)', letterDate, undefined, paid)
  return pdfFile(pdf, `${KIND_NAME.CTC_STATEMENT} (preview).pdf`)
}

// Issues it: numbered, stored, recorded, then a link e-mailed to the employee. `ctcStatementBatchId`: made by a batch
export async function issueCtcStatement({ paid, ...input }: CtcStatementInput & { ctcStatementBatchId?: number }, actorId: ActorId) {
  return issue({ ...input, kind: 'CTC_STATEMENT' }, actorId, undefined, { paid, ...(input.ctcStatementBatchId !== undefined && { ctcStatementBatchId: input.ctcStatementBatchId }) })
}

// The people a batch has made a statement for, and how many each batch has made
export const statementsOfBatch = (ctcStatementBatchId: number, db?: DbClient) => lettersRepository.listBatchEmployees(ctcStatementBatchId, db)
export const countStatements = (batchIds: number[], db?: DbClient) => lettersRepository.countByBatch(batchIds, db)

// The joining day: issues the appointment letter from the template for the employee's joining type - never stops the
// joining: without a ready template (or with a missing detail) it says why and HR issues it from the profile later.
// `templateId`: the one HR picked in Complete joining (2026-12-14) - null: HR issues it later; left out: the suggested one
export async function issueAppointmentOnJoining(employeeCode: string, actorId: ActorId = SYSTEM_ACTOR, templateId?: number | null) {
  try {
    if (templateId === null) return { issued: false as const, reason: 'HR chose to issue it later from the profile' }
    const chosen = templateId ?? (await templatesOf(employeeCode, 'APPOINTMENT_LETTER')).suggestedId
    if (!chosen) return { issued: false as const, reason: 'No ready appointment letter template (Letter templates page) - issue it from the profile later' }
    const letter = await issue({ employeeCode, kind: 'APPOINTMENT_LETTER', templateId: chosen }, actorId)
    return { issued: true as const, letterNumber: letter.letterNumber, emailedTo: letter.emailedTo }
  } catch (error) {
    return { issued: false as const, reason: error instanceof Error ? error.message : String(error) }
  }
}

// The employee's letters, newest first (own, or "Employee · Documents & letters" View)
export async function listLetters(viewer: CurrentUser, employeeCode: string) {
  const employee = await employeesService.getEmployeeFor(viewer, employeeCode)
  employeesService.assertPart(viewer, employee, 'EMPLOYEE_DOCUMENTS')
  // a CTC statement shows the salary: someone else's only with Salary View covering them as well (B3, the user 2026-12-10)
  const seesSalary = employeesService.seesPart(viewer, employee, 'SALARY')
  const rows = (await lettersRepository.listByEmployee(employee.id)).filter((r) => r.kind !== 'CTC_STATEMENT' || seesSalary)
  const person = await employeesService.lookupPeople(rows.map((r) => r.issuedById))
  return rows.map(({ issuedById, ...row }) => ({ ...row, issuedBy: person(issuedById) }))
}

// The letter's PDF exactly as issued
export async function downloadLetter(viewer: CurrentUser, id: number) {
  const letter = await lettersRepository.findById(id)
  if (!letter) throw new ORPCError('NOT_FOUND', { message: `No letter found with id ${id}` })
  employeesService.assertPart(viewer, letter.employee, 'EMPLOYEE_DOCUMENTS')
  // (a CTC statement: as in the list - never said to exist without Salary View)
  if (letter.kind === 'CTC_STATEMENT' && !employeesService.seesPart(viewer, letter.employee, 'SALARY')) throw new ORPCError('NOT_FOUND', { message: `No letter found with id ${id}` })
  return pdfFile(await readStoredFile(letter.storageKey), fileNameOf(letter.kind as WrittenKind, letter.letterNumber))
}

// The unique review link makes retries safe. Concurrent renders cannot produce two issued letters.
export async function issueConfirmationForReview(employeeCode:string,templateId:number,probationReviewId:number,effectiveFrom:Date,actorId:ActorId) {
  const existing = await lettersRepository.findForProbation(probationReviewId)
  if(existing) return existing
  return issue({employeeCode,kind:'CONFIRMATION_LETTER',templateId,letterDate:effectiveFrom},actorId,probationReviewId)
}

// Lifecycle supplies the approved-date/HR-closure rule; letters retain ownership of templates, PDF, numbering and mail.
let exitLetterGate: ((employeeCode: string, lastWorkingDay: Date | undefined) => Promise<void>) | undefined
export function registerExitLetterGate(check: NonNullable<typeof exitLetterGate>) { exitLetterGate = check }
async function checkExitLetter(input: WriteInput) {
  if (input.kind !== 'RELIEVING_LETTER' && input.kind !== 'EXPERIENCE_LETTER') return
  if (!exitLetterGate) throw new ORPCError('INTERNAL_SERVER_ERROR', { message: 'Exit letter validation is not registered' })
  await exitLetterGate(input.employeeCode, input.lastWorkingDay)
}
