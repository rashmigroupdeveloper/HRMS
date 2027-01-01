import type { HOLD_REASON } from './payroll-labels'

// "How to fix" under a held person's pay (the user, 2026-12-21): for each reason the run gave - and, for a missing rate
// or setting, by what its note names - where to go and what to change, then "Work out pay" again. Follows the hold notes
// of backend payroll/deductions and payroll/calculation (change both together); a note this does not know gets the
// reason's general steps.

type Reason = keyof typeof HOLD_REASON
export type HoldFix = { title: string; steps: string[]; link?: { to: string; label: string } }

const AGAIN = 'Then click "Work out pay" on this run again.'

const STATUTORY: HoldFix = {
  title: 'A statutory rate or slab is missing for the pay period',
  steps: [
    'Open Payroll › Statutory settings (Payroll Edit for every company).',
    'Add the rate, ceiling or slab the note names, with the day it starts on or before the pay period - from the notification.',
    AGAIN,
  ],
  link: { to: '/manage/payroll/statutory', label: 'Open Statutory settings' },
}

const FIXES: Record<Reason, HoldFix> = {
  NOT_IN_PERIOD: {
    title: 'No working days in this pay period',
    steps: ['Check the joining and leaving dates on their profile. If they are right, the person stays only for their inputs - remove the inputs or leave them out.', AGAIN],
  },
  NO_SALARY: {
    title: 'Some days have no salary in force',
    steps: [
      'Open the employee\'s profile › Salary tab and check from which day their salary starts.',
      'If it starts after their first day in this period, ask a salary change from the right day (Pay & career › Raise a change) - or load it with Employees › Opening salaries at the cut-over.',
      'Once approved, click "Refresh from employee records" on this run, then "Work out pay".',
    ],
    link: { to: '/manage/pay-career?view=raise', label: 'Raise a salary change' },
  },
  OTHER_CURRENCY: {
    title: 'The salary is in another currency',
    steps: ['An India pay run pays INR only. Check the salary\'s currency on the profile; an overseas salary is paid outside this run.', AGAIN],
  },
  DAYS_MISSING: {
    title: 'Attendance has days with no answer',
    steps: [
      'Attendance changed after the month was locked. Open Payroll › Attendance lock, open the month again with a reason, let the days be worked out, and lock it again.',
      'Then click "Refresh from employee records" and "Work out pay".',
    ],
    link: { to: '/manage/payroll?tab=lock', label: 'Open Attendance lock' },
  },
  NO_WORK_LOCATION: {
    title: 'No work location at the end of the pay period',
    steps: [
      'Its State decides professional tax and LWF. Give the employee a work location from the right day (Pay & career › Raise a change - a job change).',
      'Once approved, click "Refresh from employee records", then "Work out pay".',
    ],
    link: { to: '/manage/pay-career?view=raise', label: 'Raise a job change' },
  },
  NO_RATE: STATUTORY,
  NO_COMPONENT: {
    title: 'No salary component carries a statutory amount',
    steps: [
      'Open Salaries › Salary components (Salary · Setup Edit).',
      'Edit the deduction or employer contribution that should carry the amount the note names (Employee PF, EPS, ESIC, professional tax...) and set its "Statutory amount".',
      AGAIN,
    ],
    link: { to: '/manage/salaries?tab=components', label: 'Open Salary components' },
  },
  OVER_HALF: {
    title: 'Deductions are more than half of statutory wages',
    steps: [
      'The Code on Wages caps all deductions together at half of wages. Look at the deductions below: a typed input (canteen, a recovery, an advance) is usually the one to reduce or move to a later month.',
      'Change it on the Inputs tab of this run.',
      AGAIN,
    ],
  },
  TAX_TO_TYPE: {
    title: 'Income tax has to be typed',
    steps: [
      'A consultant\'s TDS on fees (or income above the surcharge limit) is not worked out by the system.',
      'Use "Add input" below (or the Inputs tab): choose the Income tax component and type this month\'s TDS - 0 when none is due. Your CA confirms the rate.',
      AGAIN,
    ],
  },
  MANUAL_HOLD: {
    title: 'Their salary is held by HR',
    steps: ['Read the reason above. When it is settled, use "Release" on this person, then work out pay again.'],
  },
}

// What a NO_RATE note is about (it covers missing rates and missing settings) - null for a note of another reason
function rateFix(note: string): HoldFix | null {
  if (/wage classification/i.test(note))
    return {
      title: 'The earnings are not classified for the wage rule',
      steps: [
        'Deductions may be at most half of statutory wages, so the run must know which earnings are wages. Open Salaries › Salary components (Salary · Setup Edit).',
        'Edit each earning and set "Statutory wages for deductions": "Counts as wages" (Basic, DA, special allowance...), "Counts towards the add-back" (HRA, conveyance, bonus, LTA...) or "Outside statutory remuneration" (reimbursements). Your CA confirms the split.',
        AGAIN,
      ],
      link: { to: '/manage/salaries?tab=components', label: 'Open Salary components' },
    }
  if (/date of birth|gender/i.test(note))
    return {
      title: 'A personal detail the rule needs is missing',
      steps: ['Open the employee\'s profile › Personal details and fill in the date of birth or gender the note names.', AGAIN],
    }
  if (/work location has no State/i.test(note))
    return {
      title: 'The work location has no State',
      steps: ['Open Organization › Work locations, edit the location and set its State (it decides professional tax and LWF).', AGAIN],
      link: { to: '/manage/organization?part=work-locations', label: 'Open Work locations' },
    }
  if (/loan/i.test(note))
    return {
      title: 'A loan cannot be recovered or paid out',
      steps: ['Open Payroll › Loans and fix what the note names (often a salary component marked "Loan recovery", "Loan interest" or "Loan paid out" - Salaries › Salary components).', AGAIN],
      link: { to: '/manage/loans', label: 'Open Loans' },
    }
  return /statutory settings|not in force|slab|labour welfare/i.test(note) ? STATUTORY : null
}

// The fixes for a held person: one per reason (a missing rate by its note), none twice
export function holdFixes(heldFor: readonly Reason[], heldNote: string | null | undefined): HoldFix[] {
  const notes = (heldNote ?? '').split('; ')
  const fixes = heldFor.flatMap((reason) => {
    if (reason !== 'NO_RATE') return [FIXES[reason]]
    const found = notes.map(rateFix).filter((fix): fix is HoldFix => fix !== null)
    return found.length ? found : [STATUTORY]
  })
  return fixes.filter((fix, i) => fixes.findIndex((f) => f.title === fix.title) === i)
}
