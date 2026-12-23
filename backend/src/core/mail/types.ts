import { ApprovalFeature } from '../db/prisma.js'

// Every kind of e-mail the system sends (the user, 2026-12-22): each has a switch on the E-mail settings page
// (MailSwitch - no row = on). An e-mail names its kind (`Mail.kind`), so a new e-mail cannot be written without one.
// `alwaysOn`: the sign-in e-mails - no switch, and they still reach an address on the "never e-mail" list (a person
// must be able to reset their own password). `perFeature`: the approval service's notices, switched for each kind of
// request on its own ("To approve" of a hiring review apart from "To approve" of a leave) - their key is
// "<notice>:<feature>". Adding a kind: a line here; the page lists it by itself.

export const MAIL_GROUPS = ['Approvals', 'Hiring review', 'Candidates', 'Onboarding reminders', 'Employees', 'Payroll', 'Sign-in'] as const
export type MailGroup = (typeof MAIL_GROUPS)[number]

type MailTypeInfo = { group: MailGroup; label: string; about: string; alwaysOn?: true; perFeature?: true }

export const MAIL_TYPES = {
  APPROVAL_TO_APPROVE: { group: 'Approvals', label: 'To approve', about: 'To the approver when a request reaches their step.', perFeature: true },
  APPROVAL_REMINDER: { group: 'Approvals', label: 'Reminder', about: 'To the approver each time the step\u2019s time limit passes.', perFeature: true },
  APPROVAL_HELD: { group: 'Approvals', label: 'Held', about: 'To whoever raised it and to those who edit approval chains, when nobody can decide a step.', perFeature: true },
  APPROVAL_RESULT: { group: 'Approvals', label: 'Result', about: 'To whoever raised it: approved, rejected or expired.', perFeature: true },
  APPROVAL_SENT_BACK: { group: 'Approvals', label: 'Sent back', about: 'To whoever raised it, when an approver sends it back for a correction.', perFeature: true },

  HIRING_TERMS_CHANGED: { group: 'Hiring review', label: 'Terms changed', about: 'To the approvers who already approved, when the offer or its approved vacancy changes during the review.' },
  HIRING_DOCUMENT_REJECTED: { group: 'Hiring review', label: 'Review document rejected', about: 'To the HR person who sent the review, when the HR Head rejects one of its documents.' },

  CANDIDATE_LETTER: { group: 'Candidates', label: 'Letter of Intent / offer letter', about: 'To the candidate (and the colleagues HR copies) with the letter attached, when HR sends it.' },
  CANDIDATE_ACCEPTANCE: { group: 'Candidates', label: 'Acceptance copy', about: 'To the candidate with the accepted letter attached, when they accept online.' },
  CANDIDATE_ANSWERED: { group: 'Candidates', label: 'Candidate accepted / declined', about: 'To the HR person who added the candidate, the one who sent the letter and the HR Head of the hiring review, with the colleagues HR copied on the letter in Cc, when the candidate accepts or declines online.' },
  CANDIDATE_JOINING_FORM: { group: 'Candidates', label: 'Joining form link', about: 'To the candidate when HR sends the joining form, or sends it back to be updated.' },
  CANDIDATE_DOCUMENT_REUPLOAD: { group: 'Candidates', label: 'Upload a document again', about: 'To the candidate when HR rejects a document they uploaded.' },
  JOINING_FORM_SUBMITTED: { group: 'Candidates', label: 'Joining form submitted', about: 'To the HR person who sent the offer, when the candidate submits the joining form.' },

  JOINING_NOT_CONFIRMED: { group: 'Onboarding reminders', label: 'Joining not confirmed', about: 'Daily at 08:30 to HR with Onboarding Edit: candidates joining in the next 3 days whose joining is not confirmed.' },
  BACKGROUND_CHECKS_OPEN: { group: 'Onboarding reminders', label: 'Background checks still open', about: 'Mondays at 09:00 to HR with Onboarding Edit: background checks still open after joining.' },
  JOINING_TASKS_DUE: { group: 'Onboarding reminders', label: 'Joining tasks due', about: 'Daily at 09:00 to each task\u2019s person (tasks given to nobody: to HR with Onboarding Edit): tasks due today or overdue.' },

  PROBATION_REVIEW_DUE: { group: 'Employees', label: 'Probation / training review due', about: 'Daily at 08:00, 30, 14 and 7 days before a review is due: to everyone with Probation reviews Edit covering the employee and to their reporting manager.' },
  EMPLOYEE_LETTER: { group: 'Employees', label: 'Employee letters', about: 'To the employee with the letter attached: appointment, confirmation, relieving, experience and other letters HR issues.' },
  JOB_CHANGE_EFFECTIVE: { group: 'Employees', label: 'Job or salary change in force', about: 'To the employee on the day an approved job change or salary revision takes effect (never the figures).' },
  LEAVE_HOLIDAY_CHANGE: { group: 'Employees', label: 'Leave changed by a holiday', about: 'To the employee when their leave is counted again or cancelled because a holiday or weekly off changed.' },
  SHIFT_SWAPPED: { group: 'Employees', label: 'Shift swapped', about: 'To the colleague whose shift was swapped, once the swap is approved.' },

  PAYSLIP_READY: { group: 'Payroll', label: 'Payslip ready', about: 'To each employee of a pay run when HR releases its payslips - a link, never the PDF.' },
  CTC_STATEMENT: { group: 'Payroll', label: 'CTC statement ready', about: 'To the employee when their annual CTC statement is issued - a link, never the PDF.' },
  STATUTORY_DEPOSITS_DUE: { group: 'Payroll', label: 'Statutory deposits due', about: 'Daily at 09:00 to those with Statutory deposits Edit over the whole company: deposits due, overdue or short.' },

  PASSWORD_RESET_CODE: { group: 'Sign-in', label: 'Password reset code', about: 'To the employee who asks for "Forgot password".', alwaysOn: true },
  CANDIDATE_CODE: { group: 'Sign-in', label: 'Candidate one-time code', about: 'To the candidate when they open their letter or joining form link.', alwaysOn: true },
  NEW_LOGIN: { group: 'Sign-in', label: 'New login', about: 'To a new employee or a login made in bulk, with the temporary password.', alwaysOn: true },
} as const satisfies Record<string, MailTypeInfo>

export type MailType = keyof typeof MAIL_TYPES
export type ApprovalNotice = { [T in MailType]: (typeof MAIL_TYPES)[T] extends { perFeature: true } ? T : never }[MailType]

// What an e-mail says it is - and the key of its switch
export type MailKind = Exclude<MailType, ApprovalNotice> | `${ApprovalNotice}:${ApprovalFeature}`

const FEATURES = Object.values(ApprovalFeature) as string[]

export function typeOf(kind: string): MailType | null {
  const [type, feature, ...rest] = kind.split(':')
  if (!type || !(type in MAIL_TYPES) || rest.length) return null
  const info: MailTypeInfo = MAIL_TYPES[type as MailType]
  if (info.perFeature ? !feature || !FEATURES.includes(feature) : feature !== undefined) return null
  return type as MailType
}

// A key the E-mail settings page may switch: a kind from the list, and not one of the sign-in e-mails
export function isSwitchable(kind: string): kind is MailKind {
  const type = typeOf(kind)
  return type !== null && !(MAIL_TYPES[type] as MailTypeInfo).alwaysOn
}

export function isAlwaysOn(kind: string) {
  const type = typeOf(kind)
  return type !== null && (MAIL_TYPES[type] as MailTypeInfo).alwaysOn === true
}
