// What in the salary components can hold a pay run, and why (the user, 2026-12-21). Follows the pay run's own rules -
// backend payroll/deductions (NO_COMPONENT, the wage classification of the deduction cap) and payroll/statutory
// (codeWagesOf: gratuity and a loan paid out are never wages) - change both together.

type Component = {
  kind: 'EARNING' | 'EMPLOYER_CONTRIBUTION' | 'DEDUCTION'
  isActive: boolean
  wageClassification: string | null
  statutoryRole: string | null
  settlementRole: string | null
  loanRole: string | null
}

// Why this component can hold someone's pay - empty when it cannot
export function holdsOf(c: Pick<Component, 'kind' | 'wageClassification' | 'settlementRole' | 'loanRole'>): string[] {
  const why: string[] = []
  if (c.kind === 'EARNING' && !c.wageClassification && c.settlementRole !== 'GRATUITY' && c.loanRole !== 'DISBURSAL') {
    why.push(
      'No "Statutory wages for deductions" is set. Anyone paid this earning who has deductions is held: the pay run cannot tell their statutory wages, so it cannot check that all deductions together stay within half of them (Labour Codes). Set it under "In the pay run".',
    )
  }
  return why
}

// The statute amounts the pay run puts on a component (backend StatutoryRole), with what goes wrong when none carries one
const STATUTE: [role: string, name: string][] = [
  ['PF_EMPLOYEE', 'Employee PF'],
  ['PF_EMPLOYER', 'Employer PF (EPF share)'],
  ['EPS', 'Employer pension (EPS)'],
  ['EDLI', 'EDLI'],
  ['ESIC_EMPLOYEE', 'Employee ESIC'],
  ['ESIC_EMPLOYER', 'Employer ESIC'],
  ['PROFESSIONAL_TAX', 'Professional tax'],
  ['LWF_EMPLOYEE', 'Employee LWF'],
  ['LWF_EMPLOYER', 'Employer LWF'],
  ['INCOME_TAX', 'Income tax (TDS)'],
]
const LOANS: [role: string, name: string][] = [
  ['RECOVERY', 'Loan recovery'],
  ['INTEREST', 'Loan interest'],
  ['DISBURSAL', 'Loan paid out'],
]

// The roles no active component carries: each holds everyone the amount is due for (statute) or who has a loan (loans)
export function missingRoles(components: Component[]) {
  const active = components.filter((c) => c.isActive)
  return {
    statute: STATUTE.filter(([role]) => !active.some((c) => c.statutoryRole === role)).map(([, name]) => name),
    loans: LOANS.filter(([role]) => !active.some((c) => c.loanRole === role)).map(([, name]) => name),
  }
}
