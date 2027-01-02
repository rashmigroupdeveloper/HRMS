import { Banknote, Calculator, CalendarMinus, ClipboardCheck, ListChecks, Lock, type LucideIcon, ReceiptText, ShieldAlert, SlidersHorizontal, Stamp, Users } from 'lucide-react'
import type { client } from '@/lib/orpc'
import { todayDay } from '@/lib/utils'
import { PEOPLE_FLAGS, type RUN_KIND } from './payroll-labels'
import { stepsDone } from './payroll-month'

export type RunView = Awaited<ReturnType<typeof client.payroll.get>>

// The steps of a pay run (2027-01-02), named and marked as on the Payroll page's card, with the two only a run has: its
// warnings and, for a final settlement, the leaver's clearance
export const RUN_STEP = {
  LOCK: { label: 'Lock attendance', icon: Lock },
  INPUTS: { label: 'Close inputs', icon: ListChecks },
  PAY: { label: 'Work out pay', icon: Calculator },
  CHECKS: { label: 'Check warnings', icon: ShieldAlert },
  CLEARANCE: { label: 'Record clearance', icon: ClipboardCheck },
  APPROVE: { label: 'Approve', icon: Stamp },
  PAYSLIPS: { label: 'Release payslips', icon: ReceiptText },
  SALARIES: { label: 'Pay salaries', icon: Banknote },
} as const satisfies Record<string, { label: string; icon: LucideIcon }>
export type RunStepKey = keyof typeof RUN_STEP
// beside RUN_FIGURES, in their order
export const RUN_FIGURE_ICONS: LucideIcon[] = [Users, CalendarMinus, SlidersHorizontal, ShieldAlert, Banknote]

// the People tab's filter, as the page's address names it (?show=)
export type PeopleFlag = (typeof PEOPLE_FLAGS)[number]['value']
export const flagOf = (text: string | null): PeopleFlag => PEOPLE_FLAGS.find((f) => f.value === text)?.value ?? ''

// a monthly run and held salaries take their days from the locked month; a settlement before the lock, and bonus or
// supplementary runs take none
export const needsLock = (kind: keyof typeof RUN_KIND) => kind === 'REGULAR' || kind === 'HELD'
// `pays`: the viewer has Payroll payments over the company
export const runStepsOf = (kind: keyof typeof RUN_KIND, pays: boolean): RunStepKey[] => [
  ...(needsLock(kind) ? (['LOCK'] as const) : []),
  'INPUTS',
  'PAY',
  'CHECKS',
  ...(kind === 'SETTLEMENT' ? (['CLEARANCE'] as const) : []),
  'APPROVE',
  'PAYSLIPS',
  ...(pays ? (['SALARIES'] as const) : []),
]

const DRAFT_WAITS: Partial<Record<RunStepKey, string>> = { LOCK: 'Attendance open', INPUTS: 'Inputs open', PAY: 'Pay to work out', CHECKS: 'Warnings to check', CLEARANCE: 'Clearance to record', APPROVE: 'To send' }

// What stops sending and has a step of its own says so there. Whatever else the server names (backend payroll.service
// getRun) is shown above the pay - a new reason too, so none goes unseen.
const HAS_A_STEP = [/^Work out the pay first/, /^Close the inputs/, /^The attendance month is not locked/, /^Record the clearance first/, /cannot be worked out/, /to work out again$/, /not acknowledged$/]
export const otherBlockers = (run: RunView) => (run.canChange ? run.blockers.filter((b) => !HAS_A_STEP.some((known) => known.test(b))) : [])

// Where each step of a run stands, and the one to light: the first that is not done and that this viewer can do now, else
// the first not done. Inputs, pay, approval and payslips follow the one rule the Payroll page's rows use (stepsDone); here
// a draft's pay is done only while it is still right - everyone's worked out, nothing changed after it.
// `seesLock`: may open the month's lock review.
export function planOf(run: RunView, { pays, seesLock }: { pays: boolean; seesLock: boolean }) {
  const sent = run.status !== 'DRAFT'
  const [inputs, worked, approved, released] = stepsDone({ ...run, payslipsReleasedAt: run.payslips?.releasedAt ?? null })
  const toWorkOut = !sent && (!worked || !!run.daysOutdated || !!run.peopleToWorkOutAgain || !run.classificationsVerified)
  const stuck = sent ? 0 : (run.peopleHeld ?? 0)
  const paid = sent || (worked && !toWorkOut && stuck === 0)
  const locked = !needsLock(run.kind) || run.attendanceLocked
  const state: Record<RunStepKey, { done: boolean; can: boolean }> = {
    LOCK: { done: sent || run.attendanceLocked, can: seesLock && run.attendanceTo < todayDay() },
    INPUTS: { done: inputs, can: run.canChange },
    PAY: { done: paid, can: toWorkOut ? run.canChange && locked : stuck > 0 },
    CHECKS: { done: sent || (paid && run.openWarnings === 0), can: run.openWarnings > 0 },
    CLEARANCE: { done: sent || !!run.settlement?.cleared, can: run.canChange },
    APPROVE: { done: approved, can: run.canSend || (run.status === 'IN_APPROVAL' && !!run.approval) },
    PAYSLIPS: { done: released, can: run.classificationsVerified && !!run.payslips?.canRelease },
    SALARIES: { done: !!run.payments && run.payments.paid === run.payments.total, can: !!run.payments },
  }
  const steps = runStepsOf(run.kind, pays).map((key) => ({ key, ...state[key] }))
  const first = steps.findIndex((s) => !s.done)
  const open = steps.findIndex((s) => !s.done && s.can)
  const now = open === -1 ? first : open
  // the lit button works the pay out (the page's title row then does not repeat it)
  // (`waits`: the first thing a draft waits for, whoever does it - its pill)
  return { steps, now, waits: sent || first === -1 ? null : DRAFT_WAITS[steps[first]!.key], toWorkOut, stuck, locked, litPay: steps[now]?.key === 'PAY' && toWorkOut && state.PAY.can }
}
export type RunPlan = ReturnType<typeof planOf>
