import { todayDay } from '@/lib/utils'

// Texts shared by the payroll pages and their skeletons - change both together.
export const PAYROLL_NOTE = 'Prepare, review and approve monthly pay, one company at a time.'

// The Payroll page (redesigned 2026-12-31 - the user: "the ui should not be boring", with Crextio as the reference; before
// 2026-12-18): one pay month on the whole page - its strip and figures, its six steps on the charcoal card, the last
// twelve pay months, the companies' runs step by step, and the month's other runs. Texts shared with the skeletons.
export const MONTH_FIGURES = ['People to pay', 'Companies final', 'Other runs'] as const
// the month's net pay (the user, 2026-12-31) - only for someone who may see the salaries; "so far" until every run is final
export const NET_PAY = 'Net pay'
export const NET_HINT =
  'What the month’s runs pay out after deductions - the companies’ regular runs and the other runs together, as worked out now. It changes until every run is final. A salary HR holds back is not in it. Shown only when you may see the salaries of every company in it.'
export const MONTH_STATES = { FINAL: 'Final', APPROVAL: 'In approval', DRAFT: 'Draft', NONE: 'No run yet' } as const
export const STEPS_TITLE = 'Payroll steps'
export const STEPS_HINT =
  'What a pay month needs, in order, for every company with people on its rolls: the attendance month locked (one lock for every company), a regular run for each company, its monthly inputs closed, its pay worked out from the locked attendance, the run approved, and its payslips released. The bright step is the next one to do.'
export const MONTH_STEPS = ['Lock attendance', 'Create runs', 'Close inputs', 'Work out pay', 'Approve', 'Release payslips'] as const
export const RAIL_TITLE = 'Pay months'
export const RAIL_HINT =
  'Each bar is a pay month: its height is the people in the companies’ regular runs, its parts where those runs stand. Choose a month to see it on this page. A month with only settlements, bonus or supplementary runs says how many.'
export const BOARD_TITLE = 'Companies'
export const COMPANIES_HINT =
  'Every India-payroll company your role covers in full, the one furthest behind on top. People: how many its run holds - and, where they differ, how many are on its rolls now (by their legal company). Companies with nobody on the rolls are folded away.'
export const RUNS_TITLE = 'All runs'
export const RUNS_HINT =
  'Every run of these months, newest pay month first: the companies’ regular runs, final settlements, bonus or supplementary runs and held salaries paid on their own. Runs cover a whole company - only companies your role covers in full are listed.'
export const OTHERS_TITLE = 'Other runs'
export const OTHERS_HINT = 'The month’s runs apart from the companies’ regular ones: a leaver’s final settlement, bonus or supplementary runs, and held salaries paid in a run of their own. Those not final yet come first.'
// Salaries HR holds back while the rest of the company goes on (the user, 2026-12-31)
export const HELD_TITLE = 'Held salaries'
export const HELD_HINT =
  'Salaries HR held back while everyone else’s went on. A whole salary held back is not worked out or approved with that month: pay it now in a small run of its own, or release the person in the next month’s run, which then pays both months. A payment held was worked out with everyone and only the money waits - release it on Salary payments. Whoever is held stays held in the months after, until released.'
export const HOLD_HINT =
  'Hold only the payment when the amount is right but should wait - a bank account in question, an exit not settled: PF, ESIC and tax stay on time, and it is released on Salary payments. Hold the whole salary when the amount itself is not known yet - no salary entered, attendance in question: it is worked out later, in a run of its own or with the next month, with its PF, ESIC and tax. Wages are due by law, so release it as soon as the reason is settled.'
// how a salary is held (backend holdPersonInput - change both together)
export const HOLD_WHAT = {
  PAYMENT: ['Only the payment', 'Worked out and approved with everyone, PF, ESIC and tax on time. The money waits until you release it.'],
  SALARY: ['The whole salary', 'Left out of this run. Paid later: in a run of its own, or with the next month.'],
} as const
// a run's steps, as its row shows them - and the row's columns
export const RUN_STEPS = ['Inputs', 'Pay', 'Approval', 'Payslips'] as const
export const BOARD_COLUMNS = ['Company', 'People', 'Status'] as const
// the grid of a run's row - its header row and its skeleton use the same; `RUN_ROW_NET`: with its net pay, for someone who
// may see salaries
export const RUN_ROW =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 lg:grid-cols-[minmax(0,1fr)_4.75rem_14rem_9rem_2.25rem] lg:gap-y-0 min-[88rem]:grid-cols-[minmax(0,1fr)_5rem_17rem_9.5rem_2.25rem]'
export const RUN_ROW_NET =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 lg:grid-cols-[minmax(0,1fr)_4.5rem_6.75rem_13.5rem_9rem_2.25rem] lg:gap-x-2 lg:gap-y-0 min-[88rem]:gap-x-3 min-[88rem]:grid-cols-[minmax(0,1fr)_5rem_7.5rem_15rem_9.5rem_2.25rem]'

// The run page (redesigned 2027-01-02 in the Payroll page's look): its people as a strip with its figures, its steps on the
// one charcoal card, its pay, whoever is held, and the tabs. Texts shared with its skeletons.
export const RUN_STEPS_TITLE = 'Run steps'
export const RUN_STEPS_HINT =
  'What this run needs, in order, with who did each step and when. The bright step is the next one to do, and its button goes straight to it. Warnings are worked out with the pay, so they come after it.'
export const RUN_FIGURES = ['People', 'With unpaid days', 'Inputs', 'Warnings', 'Paid'] as const
export const RUN_MONEY_LABELS = ['Earned gross', 'Deductions', 'Employer contributions'] as const
export const PAY_HINT = 'What the run pays out after deductions. The employer’s contributions are what the company pays on top of the earned gross.'
export const GOOD_TO_KNOW = 'Good to know'
export const RUN_TABS = [{ value: 'people', label: 'People' }, { value: 'inputs', label: 'Inputs' }, { value: 'arrears', label: 'Arrears' }, { value: 'variance', label: 'Variance' }, { value: 'compare', label: 'Compare' }, { value: 'checks', label: 'Checks' }, { value: 'close', label: 'Month close' }] as const

// Month-over-month variance vs the previous finalised regular run
export const VARIANCE_TITLE = 'Month-over-month variance'
export const VARIANCE_HINT = 'This run’s worked-out pay and days against an earlier finalised monthly run of the company - the last one unless you choose another - person by person, with why each differs.'
export const VARIANCE_SUMMARY_LABELS = ['Net pay Δ', 'Earned gross Δ', 'Deductions Δ', 'Headcount & days'] as const
export const VARIANCE_COLUMNS = ['Employee', 'What changed', 'Paid / LOP days', 'Earned gross', 'Deductions', 'Net pay'] as const
export const VARIANCE_WIDTHS = ['18%', '18%', '14%', '17%', '15%', '18%'] as const
export const VARIANCE_KINDS = [
  ['ALL', 'Everyone'],
  ['CHANGED', 'All changes'],
  ['INCREASED', 'Increased'],
  ['DECREASED', 'Decreased'],
  ['ADDED', 'New in run'],
  ['REMOVED', 'Not in run'],
  ['HELD', 'Not worked out'],
] as const

// Stage 7, the final settlement (approved by the user 2026-11-29) - a run of its own with a Settlement tab first
export const SETTLEMENT_RUN_TABS = [{ value: 'settlement', label: 'Settlement' }, ...RUN_TABS.filter(tab => tab.value !== 'variance' && tab.value !== 'compare')] as const
export const OFFCYCLE_RUN_TABS = RUN_TABS.filter(tab => tab.value !== 'arrears' && tab.value !== 'variance' && tab.value !== 'compare')
// held salaries paid in a run of their own: a month's full calculation for a few people
export const HELD_RUN_TABS = RUN_TABS.filter(tab => tab.value !== 'variance' && tab.value !== 'compare')
export const RUN_KIND = { REGULAR: 'Regular monthly', SETTLEMENT: 'Final settlement', BONUS: 'Bonus run', SUPPLEMENTARY: 'Supplementary run', HELD: 'Held salaries' } as const
export const SETTLEMENT_TITLE = 'Final settlement'
export const NEW_SETTLEMENT_LABEL = 'New settlement'
export const SETTLEMENT_NOTE = 'Pays the salary up to the leaving date with its PF, ESIC, professional tax and LWF - from the leaver’s days as attendance has them now (check them) - with the leaving items typed below. That month’s regular run leaves the leaver out. Sent for approval once the clearance is recorded.'
export const SETTLEMENT_FACT_LABELS = ['Leaving date', 'Joined', 'Service', 'Notice', 'Salary days here', 'PF wages a month'] as const
export const SETTLEMENT_ITEMS_TITLE = 'Leaving items'
export const SETTLEMENT_ITEM_COLUMNS = ['Item', 'Typed', 'In the settlement', 'Owed by the leaver', ''] as const
export const SETTLEMENT_ITEM_WIDTHS = ['36%', '15%', '17%', '19%', '13%'] as const
// SettlementRole (backend - change both together): what each item is and what HR types it from
export const SETTLEMENT_ROLE = {
  GRATUITY: ['Gratuity', 'Typed by HR from the service and the last wages - never reduced by a recovery'],
  LEAVE_ENCASHMENT: ['Leave encashment', 'Typed by HR from the balance of the leave that can be encashed'],
  NOTICE_PAY: ['Notice pay', 'For notice the company did not ask the leaver to work'],
  NOTICE_RECOVERY: ['Notice recovery', 'Uses the statutory deduction allowance left after other deductions. Any unpaid balance is shown as owed.'],
} as const
export const SETTLEMENT_ROLE_MISSING = 'No salary component carries this item yet - set one up on Salaries › Salary components (entered monthly, with this settlement item).'
export const CLEARANCE_TITLE = 'Notice and clearance'
export const CLEARANCE_NOTE = 'The settlement is sent for approval only once the clearance is recorded.'
export const LEAVE_BALANCE_TITLE = 'Leave balance on the leaving date'
export const NO_SALARY_DAYS_NOTE = 'No salary days here: the regular run of the leaving month paid that salary. This settlement pays the leaving items and any arrears.'

// Stage 7, arrears (approved by the user 2026-11-28) - the run's Arrears tab; the reasons follow the backend's
// ArrearNoteReason (change both together)
export const ARREARS_TITLE = 'Arrears of earlier months'
export const ARREARS_NOTE = (months: number) =>
  `"Work out pay" works each approved month of the last ${months} ${months === 1 ? 'month' : 'months'} out again from today's salary history, attendance and joining / leaving dates, and pays only the difference here, marked with its month. Changed settings never raise arrears; income tax on them is this month's.`
export const ARREAR_TILES = ['People with arrears', 'Earlier months', 'Net arrears'] as const
// the lines of one person, opened
export const ARREAR_COLUMNS = ['Component', 'It had', 'It comes to', 'Arrears'] as const
export const ARREAR_WIDTHS = ['37%', '21%', '21%', '21%'] as const
export const NOTES_TITLE = 'Not paid in this run'
export const ARREAR_NOTE = {
  OVERPAID: ['Overpaid', 'Worked out again it comes out lower - never deducted by itself; Recover takes it back in instalments, after approval'],
  NOT_IN_THIS_RUN: ['Not in this run', 'Left or moved company - owed, paid by a later run or settlement'],
  MONTH_OPEN: ['Month open', 'Its attendance is open again - its arrears come once it is locked'],
  MONTH_UNVERIFIED: ['Before classifications', 'Approved before pay runs saved each line\'s classification - not worked out again'],
  NOT_WORKED_OUT: ['Not worked out', 'Cannot be worked out again (e.g. no salary in force on a day now) - look at it'],
  // (2026-12-12: older approved months are otherwise worked out again for the person and paid)
  OLDER: ['Older', 'A salary changed from a month paid before this system, or an older month that cannot be worked out again now - handle it by hand'],
} as const
// an "Older" note's month when the change starts before the company's first approved run here
export const BEFORE_THIS_SYSTEM = 'From before this system'
export type ArrearNoteKey = keyof typeof ARREAR_NOTE

// Stage 5: where a run stands (backend PayrollRunStatus - change both together)
export const RUN_STATUS = { DRAFT: 'Draft', IN_APPROVAL: 'In approval', FINALISED: 'Final' } as const
// A run's state in one pill (the home card): final, in approval, or how far a draft is
export const runState = (r: { status: keyof typeof RUN_STATUS; computedAt: Date | null }) =>
  r.status === 'FINALISED' ? ({ label: 'Final', tone: 'positive' } as const) : r.status === 'IN_APPROVAL' ? ({ label: 'In approval', tone: 'gold' } as const) : r.computedAt ? ({ label: 'Pay worked out', tone: 'neutral' } as const) : ({ label: 'Pay to work out', tone: 'warning' } as const)
// What a run needs next, in its own words - the Payroll page's lists (2026-12-31): amber while someone has to act, gold
// while its approvers do, green once its payslips are out
export const runNeed = (r: { status: keyof typeof RUN_STATUS; computedAt: Date | null; inputsClosedAt: Date | null; payslipsReleasedAt: Date | null }) => {
  if (r.status === 'IN_APPROVAL') return { label: 'In approval', tone: 'gold' } as const
  if (r.status === 'FINALISED') return r.payslipsReleasedAt ? ({ label: 'Final', tone: 'positive' } as const) : ({ label: 'Payslips to release', tone: 'warning' } as const)
  return { label: !r.inputsClosedAt ? 'Inputs open' : r.computedAt ? 'To send' : 'Pay to work out', tone: 'warning' } as const
}
export const SEND_LABEL = 'Send for approval'
export const SEND_NOTE = 'The pay is worked out once more from the records as they are now, then sent along the pay-run approval chain. Nothing in the run can change while it waits; you never approve a run you send.'
export const FINAL_NOTE = 'Final - nothing in this run changes any more. A correction comes as arrears in a later run.'
// stage 6: the salary register and payslips
export const REGISTER_LABEL = 'Salary register'
export const REGISTER_DRAFT_HINT = 'Excel - marked DRAFT until the run is final'
export const RELEASE_LABEL = 'Release payslips'
export const RELEASE_NOTE = 'Each person’s payslip is made with this template within a few minutes, kept, and e-mailed to them as a link to Employee self-service (never attached - it shows the full bank account number and PAN). Released payslips never change. To check one first, open a person and choose Preview payslip.'
// The warnings (backend PayWarning - change both together): what it is, and why it matters
export const WARNING = {
  CANTEEN_PENDING: ['Canteen usage needs review', 'Unreleased bookings are excluded from deductions; review them in Canteen or acknowledge why they wait'],
  MOVE_PF_PENDING: ['PF details of the move not recorded', 'Moved into probation, but the PF details of the move are not recorded - no PF is deducted until HR records them in the training review'],
  NET_ZERO: ['Net pay is zero', 'Nothing to pay this month'],
  NO_BANK_ACCOUNT: ['No salary bank account', 'Their pay cannot go by bank transfer'],
  BANK_INCOMPLETE: ['Salary account incomplete', 'No IFSC or account holder - the transfer may fail'],
  BIG_CHANGE: ['Big change from last month', 'Net pay far above or below last month’s run'],
  LEAVING: ['Leaving', 'Leaves in or before this pay period - full and final settlement, wages within 2 working days'],
  ABSENT_THROUGHOUT: ['Absent throughout', 'No attendance at all in the pay period'],
  DUPLICATE_INPUT: ['Same input twice', 'The same item and amount entered twice'],
  LARGE_INPUT: ['Large input', 'An input above the monthly gross'],
  NO_PAN: ['No PAN', 'TDS without a PAN is at a higher rate; Form 130'],
  NO_UAN: ['No UAN', 'A PF member - their PF return cannot be filed'],
  NO_AADHAAR: ['No Aadhaar', 'A PF member - UAN KYC needs it'],
  NO_ESIC_NUMBER: ['No ESIC IP number', 'ESIC is deducted - their ESIC return needs the number'],
  NO_PF_UNDER_CEILING: ['No PF within the ceiling', 'Not “PF applicable” though their PF wages are within the ceiling'],
  NO_TAX_OPENING: ['No opening tax figures', 'Joined this tax year - a previous employer’s income is unknown'],
  EPS_AGE_SOON: ['EPS age limit soon', 'Reaches the EPS age limit within the months set'],
  // B1, the Labour Codes' wage rule (2026-12-10)
  ALLOWANCES_ABOVE_LIMIT: ['Allowances above the wage limit', "This month's pay outside wages is above the share the wage rule allows - the excess counts as wages (Statutory settings, Salary components)"],
} as const
export const CHECKS_HINT = 'Every warning about the run’s people must be acknowledged, with a comment the approvers see, before the run can be sent. Tick several to answer them together. Your own pay is acknowledged by a colleague.'
// (the last one only where some are acknowledged)
export const CHECK_COLUMNS = ['', 'Employee', 'Warning', 'Acknowledged'] as const
export const CHECK_WIDTHS = ['5%', '25%', '38%', '32%'] as const
export const CHECK_WIDTHS_OPEN = ['5%', '33%', '62%'] as const
export const REFRESH_LABEL = 'Refresh from employee records'
export const COMPUTE_LABEL = 'Work out pay'

// The attendance month lock on the Payroll page (moved from Attendance setup, the user 2026-12-17 - its own area, Payroll
// month lock). Its title, the (i) text and the "Lock <month>?" checks - also drawn by its skeletons, change both together.
export const LOCK_TITLE = 'Attendance month lock'
export const LOCK_HINT =
  'A locked month does not change any more - its days are not worked out again, and punches, corrections, roster days and shift changes for it are refused; a regular pay run takes its days only from a locked month. One lock for every company. A month can be locked once it is over and every day of it has had its full regularization window (with the standard window, from 04:00 on the 27th). Opening a locked month again needs a reason.'
// (the month's review page shows the same four - and regularizations waiting since 2026-12-18: once locked, they cannot
// be approved until the month is opened again)
export const LOCK_CHECKS = [
  ['Missed punches', 'days with only one punch, not fixed'],
  ['Regularizations waiting', 'regularization and on-duty requests not decided yet'],
  ['Leave waiting', 'leave applications over its days not approved yet'],
  ['Shift changes waiting', 'requests for its days not decided yet'],
  ['Unknown machine codes', 'punches not linked to an employee'],
] as const
// each check's count, in LOCK_CHECKS' order (the dark card and the lock dialog)
export const lockCounts = (c: { missedPunches: number; regularizationsWaiting: number; leaveWaiting: number; pendingShiftChanges: number; unmatchedPunches: number }) => [
  c.missedPunches,
  c.regularizationsWaiting,
  c.leaveWaiting,
  c.pendingShiftChanges,
  c.unmatchedPunches,
]
// The month's review before locking - a page of its own (the user, 2026-12-18: "locking a month is very easy and very
// little data is shown"): a summary of the whole group, then everyone's month, each day's two sessions side by side.
// Also drawn by LockReviewSkeleton - change both together.
// the month's review page (2026-12-18) - "2026-12"
export const reviewPath = (m: { year: number; month: number }) => `/manage/payroll/lock/${m.year}-${String(m.month).padStart(2, '0')}`
export const REVIEW_HINT =
  'Everyone employed at some point in this attendance month, in every company - one row a person, each day as its two sessions (I: the first half, II: the second). Check the month here before locking it. Attendance only: no salary.'
export const REVIEW_STILL_OPEN = 'Still open'
export const REVIEW_PEOPLE = 'People in the month'
export const SESSIONS_TITLE = 'The month by status'
export const SESSIONS_HINT =
  'The attendance of the people the filters list, as worked out so far, by status - in days or in sessions (each day has two, the first and the second half). In days, a day split between two statuses counts half to each (present in the morning, absent in the afternoon: half a day present, half absent). Missed punch: a working day with punches but no complete in and out - no In, no Out more than 5 minutes after the In, only blank taps, or an in / out lost outside the punch window; both sessions count (no punch at all is Absent). People with: how many people have it on at least one day - choose one to list only them below.'
// the sessions card counts in days (two sessions a day) or in sessions (the user, 2026-12-18)
export type SessionUnit = 'DAYS' | 'SESSIONS'
export const SESSION_UNITS = [
  { value: 'DAYS', label: 'Days' },
  { value: 'SESSIONS', label: 'Sessions' },
] as const satisfies readonly { value: SessionUnit; label: string }[]
// the order the sessions' bar and its key show the statuses in (attendance's STATUS gives the words and colours)
export const SESSION_STATUSES = ['PRESENT', 'ON_DUTY', 'LEAVE', 'HOLIDAY', 'WEEKLY_OFF', 'ABSENT', 'MISSED_PUNCH'] as const
// "Only people with" - the backend's MONTH_MARKS (locks.schema - change both together)
export const MONTH_MARK = { MISSED_PUNCH: 'Missed punch', ABSENT: 'Absent', LATE: 'Late', LEAVE: 'Leave', ON_DUTY: 'On duty', CORRECTED: 'Corrected' } as const
export type MonthMark = keyof typeof MONTH_MARK
export const REVIEW_TABLE_TITLE = 'Everyone\'s month'
// with the week offs and holidays (the user, 2026-12-31): all but Late add up to the month's days
export const REVIEW_TOTALS = ['P', 'A', 'MP', 'L', 'OD', 'WO', 'H', 'Late'] as const
export const SESSION_HEADS = ['I', 'II'] as const
// The block of the filters, the table and the pager (the user, 2026-12-18: "the screen to see the attendance is small"; "the
// page should be changed from the bottom without scrolling down"): on a laptop at most one screen tall below the sticky top
// bar and the last thing on the page, so the page stops when the block reaches the bar (`--review-top`: the bar's height
// and a gap; `--review-bottom`: the space the layout leaves under a page - both measured by the page). The table fills
// what the filters and the pager leave, its heading row sticky inside it; on a phone the page scrolls, the table only
// sideways, and the pager stays at the bottom of the screen.
export const REVIEW_BLOCK = 'lg:max-h-[calc(100dvh-var(--review-top,6rem)-var(--review-bottom,3rem))]'
// the line between two days of the review table - a step darker than the rows' lines (the user, 2026-12-18)
export const DAY_EDGE = 'border-l border-l-foreground/15'
export const REVIEW_TABLE_BOX = 'lg:min-h-0 lg:flex-1'
export const REVIEW_PAGE_SIZES = [50, 100, 200] as const
// "S M T W T F S" - a day's weekday letter in the table's heading
export const WEEKDAY = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const
export const isWeekend = (d: Date) => d.getUTCDay() === 0

// Where the month stands - its words and its dot (quiet: the one to act on warns, waiting informs, never gold)
export function reviewState(c: { locked: boolean; to: Date; lockableFrom: Date | null; recalculations: number }) {
  if (c.locked) return { label: 'Locked', dot: 'bg-hero-foreground/50', ready: false }
  if (c.to >= todayDay()) return { label: 'Not over yet', dot: 'bg-hero-foreground/25', ready: false }
  if (c.lockableFrom) return { label: 'Waiting for regularization', dot: 'bg-info', ready: false }
  if (c.recalculations) return { label: 'Being recalculated', dot: 'bg-info', ready: false }
  return { label: 'Ready to lock', dot: 'bg-warning', ready: true }
}
export const OUTDATED_NOTE = 'Attendance was opened or locked again after the pay was worked out. Work out pay again.'
// the rule (backend payroll/calculation and payroll/deductions, decided by the user 2026-11-27 - change both together)
export const PAY_RULE_NOTE = 'A day is worth the monthly amount ÷ the days of the pay period; each line is rounded to the nearest rupee. Deductions follow the dated rates and slabs on Statutory settings.'
export const PAY_RULE_OFFCYCLE_NOTE = 'Off-cycle runs pay only the inputs entered for each person, with Income tax (TDS) and wage-rule checks (no attendance cut, PF, ESIC, PT or LWF).'
// why a person's pay is not worked out (backend PayHold - change both together); the run also stores the detail
export const HOLD_REASON = {
  NOT_IN_PERIOD: 'No days in this pay period',
  NO_SALARY: 'Days without a salary',
  OTHER_CURRENCY: 'Salary in another currency',
  DAYS_MISSING: 'Days missing in attendance',
  NO_WORK_LOCATION: 'No work location',
  // also a setting a rate needs: the earnings' wage classification, a State, a date of birth (its note says which)
  NO_RATE: 'A statutory rate or setting missing',
  NO_COMPONENT: 'A statutory component not set',
  OVER_HALF: 'Deductions over half of statutory wages',
  TAX_TO_TYPE: 'Income tax to type',
  MANUAL_HOLD: 'Held by HR',
} as const
export const AGAIN_NOTE = 'Their inputs changed after the pay was worked out. Work out pay again.'
export const PAY_TITLE = 'Earned in the pay period'
export const DEDUCTIONS_TITLE = 'Deducted'
export const EMPLOYER_TITLE = 'Paid by the company on top'
export const NO_PF_NOTE = 'worked out with no PF - their statutory details do not say “PF applicable”. Check the tick if they should be members.'

// The people table - without its three amounts for someone who may not see salaries
export const PEOPLE_COLUMNS = ['Employee', 'Paid days', 'Monthly gross', 'Earned', 'Net pay', 'Notes'] as const
export const PEOPLE_WIDTHS = ['25%', '19%', '12%', '12%', '12%', '20%'] as const
export const PEOPLE_WIDTHS_NO_MONEY = ['40%', '28%', '32%'] as const
export const PEOPLE_FLAGS = [
  { value: '', label: 'Everyone' },
  { value: 'PAY_NOT_WORKED_OUT', label: 'Pay not worked out' },
  { value: 'MANUAL_HOLD', label: 'Held by HR' },
  { value: 'UNCLEAR_DAYS', label: 'Days to check' },
  { value: 'UNPAID_DAYS', label: 'With unpaid days' },
  { value: 'ALL_ABSENT', label: 'Absent throughout' },
  { value: 'NO_SALARY', label: 'Days without salary' },
  { value: 'NO_PF', label: 'No PF' },
  { value: 'CHANGED', label: 'Changed in the period' },
  { value: 'HAS_INPUTS', label: 'Has inputs' },
  { value: 'NOT_IN_PERIOD', label: 'No longer in the period' },
] as const

// The inputs table
export const INPUTS_HINT = 'What is paid or deducted in this month only: incentives, canteen and other amounts. Close the inputs once every amount is in - nothing typed changes after that until they are reopened with the reason, and the run is sent for approval only with its inputs closed.'
export const INPUT_COLUMNS = ['Employee', 'Item', 'Amount', 'Why', 'Entered by', ''] as const
export const INPUT_WIDTHS = ['22%', '18%', '12%', '20%', '18%', '10%'] as const
// closed, or only to read: without the last column, the buttons'
export const INPUT_WIDTHS_CLOSED = ['23%', '18%', '13%', '22%', '24%'] as const

// A person's days: what attendance said of a half, as the muster writes it (a leave half shows its type's code)
export const STATUS_CODE = { PRESENT: 'P', HALF_DAY: 'HD', ABSENT: 'A', WEEKLY_OFF: 'WO', HOLIDAY: 'H', MISSED_PUNCH: 'MP', LEAVE: 'L', ON_DUTY: 'OD' } as const
export const DAY_TOTAL_LABELS = ['Paid', 'Unpaid', 'To check'] as const
export const DAYS_LEGEND = 'P present · A absent · MP missed punch · WO weekly off · H holiday · OD on duty · leave by its type · ? not known. Two codes: first half / second half.'
export const DAYS_NOT_WORKED_OUT = 'The pay is not worked out yet.'
export const ALL_ABSENT_NOTE = 'Absent on every working day, with no punch, leave or duty at all. If this person does not punch, mark them “Not tracked” on Attendance setup › Schedules (the attendance month must be open), then lock the month and work out pay again.'

export const SALARY_HIDDEN_NOTE = 'Salary figures need Salary access for the whole company as well as Payroll.'
export const monthLabel = (date: Date) => new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date)
// 28.5 days, 2 days - never 2.0
export const dayCount = (days: number) => (Number.isInteger(days) ? String(days) : days.toFixed(1))
