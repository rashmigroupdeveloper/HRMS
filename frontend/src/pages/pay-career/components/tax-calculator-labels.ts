// The texts of Pay & career › Tax calculator, shared with its skeleton (TaxCalculatorSkeleton) - change both together

export const CALC_TITLE = 'Tax calculator'
export const CALC_INFO =
  'Type a yearly CTC and what you would claim: the salary is split by the salary structure, then the tax is worked out by the same rule as the pay run, for a whole tax year at that salary from April - in both regimes. Your PF, ESIC, professional tax and LWF follow your own statutory details and work location. Nothing you type here is saved or sent to HR.'
export const CALC_INPUTS = 'Your figures'
export const CALC_CTC = 'CTC a year (₹)'
export const CALC_STRUCTURE = 'Salary structure'
export const CALC_RENT = 'Rent a month (₹)'
export const CALC_METRO = 'Delhi, Mumbai, Kolkata or Chennai'
export const CALC_CLAIMS = 'Claims'
export const CALC_CLAIMS_INFO = 'What you would claim in the year under each head HR set up. Most count in the old regime only; the new regime gives the standard deduction alone.'
export const CALC_AUTO = 'Counted by themselves from the salary'
export const CALC_RESET = 'Start again from mine'
export const CALC_BREAKUP = 'Salary breakup'
export const CALC_BREAKUP_COLUMNS = ['Component', 'A month', 'A year', 'Taxable'] as const
export const CALC_TAKE_HOME = 'From gross to take-home'
export const CALC_TAKE_HOME_INFO =
  'A month is April. The PF wage ceiling or professional tax can change later in the year, so the year column adds up every month. The TDS is the year’s tax spread over 12 months, as the pay run does when nothing changes in the year.'
export const CALC_SHEET = 'How the tax is worked out'
export const CALC_LOWER = 'lower tax'
export const CALC_NO_RENT_RULE = 'House rent is not counted yet: HR has not marked the house rent allowance and the salary for the rent rule in Salaries › Salary components.'

// the deductions from pay before the TDS, by their statutory role
export const CALC_DEDUCTION: Record<string, string> = {
  PF_EMPLOYEE: 'Your PF',
  ESIC_EMPLOYEE: 'Your ESIC',
  PROFESSIONAL_TAX: 'Professional tax',
  LWF_EMPLOYEE: 'Labour welfare fund',
}
export const CALC_ROWS = { gross: 'Gross pay', tds: 'Income tax (TDS)', takeHome: 'Take-home' } as const
