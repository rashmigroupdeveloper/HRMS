import type { Tone } from '@/components/Pill'
import type { AccessArea, AccessLevel } from '@/hooks/useAccess'
import type { client } from '@/lib/orpc'

// Types of the roles page, taken from the API (never written by hand).
type RolesList = Awaited<ReturnType<typeof client.accounts.roles.list>>
export type Role = RolesList['roles'][number]
export type AreaInfo = RolesList['areas'][number]
export type RoleAccess = Role['access']
export type Account = Awaited<ReturnType<typeof client.accounts.list>>['items'][number]

// What the three choices per area are called on screen
export const LEVEL_LABEL: Record<AccessLevel | 'NONE', string> = { NONE: 'No access', READ: 'View', WRITE: 'Edit' }
export const LEVEL_TONE: Record<AccessLevel | 'NONE', Tone> = { NONE: 'neutral', READ: 'info', WRITE: 'positive' }

// A role's data access in a few words: "RML · 1104 RML 6 (Edit)", "All companies", "3 slices"
export function describeDataAccess(rows: Account['roles'][number]['dataAccess'], isSuperAdmin: boolean) {
  if (isSuperAdmin) return 'Everything'
  if (rows.length === 0) return 'No data access'
  if (rows.length > 1) return `${rows.length} slices`
  const row = rows[0]!
  const where = [row.company ?? 'All companies', row.plant, row.department].filter(Boolean).join(' · ')
  return `${where} (${LEVEL_LABEL[row.level]})`
}

export const ACCOUNT_STATUS: Record<Account['status'], { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Active', tone: 'positive' },
  ON_NOTICE: { label: 'On notice', tone: 'warning' },
  EXITED: { label: 'Exited - cannot log in', tone: 'negative' },
}

// Presentation groups only. "All areas" always includes new API areas even before they are grouped here.
export const ACCESS_GROUPS: { id: string; label: string; areas: AccessArea[] }[] = [
  { id: 'people', label: 'People & pay', areas: ['EMPLOYEES', 'EMPLOYEE_PERSONAL_DETAILS', 'EMPLOYEE_IDS_BANK', 'EMPLOYEE_DOCUMENTS', 'SALARY', 'MEDICAL', 'JOB_CHANGE_REQUEST', 'SALARY_CHANGE_REQUEST', 'JOB_CHANGE_APPROVAL', 'PAYROLL', 'PAYROLL_PAYMENTS', 'STATUTORY_DEPOSITS'] },
  { id: 'work', label: 'Time & tasks', areas: ['ONBOARDING', 'ATTENDANCE', 'ATTENDANCE_SETUP', 'LEAVE', 'JOINING_TASKS', 'JOINING_TASK_TYPES'] },
  { id: 'admin', label: 'Administration', areas: ['ORGANIZATION', 'HOD_APPOINTMENTS', 'LETTER_TEMPLATES', 'APPROVAL_CHAINS', 'ACCESS', 'CHANGE_HISTORY'] },
]

// --- Logins in bulk (A2, 2026-12-10) - the texts of the drawer, shared with its skeletons
// (skeletons/access/BulkLoginCandidatesSkeleton): change both together. The outcomes follow the backend's
// (accounts/bulk-logins/bulk-logins.service.ts).
export type LoginCandidates = Awaited<ReturnType<typeof client.accounts.bulkLogins.candidates>>
export type LoginCandidate = LoginCandidates['items'][number]
export type BulkLoginItem = Awaited<ReturnType<typeof client.accounts.bulkLogins.create>>['items'][number]
export type LoginSheetItem = Awaited<ReturnType<typeof client.accounts.bulkLogins.sheetCheck>>['items'][number]

export const BULK_LOGINS_TITLE = 'Logins in bulk'
export const BULK_LOGINS_NOTE =
  'Each person gets a login with a temporary password by e-mail - the work e-mail, else the personal one - and must choose their own at the first sign-in. The passwords are not shown here. No role is given: give roles afterwards on this page.'

// the people without a login (after the tick box column)
export const WITHOUT_LOGIN = 'without a login'
export const CANDIDATE_HEADS = ['Employee', 'Company · plant · department', 'Password goes to'] as const
// (classes, not styles: on a phone the place column is hidden and the name takes what is left)
export const CANDIDATE_WIDTHS = ['', 'max-sm:hidden sm:w-[38%]', 'w-[46%] sm:w-[32%]'] as const
export const SEND_TO: Record<NonNullable<LoginCandidate['sendTo']>, string> = { WORK: 'Work e-mail', PERSONAL: 'Personal e-mail' }
export const NO_ADDRESS = 'No e-mail - one by one'

// an Excel list of employee codes, checked
export const SHEET_TILES = ['Can get a login', 'Left out', 'To correct'] as const
export const SHEET_ITEM_HEADS = ['Row', 'Employee', 'What happens', 'Why'] as const
export const SHEET_ITEM_WIDTHS = ['9%', '28%', '18%', '45%'] as const
export const SHEET_OUTCOME: Record<LoginSheetItem['outcome'], readonly [string, Tone]> = {
  READY: ['Gets a login', 'positive'],
  SKIPPED: ['Left out', 'neutral'],
  PROBLEM: ['To correct', 'negative'],
}

// why someone of a run did not get a login
export const NOT_CREATED: Record<Exclude<BulkLoginItem['outcome'], 'CREATED'>, string> = {
  NOBODY: 'No such employee (or outside your access)',
  HAS_LOGIN: 'Already has a login',
  CANNOT_LOG_IN: 'Has left - cannot log in',
  NO_ADDRESS: 'No e-mail address - give this login one by one',
}
