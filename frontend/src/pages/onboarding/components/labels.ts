import type { Tone } from '@/components/Pill'
import type { client } from '@/lib/orpc'
import { formatDate, toDateInput, todayDay } from '@/lib/utils'

// Display labels for every backend enum used on the onboarding page. The keys are typed from the API, so a
// renamed or added value in the backend shows up here as a TypeScript error.

export type Candidate = Awaited<ReturnType<typeof client.candidates.get>>

// Readable candidate reference for lists, search, and the candidate header (e.g. 10 -> PRE0010).
export const candidateCode = (id: number) => `PRE${String(id).padStart(4, '0')}`

// Where a candidate is placed - for useAccess().covers('ONBOARDING', 'WRITE', ...): the backend lets Onboarding Edit change
// only candidates its data access covers, so the buttons follow the same (not only can('ONBOARDING', 'WRITE'))
export const candidatePlace = (c: { company: { id: number }; plant: { id: number }; department: { id: number } | null }) => ({
  companyId: c.company.id,
  plantId: c.plant.id,
  departmentId: c.department?.id ?? null,
})
export type CandidateRow = Awaited<ReturnType<typeof client.candidates.list>>[number]
export const HIRING_STAGES = ['Reporting Manager', 'HOD', 'HR Head', 'CEO'] as const
export function hiringState(c: Pick<CandidateRow, 'status' | 'hiringApproval'>): 'review' | 'attention' | 'ready' | null {
  if (c.status !== 'DRAFT' && c.status !== 'LOI_ACCEPTED') return null
  if (!c.hiringApproval || c.hiringApproval.heldReason) return 'attention'
  if (c.hiringApproval.status === 'PENDING') return 'review'
  return c.hiringApproval.status === 'APPROVED' ? 'ready' : 'attention'
}
export function hiringStatus(c: Pick<CandidateRow, 'status' | 'hiringApproval'>) {
  const a = c.hiringApproval
  if (a?.heldReason) return 'Approval paused'
  if (!a) return 'Approval not submitted'
  if (a.status === 'PENDING') return `Awaiting ${HIRING_STAGES[a.stage ?? -1] ?? 'approval'}`
  if (a.status === 'APPROVED') return 'Approved'
  if (a.status === 'SENT_BACK') return 'Returned for changes'
  if (a.status === 'REJECTED') return 'Approval rejected'
  return 'New review needed'
}
export type CandidateStatus = Candidate['status']
export type JoiningForm = Awaited<ReturnType<typeof client.candidates.joiningForm.get>>
export type CandidateDocument = Awaited<ReturnType<typeof client.candidates.documents.list>>[number]
export type BackgroundCheck = Awaited<ReturnType<typeof client.candidates.backgroundChecks.list>>[number]
export type OfferLetter = Awaited<ReturnType<typeof client.candidates.offerLetters.list>>[number]
export type SalaryComponent = Awaited<ReturnType<typeof client.organization.salaryComponents.list>>[number]

export { type Option, toOptions } from '@/lib/form-values'

export const STATUS_LABEL: Record<CandidateStatus, string> = {
  DRAFT: 'Draft',
  OFFERED: 'Offer sent',
  // the formal offer or, skipping it, the joining form comes next (2026-12-13)
  LOI_ACCEPTED: 'LOI accepted',
  ACCEPTED: 'Accepted · pre-joining',
  JOINED: 'Joined',
  DECLINED: 'Declined',
  EXPIRED: 'Expired',
  WITHDRAWN: 'Withdrawn',
  BACKED_OUT: 'Backed out',
  NO_SHOW: 'No-show',
}
export const CLOSED_STATUSES: CandidateStatus[] = ['DECLINED', 'EXPIRED', 'WITHDRAWN', 'BACKED_OUT', 'NO_SHOW']

// A letter was sent and no full offer yet: it is the Letter of Intent (2026-11-16 - the full offer gets its number when
// sent, and no Letter of Intent can follow it)
export const loiOut = (c: { status: CandidateStatus; offerNumber: string | null }) => c.status === 'OFFERED' && !c.offerNumber
// The status as shown: "Letter of Intent sent" while the LOI is out
export const statusLabel = (c: { status: CandidateStatus; offerNumber: string | null }) => (loiOut(c) ? 'Letter of Intent sent' : STATUS_LABEL[c.status])

// The two letters sent to a candidate
export type SentKind = 'LETTER_OF_INTENT' | 'OFFER_LETTER'
// A candidate's way from the Letter of Intent to the joining day - the progress bar of each row on the onboarding page, of
// the candidate's page (and their skeletons). The Letter of Intent is not the offer (2026-12-13 - "Offer sent" showed once
// the LOI went out): each has its own sent / accepted steps
export const PROGRESS_STEPS = ['LOI sent', 'LOI accepted', 'Offer sent', 'Offer accepted', 'Joining form signed', 'Joining confirmed', 'Joined'] as const
// an offer sent straight, before Letters of Intent (no LOI number, an offer number), has no LOI steps
export const viaLoi = (r: { loiNumber: string | null; offerNumber: string | null }) => !!r.loiNumber || !r.offerNumber
// a letter is out while the candidate is past DRAFT - a material edit sends it back to draft, to be sent again; the offer
// once it has its number (given when sent) and a sending time (the Letter of Intent's sending fills offerSentAt too)
export const loiSent = (r: { loiNumber: string | null; status: CandidateStatus }) => !!r.loiNumber && r.status !== 'DRAFT'
export const offerSent = (r: { offerNumber: string | null; offerSentAt: Date | null }) => !!r.offerNumber && !!r.offerSentAt
// HR went straight to the joining form after the accepted Letter of Intent (the offer is optional - the user, 2026-12-13):
// accepted with an LOI number and no offer number
export const offerSkipped = (r: { loiNumber: string | null; offerNumber: string | null; acceptedAt: Date | null }) => !!r.loiNumber && !r.offerNumber && !!r.acceptedAt

// How far a candidate is on their steps (PROGRESS_STEPS, without the LOI's for an offer sent straight), and what comes
// next in words (the onboarding list and the candidate's page)
type ProgressOf = Pick<
  CandidateRow,
  'status' | 'loiNumber' | 'loiAcceptedAt' | 'offerNumber' | 'offerSentAt' | 'acceptedAt' | 'joiningFormSubmittedAt' | 'joiningFormReturnedAt' | 'joiningConfirmedAt' | 'closedAt' | 'employee'
> & { hiringApproval?: CandidateRow['hiringApproval'] }
export function progressOf(r: ProgressOf): { steps: readonly string[]; done: number; next: string } {
  // a skipped offer has no offer steps (2026-12-13)
  const skipped = offerSkipped(r)
  const steps = !viaLoi(r) ? PROGRESS_STEPS.slice(2) : skipped ? [...PROGRESS_STEPS.slice(0, 2), ...PROGRESS_STEPS.slice(4)] : PROGRESS_STEPS
  if (r.status === 'JOINED') return { steps, done: steps.length, next: r.employee ? `Employee ${r.employee.employeeCode}` : 'Joined' }
  const reached = [...(viaLoi(r) ? [loiSent(r), !!r.loiAcceptedAt] : []), ...(skipped ? [] : [offerSent(r), !!r.acceptedAt]), !!r.joiningFormSubmittedAt, !!r.joiningConfirmedAt]
  const found = reached.indexOf(false)
  const done = found === -1 ? reached.length : found
  return { steps, ...nextOf(r, done) }
}
// after an accepted Letter of Intent: the formal offer, or the joining form instead - only while no offer was sent (2026-12-13)
const afterLoi = (r: { offerNumber: string | null }) => (r.offerNumber ? 'Next: send the revised offer' : 'Next: send the offer or the joining form')
function nextOf(r: ProgressOf, done: number): { done: number; next: string } {
  if (CLOSED_STATUSES.includes(r.status)) return { done, next: `Closed ${r.closedAt ? formatDate(r.closedAt) : ''}`.trim() }
  if ((r.status === 'DRAFT' || r.status === 'LOI_ACCEPTED') && 'hiringApproval' in r) {
    const state = hiringState({ status: r.status, hiringApproval: r.hiringApproval ?? null })
    return { done, next: state === 'ready' ? r.status === 'LOI_ACCEPTED' ? afterLoi(r) : 'Next: send Letter of Intent'
      : state === 'review' ? hiringStatus({ status: r.status, hiringApproval: r.hiringApproval ?? null })
      : r.hiringApproval?.heldReason ? 'Next: repair approval route' : r.hiringApproval ? 'Next: review and resubmit' : 'Next: choose approvers' }
  }
  if (r.status === 'DRAFT') return { done, next: 'Next: complete hiring approval' }
  if (r.status === 'OFFERED') return { done, next: loiOut(r) ? 'Waiting for the LOI answer' : 'Waiting for the answer' }
  if (r.status === 'LOI_ACCEPTED') return { done, next: afterLoi(r) }
  if (!r.joiningFormSubmittedAt) return { done, next: r.joiningFormReturnedAt ? 'Joining form sent back' : 'Next: joining form' }
  if (!r.joiningConfirmedAt) return { done, next: 'Next: confirm the joining' }
  return { done, next: 'Ready to join' }
}

// The list has the latest review stage, but only the detail page can verify the terms and online acceptance.
export function candidateNextStep(r: CandidateRow) {
  const approval = r.hiringApproval
  const hr = (action: string) => ({ owner: 'HR', action })
  const candidate = (action: string) => ({ owner: 'Candidate', action })
  if (r.status === 'DRAFT' || r.status === 'LOI_ACCEPTED') {
    if (!approval) return hr('Choose approvers and submit the terms')
    if (approval.heldReason) return hr('Check the approval route')
    if (approval.status === 'PENDING') {
      const owner = HIRING_STAGES[approval.stage ?? -1]
      return owner ? { owner, action: 'Review hiring terms' } : { owner: '', action: 'Reviewer unavailable · Check approval details' }
    }
    if (approval.status === 'APPROVED') {
      return hr(r.status === 'LOI_ACCEPTED' && !r.offerNumber ? 'Send the formal offer, or skip it and send the joining form'
        : r.status === 'LOI_ACCEPTED' || r.loiAcceptedAt || r.offerNumber
        ? 'Verify LOI acceptance and formal offer terms'
        : 'Check terms before sending the Letter of Intent (LOI)')
    }
    if (approval.status === 'REJECTED') return hr('Review the rejection reason')
    if (approval.status === 'SENT_BACK') return hr('Address feedback and resubmit')
    return hr('Check terms and request a new review')
  }
  if (r.status === 'OFFERED') return candidate(loiOut(r) ? 'Respond to the LOI' : 'Respond to the formal offer')
  if (r.status === 'ACCEPTED') {
    if (!r.joiningFormSubmittedAt) {
      if (!r.personalEmail) return hr('Complete the joining form and collect a paper signature')
      if (r.joiningFormReturnedAt) return candidate('Correct and resubmit the joining form')
      if (!r.joiningFormOpenedAt) return hr('Send the joining form link')
      return candidate('Complete and sign the joining form')
    }
    return hr(r.joiningConfirmedAt ? 'Review the joining checklist' : 'Verify documents and confirm joining')
  }
  return { owner: '', action: progressOf(r).next }
}

export const SENT_KIND: Record<SentKind, string> = { LETTER_OF_INTENT: 'Letter of Intent', OFFER_LETTER: 'Offer letter' }

export const SALUTATION: Record<NonNullable<Candidate['salutation']>, string> = { MR: 'Mr.', MS: 'Ms.', MRS: 'Mrs.', DR: 'Dr.' }

export const JOINING_TYPE: Record<Candidate['joiningType'], string> = {
  REGULAR: 'Regular',
  CONSULTANT_INTERN: 'Consultant & Intern',
  OVERSEAS: 'Overseas',
}
export const EMPLOYMENT_TYPE: Record<Candidate['employmentType'], string> = {
  PERMANENT: 'Permanent',
  CONTRACT: 'Contract',
  TRAINEE: 'Trainee / Intern',
  CONSULTANT: 'Consultant',
  APPRENTICE: 'Apprentice',
}
// Which employment types go with which joining type - the server checks the same (candidates.service EMPLOYMENT_TYPES_FOR)
export const EMPLOYMENT_TYPES_FOR: Record<Candidate['joiningType'], Candidate['employmentType'][]> = {
  REGULAR: ['PERMANENT', 'CONTRACT'],
  CONSULTANT_INTERN: ['CONSULTANT', 'TRAINEE', 'APPRENTICE'],
  OVERSEAS: ['PERMANENT', 'CONTRACT', 'CONSULTANT', 'TRAINEE'],
}
// Fixed-period engagements: the offer needs a contract end date (a consultant's is optional, a permanent one has none)
// (a trainee's offer has training months instead of a contract end - employment stages, 2026-12-12)
export const FIXED_PERIOD: Candidate['employmentType'][] = ['CONTRACT', 'APPRENTICE']
export const WORKFORCE: Record<Candidate['workforceCategory'], string> = {
  WHITE_COLLAR: 'White collar (staff)',
  BLUE_COLLAR: 'Blue collar (plant)',
}
export const MEDICAL_RESULT: Record<NonNullable<Candidate['medicalResult']>, string> = {
  FIT: 'Fit',
  FIT_WITH_RESTRICTIONS: 'Fit with restrictions',
  UNFIT: 'Unfit',
}
export const DOCUMENT_TYPE: Record<CandidateDocument['type'], string> = {
  PHOTO: 'Photograph',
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
  BANK_PROOF: 'Bank proof (cheque / passbook)',
  BGV_CONSENT_FORM: 'BGV consent form (signed)',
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
export const VERIFICATION: Record<CandidateDocument['verificationStatus'], string> = {
  PENDING: 'To verify',
  VERIFIED: 'Verified',
  REJECTED: 'Rejected',
}
export const BGV_TYPE: Record<BackgroundCheck['type'], string> = {
  IDENTITY: 'Identity',
  ADDRESS: 'Address',
  EDUCATION: 'Education',
  EMPLOYMENT: 'Previous employment',
  CRIMINAL: 'Criminal record',
  REFERENCE: 'Reference',
}
export const BGV_STATUS: Record<BackgroundCheck['status'], string> = {
  IN_PROGRESS: 'In progress',
  CLEAR: 'Clear',
  DISCREPANCY: 'Discrepancy',
  FAILED: 'Failed',
}


// The joining day is today or gone - a confirmation call is no longer possible (the API refuses it)
export function joiningDayCome(c: { proposedJoiningDate: Date }) {
  return toDateInput(c.proposedJoiningDate) <= toDateInput(todayDay())
}

// Accepted but not joined, and the joining day is gone (the date has probably moved)
export function joiningDatePassed(c: { status: string; proposedJoiningDate: Date }) {
  return c.status === 'ACCEPTED' && toDateInput(c.proposedJoiningDate) < toDateInput(todayDay())
}

export function fullName(c: { firstName: string; middleName: string | null; lastName: string | null }) {
  return [c.firstName, c.middleName, c.lastName].filter(Boolean).join(' ')
}

// Colour of each status pill (see Pill.tsx)

export const STATUS_TONE: Record<CandidateStatus, Tone> = {
  DRAFT: 'neutral',
  OFFERED: 'info',
  LOI_ACCEPTED: 'info',
  ACCEPTED: 'gold',
  JOINED: 'positive',
  DECLINED: 'negative',
  EXPIRED: 'neutral',
  WITHDRAWN: 'negative',
  BACKED_OUT: 'negative',
  NO_SHOW: 'negative',
}

export const VERIFICATION_TONE: Record<CandidateDocument['verificationStatus'], Tone> = {
  PENDING: 'warning',
  VERIFIED: 'positive',
  REJECTED: 'negative',
}

export const BGV_TONE: Record<BackgroundCheck['status'], Tone> = {
  IN_PROGRESS: 'warning',
  CLEAR: 'positive',
  DISCREPANCY: 'warning',
  FAILED: 'negative',
}

// The joining day's checklist in two parts: what the candidate gives (HR may help), and what HR does on the joining day
// (JoiningDialog and its skeleton)
export const CHECK_GROUPS = [
  { who: 'CANDIDATE', title: 'From the candidate', help: 'The joining form and their own document copies - HR verifies the copies.' },
  { who: 'HR', title: 'HR on the joining day', help: 'The medical result, and the printed forms signed by the candidate on paper.' },
] as const
