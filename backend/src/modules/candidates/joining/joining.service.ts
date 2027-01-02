import * as salaryRevisionsService from '../salary-revisions/salary-revisions.service.js'
import { serializeAuditedDecision } from '#core/audit/capture'
import { hasRecruitmentApproval, hasOnlineLoi, hasOnlineOffer, reviewHodOf } from '../recruitment-approvals/recruitment-approvals.service.js'
import type { CurrentUser } from '#core/rpc/procedures'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { accountsService } from '#modules/accounts'
import { attendanceService } from '#modules/attendance'
import { employeeDocumentsService, employeesService, hodsService } from '#modules/employees'
import { employeeLettersService } from '#modules/employee-letters'
import { joiningTasksService } from '#modules/joining-tasks'
import { letterTemplatesService } from '#modules/letter-templates'
import { workLocationsService, companiesService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import { localDay, dayKey } from '#shared/utils/time'
import { formatDate, periodEnd } from '#shared/utils/dates'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as backgroundChecksService from '../background-checks/background-checks.service.js'
import * as candidatesService from '../candidates.service.js'
import * as documentsService from '../documents/documents.service.js'
import * as joiningFormService from '../joining-form/joining-form.service.js'
import * as joiningRepository from './joining.repository.js'
import type { completeJoiningInput } from './joining.schema.js'
import { assertCapacity } from '../approved-positions/approved-positions.service.js'
import { consume } from '../intake-drafts/intake-drafts.service.js'

// The joining day: an ACCEPTED candidate becomes an employee (status JOINED).
// - The checklist's required items must be done (below: `required`): the accepted offer, the joining form filled in
//   and - when the candidate has an e-mail address - submitted and signed online by the candidate (2026-11-13; the
//   paper signature on the joining day is the signed joining form document), HR's fitness declaration (2026-12-14),
//   the department and the code series. Verified documents and the doctor's medical report are reminders.
//   Background checks are NOT required - people may join while they are running.
// - In one transaction: the employee is created from the offer + joining-form draft (with addresses, emergency
//   contacts, identity documents, bank account, PF / ESIC details, education, certifications, previous jobs,
//   family, nominees and the joining record with the signed declaration), the documents move to
//   the employee, the background checks are linked to the employee (employeeId - some may still be running), the
//   offer's salary and breakup become the employee's first salary (payroll.prisma, from the date of joining), the
//   employee gets a login with a temporary password, the holiday list HR chose is followed from the date of joining
//   (2026-11-24), and the candidate becomes JOINED and is linked to the employee.
//   After it is saved the login is e-mailed to the employee's personal e-mail (else HR is shown the password once).
// - The HOD (the user, 2026-12-23): the HOD named for this hire - on the candidate's hiring review, else on the approved
//   vacancy - becomes the employee's chosen HOD (employees.chosen_hod_id), by the rules of "Change HOD": not stored when
//   that person heads the employee's own department (the post is followed) or heads nothing on the joining day. Without
//   one, the head of their department, as before. The checklist says who it will be (`hod`).


// `who` does it: the CANDIDATE (the joining form, their own document copies - HR may help) or HR on the joining day
// (the medical, the printed forms signed on paper). `required`: joining waits for it - as the old HRMS (2026-11-16) the
// accepted offer, the joining form (filled in and signed) and the code series, and since 2026-12-14 (the user) HR's
// fitness declaration - fit or fit with restrictions; an Unfit declaration or report blocks. The doctor's report and
// the verified documents are shown to HR but do not stop the joining.
export type ChecklistItem = { key: string; label: string; ok: boolean; detail: string | null; who: 'CANDIDATE' | 'HR'; required: boolean }

const item = (
  key: string,
  label: string,
  ok: boolean,
  detail: string | null = null,
  who: ChecklistItem['who'] = 'CANDIDATE',
  required = true,
): ChecklistItem => ({ key, label, ok, detail, who, required })

// What must be in place before joining can be completed, each item with whether it is done.
// HR opens the joining-day checklist (Onboarding View covering the candidate - data access)
export async function getChecklistFor(viewer: CurrentUser, candidateId: number) {
  await candidatesService.getCandidateFor(viewer, candidateId)
  return getChecklist(candidateId)
}

// The HOD named for this hire: on the candidate's newest hiring review, else on the approved vacancy; null without either
async function hiringHodOf(candidate: { id: number; approvedPosition: { hodId: number } | null }, db?: Parameters<typeof reviewHodOf>[1]) {
  return (await reviewHodOf(candidate.id, db)) ?? candidate.approvedPosition?.hodId ?? null
}

export async function getChecklist(candidateId: number) {
  const candidate = await candidatesService.getCandidate(candidateId)
  const draft = await joiningFormService.getJoiningForm(candidateId)
  const documents = await documentsService.listForJoining(candidateId)
  const pack = candidate.joiningType
  const items: ChecklistItem[] = []

  items.push(
    item(
      'status',
      'Offer accepted',
      candidate.status === 'ACCEPTED',
      candidate.status === 'JOINED' ? `Already joined as ${candidate.employee?.employeeCode}` : candidate.status === 'ACCEPTED' ? null : `The candidate is ${candidate.status}`,
    ),
  )

  // new pay asked for and not decided yet (2027-01-02): the employee would start on the old pay
  if (await salaryRevisionsService.isWaiting(candidateId)) items.push(item('salary-revision', 'Salary revision decided', false, 'Waiting for approval - or withdraw it on the Offer tab', 'HR'))

  // every employee has a department (2026-11-19) - the offer may still be without one until the joining day
  items.push(
    item(
      'department',
      'Department chosen',
      !!candidate.department,
      candidate.department ? null : 'Choose the department with Edit on this page - every employee has one',
      'HR',
    ),
  )

  // --- joining form ---
  items.push(...joiningFormService.checkForm(pack, draft).map((c) => ({ ...c, who: 'CANDIDATE' as const, required: true })))
  const reviewed = await hasRecruitmentApproval(candidateId)
  if (reviewed) {
    const loi = await hasOnlineLoi(candidate, prisma)
    items.push(item('online-loi', 'Letter of Intent accepted online', loi))
    // the formal offer is optional (2026-12-13): needed accepted online only when one was sent
    if (candidate.offerNumber) items.push(item('online-offer', 'Formal offer accepted online', await hasOnlineOffer(candidate, prisma)))
  }
  // The new managed route always requires the candidate's online signature, even if HR edits their contact data later.
  if (reviewed || candidate.personalEmail) {
    items.push(
      item(
        'signed',
        'Joining form: submitted and signed online by the candidate',
        !!candidate.joiningFormSubmittedAt && (!reviewed || candidate.joiningFormSubmittedById === SYSTEM_ACTOR),
        candidate.joiningFormSubmittedAt ? null : candidate.joiningFormReturnedAt ? 'Sent back to the candidate for changes' : 'Not submitted yet',
      ),
    )
  }

  // --- medical (not for the Overseas pack) ---
  // The user, 2026-12-14: joining waits for HR's fitness declaration from the joining form's medical answers - fit or
  // fit with restrictions; unfit (declared, or the doctor's report) blocks it. The doctor's report may come later,
  // even after joining (recorded on the employee then) - a reminder only.
  if (pack !== 'OVERSEAS') {
    const declaredFit = candidate.medicalDeclaration === 'FIT' || candidate.medicalDeclaration === 'FIT_WITH_RESTRICTIONS'
    const reportUnfit = candidate.medicalResult === 'UNFIT'
    items.push(
      item(
        'medical',
        'Medical: declared fit to join',
        declaredFit && !reportUnfit,
        reportUnfit
          ? 'The medical report says Unfit'
          : candidate.medicalDeclaration === 'UNFIT'
            ? 'Declared Unfit'
            : declaredFit
              ? null
              : 'Declare fit or unfit on the "Medical & confirmation" tab, from the joining form\'s medical answers',
        'HR',
      ),
    )
    items.push(
      item(
        'medicalReport',
        'Medical report recorded',
        !!candidate.medicalResult,
        candidate.medicalResult ? null : 'Awaiting the medical report - it can also be recorded on the employee after joining',
        'HR',
        false,
      ),
    )
  }

  // --- documents: uploaded and verified ---
  // the whole signed pack, scanned once, counts for every paper form in it (2026-11-15)
  const signedPack = documents.filter((d) => d.type === 'SIGNED_FORMS_PACK' && !d.isDeleted)
  for (const type of documentsService.requiredDocuments(pack, draft.statutory?.esicApplicable === true, candidate.extraRequiredDocuments)) {
    // the candidate uploads their own copies; the forms signed on paper (joining form, EPF / ESIC / Form F, medical
    // pages) HR prints filled in, has signed on the joining day and uploads - one scan of the pack, or each on its own
    const byCandidate = documentsService.isCandidateDocument(type)
    const ofType = documents.filter((d) => d.type === type && !d.isDeleted) // deleted ones do not count
    const own = ofType.some((d) => d.verificationStatus === 'VERIFIED')
    const inPack = !byCandidate && signedPack.some((d) => d.verificationStatus === 'VERIFIED')
    const candidates = byCandidate ? ofType : [...ofType, ...signedPack]
    const detail =
      own ? null
      : inPack ? 'In the signed forms pack'
      : candidates.some((d) => d.verificationStatus === 'PENDING') ? 'Uploaded - not verified yet'
      : candidates.length ? 'Rejected - upload it again'
      : byCandidate ? 'The candidate has not uploaded it yet'
      : 'Print the forms, have the candidate sign them, then upload the scan of the whole signed pack (or this form on its own) on the Documents tab'
    items.push(item(`document:${type}`, `${documentsService.DOCUMENT_LABEL[type]} verified`, own || inPack, detail, byCandidate ? 'CANDIDATE' : 'HR', false))
  }

  // the employee code comes from the company's series (2026-11-16) - it must be set before anyone can join
  const company = await companiesService.getCompany(candidate.company.id)
  const nextEmployeeCode = companiesService.nextEmployeeCodeOf(company)
  items.push(
    item(
      'employeeCodeSeries',
      `Employee code series of ${company.name}`,
      nextEmployeeCode !== null,
      nextEmployeeCode === null ? 'Set the next employee number of the company on the Organization page' : null,
      'HR',
    ),
  )

  // who the new employee's HOD will be, as the joining day works it out: the HOD named in hiring when that person heads
  // another department now, else the head of their own department (null: nobody - or no department yet)
  const hodPostId = candidate.department
    ? await employeesService.hodPostOf({ plantId: candidate.plant.id, departmentId: candidate.department.id, oumisPostId: candidate.approvedPosition?.oumisPostId })
    : null
  const hiringHodId = await hiringHodOf(candidate)
  const chosenHodId = hiringHodId === null ? null : await hodsService.choiceFor(hodPostId, hiringHodId)
  const hodId = await hodsService.hodOf({ hodPostId, chosenHodId })
  const hodPerson = (await employeesService.lookupPeople([hodId]))(hodId)

  // ready: everything joining waits for is done (the rest is still shown, as a reminder)
  const location = candidate.workLocation && await workLocationsService.getWorkLocation(candidate.workLocation.id)
  const timezone = location?.timezone ?? 'Asia/Kolkata'
  return { timezone, localToday: dayKey(localDay(new Date(), timezone)), siteName: location?.name ?? null,
    radiusMeters: location?.isActive ? location.radiusMeters : null, ready: items.every((i) => i.ok || !i.required), items, nextEmployeeCode,
    // `fromHiring`: the HOD named in hiring, kept as the employee's chosen HOD (not their own department's head)
    hod: hodPerson && { employeeCode: hodPerson.employeeCode, name: hodPerson.name, fromHiring: chosenHodId !== null } }
}

// Completes joining: creates the employee and turns the candidate into JOINED (see the top of this file).
export async function completeJoining(input: z.infer<typeof completeJoiningInput>, viewer: CurrentUser) {
  const actorId = viewer.employeeId
  const candidate = await candidatesService.getCandidateFor(viewer, input.candidateId, 'WRITE')
  if (candidate.status !== 'ACCEPTED') {
    throw new ORPCError('CONFLICT', { message: `Only an accepted candidate can join; this candidate is ${candidate.status}` })
  }
  const checklist = await getChecklist(input.candidateId)
  const missing = checklist.items.filter((i) => !i.ok && i.required)
  if (missing.length) {
    throw new ORPCError('BAD_REQUEST', {
      message: `Joining cannot be completed yet: ${missing.map((i) => (i.detail ? `${i.label} (${i.detail})` : i.label)).join('; ')}`,
    })
  }
  // (on the checklist too - this also tells the code the department is there)
  const department = candidate.department
  if (!department) throw new ORPCError('BAD_REQUEST', { message: 'Joining cannot be completed yet: choose the department - every employee has one' })
  if (input.dateOfJoining > localDay(new Date(), checklist.timezone)) throw new ORPCError('BAD_REQUEST', { message: 'dateOfJoining cannot be in the future' })
  // the appointment letter HR picked: an active, ready one of the candidate's company or a shared one (2026-12-14)
  if (input.appointmentTemplateId) {
    const { templates } = await letterTemplatesService.listTemplatesToSend('APPOINTMENT_LETTER', candidate.joiningType, candidate.company.id)
    if (!templates.some((t) => t.id === input.appointmentTemplateId && t.ready)) {
      throw new ORPCError('BAD_REQUEST', { message: "Choose a ready appointment letter template of the candidate's company" })
    }
  }
  if (candidate.contractEndDate && candidate.contractEndDate <= input.dateOfJoining) {
    throw new ORPCError('BAD_REQUEST', { message: `The contract ends on ${formatDate(candidate.contractEndDate)}, before the joining date` })
  }
  // employment stages (2026-12-12): a trainee's offer starts with training - its planned end, then the planned probation
  // end after it (each move is a review's decision later)
  const trainee = candidate.employmentType === 'TRAINEE' && candidate.trainingMonths !== null
  if (!trainee && input.trainingEndDate) throw new ORPCError('BAD_REQUEST', { message: 'Only a trainee offer has a training end date' })
  const trainingEndDate = trainee ? (input.trainingEndDate ?? periodEnd(input.dateOfJoining, candidate.trainingMonths!)) : undefined
  if (trainingEndDate && trainingEndDate <= input.dateOfJoining) throw new ORPCError('BAD_REQUEST', { message: 'trainingEndDate must be after dateOfJoining' })
  const probationEndDate =
    input.probationEndDate ??
    (trainingEndDate && candidate.probationMonths ? periodEnd(new Date(trainingEndDate.getTime() + 24 * 60 * 60 * 1000), candidate.probationMonths) : undefined)
  if (trainingEndDate && probationEndDate && probationEndDate <= trainingEndDate) {
    throw new ORPCError('BAD_REQUEST', { message: 'probationEndDate must be after the training end date' })
  }
  if (input.probationEndDate && input.probationEndDate <= input.dateOfJoining) {
    throw new ORPCError('BAD_REQUEST', { message: 'probationEndDate must be after dateOfJoining' })
  }
  // the holiday list chosen: in use, of the company or of every company (2026-11-24)
  if (input.holidayListId) await attendanceService.assertJoiningHolidayList(input.holidayListId, candidate.company.id)

  // the joining tasks and who does each - checked before anything is saved (every task needs a person, 2026-11-20)
  const taskPlan = await joiningTasksService.planJoiningTasks(
    {
      dateOfJoining: input.dateOfJoining,
      joiningType: candidate.joiningType,
      companyId: candidate.company.id,
      plantId: candidate.plant.id,
      departmentId: department.id,
    },
    input.taskAssignees ?? [],
    input.noJoiningTasks ?? false,
    input.skipTaskTypeIds ?? [],
  )

  const draft = await joiningFormService.getJoiningForm(input.candidateId)
  const name = joiningFormService.nameOnForm(candidate, draft)
  const medicalConsent = await joiningFormService.getMedicalConsent(input.candidateId)
  const documents = await documentsService.listForJoining(input.candidateId)

  // EPS on joining PF (the user, 2026-12-12 - as the old HRMS worked it out): by the EPS rule from the joining form's Form 11
  // answers and the offer's breakup; HR may change it on the PF & ESIC tab. No PF, or the rule cannot say: the default
  const pfForm = draft.statutory
  const eps = pfForm?.pfApplicable
    ? await payrollService.epsMembershipFor({
        onDate: input.dateOfJoining,
        dateOfBirth: draft.personal?.dateOfBirth ?? null,
        wasEpfMember: pfForm.wasEpfMember ?? null,
        wasEpsMember: pfForm.wasEpsMember ?? null,
        firstEpfEnrolledOn: pfForm.firstEpfEnrolledOn ?? null,
        memberBeforeSep2014: pfForm.isEpfMemberBeforeSep2014 ?? null,
        firstEpfWages: pfForm.firstEpfWages ?? null,
        hasUan: !!pfForm.uan,
        lines: candidate.salaryLines.map((l) => ({ salaryComponentId: l.salaryComponent.id, monthlyAmount: l.monthlyAmount })),
      })
    : null

  // The documents' files are copied to the employee's folder inside the transaction; the candidate's originals are
  // deleted once it is saved, the copies if it fails - so a file is never missing.
  let copies: string[] = []
  let employee
  // the employee's login: created with the employee, its temporary password e-mailed after (2026-11-15)
  let temporaryPassword = ''
  let joiningTasks = 0
  try {
    employee = await prisma.$transaction(async (tx) => {
      await serializeAuditedDecision(tx)
      const fresh = await candidatesService.getCandidateFor(viewer, input.candidateId, 'WRITE', tx)
      if (fresh.updatedAt.getTime() !== candidate.updatedAt.getTime())
        throw new ORPCError('CONFLICT', { message: 'The candidate or joining form changed. Reload the checklist before continuing.' })
      await consume(viewer, { kind: 'JOINING', candidateId: input.candidateId }, input.draftRevision ?? null, tx)
      if (await salaryRevisionsService.isWaiting(fresh.id, tx)) throw new ORPCError('CONFLICT', { message: 'A salary revision is waiting for approval - it must be decided or withdrawn before joining.' })
      if (fresh.approvedPositionId) await assertCapacity(fresh.approvedPositionId, fresh.id, tx)
      const reviewed = await hasRecruitmentApproval(fresh.id, tx)
      if (reviewed && (!fresh.joiningFormSubmittedAt || fresh.joiningFormSubmittedById !== SYSTEM_ACTOR ||
        !(await hasOnlineLoi(fresh, tx)) || (!!fresh.offerNumber && !(await hasOnlineOffer(fresh, tx)))))
        throw new ORPCError('CONFLICT', { message: 'The candidate must accept the Letter of Intent online (and the formal offer, when one was sent) and sign the joining form before joining.' })

      const approvedManagerCode = fresh.approvedPosition?.manager.employeeCode ?? input.reportingManagerCode
      const reportingManagerId = approvedManagerCode ? await employeesService.resolveReportingManager(approvedManagerCode, null, tx) : undefined
      if (fresh.approvedPosition && input.reportingManagerCode && input.reportingManagerCode !== fresh.approvedPosition.manager.employeeCode)
        throw new ORPCError('CONFLICT', { message: 'Reporting manager must match the approved vacancy' })
      const created = await employeesService.createFromJoining(
        {
          hiringHodId: await hiringHodOf(fresh, tx),
          employee: {
            // (no code: the next of the company's series)
            reportingManagerId,
            positionId: fresh.position?.id ?? fresh.approvedPosition?.positionId ?? undefined,
            costCenterId: fresh.approvedPosition?.costCenterId ?? undefined,
            oumisPostId: fresh.approvedPosition?.oumisPostId ?? undefined,
            joiningType: candidate.joiningType,
            employmentType: candidate.employmentType,
            workforceCategory: candidate.workforceCategory,
            salesClassification: input.salesClassification,
            dateOfJoining: input.dateOfJoining,
            // a permanent employee has no end date (an offer made before that rule may still carry one)
            contractEndDate: candidate.employmentType === 'PERMANENT' ? undefined : (candidate.contractEndDate ?? undefined),
            trainingEndDate,
            probationEndDate,
            // from the offer: notice periods (used when the employee leaves) and the salutation (letters)
            noticeMonthsTraining: trainee ? (candidate.noticeMonthsTraining ?? undefined) : undefined,
            noticeMonthsProbation: candidate.noticeMonthsProbation ?? undefined,
            noticeMonthsConfirmed: candidate.noticeMonthsConfirmed ?? undefined,
            salutation: candidate.salutation ?? undefined,
            status: 'ACTIVE',
            companyId: candidate.company.id,
            plantId: candidate.plant.id,
            workLocationId: candidate.workLocation?.id,
            departmentId: department.id,
            designationId: candidate.designation.id,
            gradeId: candidate.grade?.id,
            ...draft.personal,
            // the name as in the joining form (corrected by the candidate or HR), else the offer's
            firstName: name.firstName,
            middleName: name.middleName ?? undefined,
            lastName: name.lastName ?? undefined,
            workEmail: input.workEmail,
            personalEmail: candidate.personalEmail ?? undefined,
            // the mobile as in the joining form (corrected by the candidate or HR), else the offer's
            mobile: draft.personal?.mobile ?? candidate.mobile,
            alternateMobile: draft.personal?.alternateMobile,
          },
          addresses: draft.addresses ?? [],
          emergencyContacts: draft.emergencyContacts ?? [],
          identityDocuments: draft.identityDocuments ?? [],
          bankAccount: draft.bankAccount,
          // the PF / ESIC answers with the Form F declarations (asked next to the nominees); "I have no family" worked
          // out from the family details
          statutory:
            draft.statutory || draft.gratuity
              ? { ...draft.statutory, ...draft.gratuity, gratuityNoFamily: joiningFormService.gratuityNoFamilyOf(draft) }
              : undefined,
          qualifications: draft.qualifications ?? [],
          certifications: draft.certifications ?? [],
          previousJobs: draft.previousJobs ?? [],
          familyMembers: draft.familyMembers ?? [],
          nominees: draft.nominees ?? [],
          // the medical information with its consent (when and by whom it was given - the candidate online or HR)
          medical:
            draft.medical && medicalConsent
              ? { ...draft.medical, consentAt: medicalConsent.at, consentById: medicalConsent.by, consentText: medicalConsent.text }
              : undefined,
          completedAt: new Date(),
          // the declaration (JF §10) the candidate signed online; the form's date is the day they signed it
          declaration: candidate.joiningFormSubmittedAt
            ? { acceptedAt: candidate.joiningFormSubmittedAt, acceptedById: SYSTEM_ACTOR, formDate: localDay(candidate.joiningFormSubmittedAt, checklist.timezone) }
            : null,
          // the salary agreed in the offer, with its breakup - the employee's first salary (from the date of joining)
          salary: {
            annualCtc: candidate.annualCtc,
            performancePayAnnual: candidate.performancePayAnnual,
            currency: candidate.ctcCurrency,
            salaryStructureId: candidate.salaryStructureId,
            lines: candidate.salaryLines.map((line) => ({ salaryComponentId: line.salaryComponent.id, monthlyAmount: line.monthlyAmount })),
          },
          ...(eps && { epsMember: eps.member }),
          // the planned pay of the later stages - pre-fills each stage's review (2026-12-12)
          stagePays: candidate.stagePays.flatMap((s) =>
            s.stage === 'TRAINEE'
              ? []
              : [{ stage: s.stage, annualCtc: s.annualCtc, performancePayAnnual: s.performancePayAnnual, currency: candidate.ctcCurrency, lines: s.lines.map((l) => ({ salaryComponentId: l.salaryComponent.id, monthlyAmount: l.monthlyAmount })) }],
          ),
          // HR's fitness declaration and the pre-employment medical stay with the employee (restrictions matter for
          // placement); a report not in yet is recorded on the employee later (2026-12-14)
          medicalDeclaration:
            candidate.medicalDeclaration && candidate.medicalDeclaredAt && candidate.medicalDeclaredById !== null
              ? { declaration: candidate.medicalDeclaration, note: candidate.medicalDeclarationNote, declaredAt: candidate.medicalDeclaredAt, declaredById: candidate.medicalDeclaredById }
              : null,
          preEmploymentMedical: candidate.medicalResult
            ? {
                result: candidate.medicalResult,
                examDate: candidate.medicalExamDate,
                examiner: candidate.medicalExaminer,
                restrictions: candidate.medicalRestrictions,
              }
            : null,
        },
        actorId,
        tx,
      )
      copies = await employeeDocumentsService.addMovedDocuments(created, documents, actorId, tx)
      await documentsService.removeAfterJoining(input.candidateId, tx)
      // still ACCEPTED (a withdrawal at the same moment wins - nothing of the joining is saved)
      if (!(await joiningRepository.markJoined(input.candidateId, created.id, actorId, tx))) {
        throw new ORPCError('CONFLICT', { message: 'This candidate was changed a moment ago. Please reload the page and try again.' })
      }
      // the holiday list followed from the date of joining (2026-11-24)
      if (input.holidayListId) await attendanceService.giveHolidayListOnJoining(created.id, input.holidayListId, input.dateOfJoining, actorId, tx)
      // the background checks (some may still be running) belong to the employee from now on
      await backgroundChecksService.linkToEmployee(input.candidateId, created.id, actorId, tx)
      temporaryPassword = await accountsService.createJoinerLogin(created.id, actorId, tx)
      // the tasks other teams do for the new employee (e-mail ID, laptop, ID card...), due from the date of joining
      joiningTasks = await joiningTasksService.createPlannedTasks(created.id, input.dateOfJoining, taskPlan, actorId, tx)
      return created
    })
  } catch (error) {
    await employeeDocumentsService.deleteFiles(copies)
    throw error
  }
  await documentsService.deleteFilesAfterJoining(documents)
  const attendancePending = await attendanceService.syncOpenCycleForEmployees([employee.id], input.dateOfJoining).then(
    () => false,
    (error: unknown) => {
      console.error(`[joining] attendance sync failed for employee ${employee.id}:`, error)
      return true
    },
  )

  // the login goes to the employee's personal e-mail; without one (or if the e-mail fails) HR sees the temporary
  // password once and hands it over
  const { emailedTo } = await accountsService.emailNewLogin(employee.employeeCode, temporaryPassword).catch((error: unknown) => {
    console.error(`[joining] login delivery could not be checked for employee ${employee.id}:`, error)
    return { emailedTo: null }
  })
  // the appointment letter (2026-11-16) - never stops the joining; without a ready template HR issues it later
  const appointmentLetter = await employeeLettersService.issueAppointmentOnJoining(employee.employeeCode, actorId, input.appointmentTemplateId)
  return {
    employeeCode: employee.employeeCode,
    appointmentLetter,
    // how many joining tasks were made
    joiningTasks,
    attendancePending,
    candidate: await candidatesService.getCandidateDetails(input.candidateId, viewer),
    login: { emailedTo, temporaryPassword: emailedTo ? null : temporaryPassword },
  }
}
