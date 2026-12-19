import { useQuery } from '@tanstack/react-query'
import { FormError } from '@/components/FormError'
import { MasterSection, OrderBadge } from '@/components/MasterSection'
import { client, orpc } from '@/lib/orpc'

// The Salaries page's "Salary components" tab (moved from Organization - the user, 2026-12-19): the lines of a salary
// breakup, the items entered each month in payroll and the payslip's deductions, with how payroll treats each. Shared by
// every company: retired ones need Salary · Setup View, changing needs Salary · Setup Edit for all companies.

const ALL = { includeInactive: true }
const opt = (value: string) => (value.trim() === '' ? undefined : value.trim())
const num = (value: string | undefined) => (value === undefined || value.trim() === '' ? undefined : Number(value))

type SalaryKind = Awaited<ReturnType<typeof client.organization.salaryComponents.list>>[number]['kind']
const SALARY_KIND: Record<SalaryKind, string> = { EARNING: 'Earning', EMPLOYER_CONTRIBUTION: 'Employer contribution', DEDUCTION: 'Deduction' }
// the statutory amount a component carries in a pay run (backend StatutoryRole - change both together)
type StatutoryRoleKey = NonNullable<Awaited<ReturnType<typeof client.organization.salaryComponents.list>>[number]['statutoryRole']>
const STATUTORY_ROLE: Record<StatutoryRoleKey, string> = {
  PF_EMPLOYEE: 'Employee PF (deduction)',
  ESIC_EMPLOYEE: 'Employee ESIC (deduction)',
  PROFESSIONAL_TAX: 'Professional tax (deduction)',
  LWF_EMPLOYEE: 'Employee LWF (deduction)',
  INCOME_TAX: 'Income tax / TDS (deduction, entered each month)',
  PF_EMPLOYER: 'Employer PF - EPF share (employer)',
  EPS: 'Employer pension - EPS (employer)',
  EDLI: 'EDLI (employer)',
  ESIC_EMPLOYER: 'Employer ESIC (employer)',
  LWF_EMPLOYER: 'Employer LWF (employer)',
}
// the leaving item a component carries in a final settlement (payroll stage 7 - backend SettlementRole, change both together)
type SettlementRoleKey = NonNullable<Awaited<ReturnType<typeof client.organization.salaryComponents.list>>[number]['settlementRole']>
const SETTLEMENT_ROLE: Record<SettlementRoleKey, string> = {
  GRATUITY: 'Gratuity (earning)',
  LEAVE_ENCASHMENT: 'Leave encashment (earning)',
  NOTICE_PAY: 'Notice pay (earning)',
  NOTICE_RECOVERY: 'Notice recovery (deduction)',
}
// an earning's part in the house-rent rule of income tax (payroll stage 7, the tax year - backend TaxRole, change both together)
type TaxRoleKey = NonNullable<Awaited<ReturnType<typeof client.organization.salaryComponents.list>>[number]['taxRole']>
const TAX_ROLE: Record<TaxRoleKey, string> = {
  HOUSE_RENT_ALLOWANCE: 'House rent allowance',
  HOUSE_RENT_SALARY: 'Salary for the house-rent rule',
}
type WageClassification = NonNullable<Awaited<ReturnType<typeof client.organization.salaryComponents.list>>[number]['wageClassification']>
const WAGE_CLASSIFICATION: Record<WageClassification, string> = {
  WAGE: 'Counts as wages',
  ADD_BACK: 'Counts towards the add-back',
  EXCLUDED: 'Outside statutory remuneration',
}
// the part a component plays for loans and advances (payroll stage 7 - backend LoanRole, change both together)
type LoanRoleKey = NonNullable<Awaited<ReturnType<typeof client.organization.salaryComponents.list>>[number]['loanRole']>
const LOAN_ROLE: Record<LoanRoleKey, string> = {
  DISBURSAL: 'Loan paid out (earning, never wages)',
  RECOVERY: 'Loan recovery (deduction)',
  INTEREST: 'Loan interest (deduction)',
}
// The groups on the page, in this order (as the breakup prints them, then the payslip's deductions - 2026-11-24)
const SALARY_KIND_GROUP: Record<SalaryKind, { order: number; label: string }> = {
  EARNING: { order: 1, label: 'Earnings - add up to the Monthly Gross' },
  EMPLOYER_CONTRIBUTION: { order: 2, label: 'Employer contributions - paid on top, part of the CTC' },
  DEDUCTION: { order: 3, label: 'Deductions - taken out of the monthly pay by payroll, never in a salary breakup' },
}

export function SalaryComponentsTab({ canChange }: { canChange: boolean }) {
  const components = useQuery(orpc.organization.salaryComponents.list.queryOptions({ input: ALL }))
  return (
    <>
      <FormError error={components.error} />
      <MasterSection
        title="Salary components" exportSection="salaryComponents"
        singular="salary component"
        about="A line of the salary breakup in offer letters, an item entered each month in payroll, or a deduction on the payslip."
        canChange={canChange}
        shared
        area="SALARY_SETUP"
        rows={components.data ?? []}
        loading={components.isPending}
        // as the offer letter's breakup prints them: earnings first, each group in its order; deductions last
        sort={(a, b) => SALARY_KIND_GROUP[a.kind].order - SALARY_KIND_GROUP[b.kind].order || a.displayOrder - b.displayOrder}
        groupBy={(s) => ({ key: s.kind, label: SALARY_KIND_GROUP[s.kind].label })}
        searchText={(s) => `${s.name} ${s.code ?? ''} ${SALARY_KIND[s.kind]}`}
        preview={(v) => ({
          lead: <OrderBadge value={v.displayOrder || '?'} title="Order" />,
          title: v.name ?? '',
          subtitle: [SALARY_KIND[v.kind as SalaryKind], v.enteredMonthly === 'yes' ? 'Entered each month' : '', v.kind === 'EARNING' && v.enteredMonthly !== 'yes' && v.cutForUnpaidDays === 'no' ? 'Paid in full for unpaid days' : '', v.code ?? ''].filter(Boolean).join(' · '),
        })}
        item={(s) => ({ lead: <OrderBadge value={s.displayOrder} title="Order in the breakup" />, title: s.name, subtitle: [s.code, s.enteredMonthly ? 'Entered each month in payroll' : '', s.kind === 'EARNING' && !s.enteredMonthly && !s.cutForUnpaidDays ? 'Paid in full for unpaid days' : '', s.kind === 'EARNING' && s.pfWage ? 'PF wage' : '', s.statutoryRole ? STATUTORY_ROLE[s.statutoryRole] : '', s.settlementRole ? `Settlement: ${SETTLEMENT_ROLE[s.settlementRole]}` : '', s.loanRole ? LOAN_ROLE[s.loanRole] : '', s.taxRole ? TAX_ROLE[s.taxRole] : ''].filter(Boolean).join(' · ') || undefined })}
        fields={[
          { name: 'name', label: 'Name', required: true, placeholder: 'e.g. Special Allowance', hint: 'As printed in the salary breakup of the offer letter, or on the payslip' },
          {
            name: 'kind',
            label: 'Type',
            required: true,
            options: Object.entries(SALARY_KIND).map(([value, label]) => ({ value, label })),
            hint: 'Earnings add up to the Monthly Gross; employer contributions are paid on top (part of the CTC)',
          },
          { name: 'displayOrder', label: 'Order', required: true, digitsOnly: 3, placeholder: 'e.g. 65', hint: 'Position in the breakup - lower comes first' },
          { name: 'code', label: 'Code', upperCase: true, clearable: true, placeholder: 'e.g. BASIC', hint: 'Short code for Excel files and the payroll register - capital letters, digits and _' },
          {
            name: 'enteredMonthly',
            label: 'How it is filled',
            required: true,
            defaultValue: 'no',
            options: [
              { value: 'no', label: 'From the salary breakup' },
              { value: 'yes', label: 'Entered each month in payroll' },
            ],
            hint: 'Entered each month: an incentive, a canteen recovery... - never part of a salary breakup. An earning keeps what it was added with.',
          },
          {
            // payroll stage 3 (the user, 2026-11-27): only an earning of the salary breakup is cut for unpaid days
            name: 'cutForUnpaidDays',
            label: 'For unpaid days',
            required: true,
            defaultValue: 'yes',
            options: [
              { value: 'yes', label: 'Cut for unpaid days' },
              { value: 'no', label: 'Paid in full' },
            ],
            hint: 'In payroll, a day is worth the monthly amount ÷ the days of the pay period. “Paid in full”: paid for every day in the company, unpaid days or not.',
            showWhen: (v) => v.kind === 'EARNING' && v.enteredMonthly !== 'yes',
          },
          // payroll stage 4 (the user, 2026-11-27): what the deductions are worked out on - your CA's answers as ticks
          {
            name: 'wageClassification',
            label: 'Statutory wages for deductions',
            clearable: true,
            options: [{ value: '', label: 'Unclassified' }, ...Object.entries(WAGE_CLASSIFICATION).map(([value, label]) => ({ value, label }))],
            hint: 'Used for the 50% deduction cap. Gratuity and loan payouts are excluded automatically.',
            showWhen: (v) => v.kind === 'EARNING' && v.settlementRole !== 'GRATUITY' && v.loanRole !== 'DISBURSAL',
          },
          { name: 'pfWage', label: 'PF wages', required: true, defaultValue: 'no', options: [{ value: 'yes', label: 'Counts for PF wages' }, { value: 'no', label: 'Not a PF wage' }], hint: 'Basic and DA count for PF (your CA confirms the wage rules)', showWhen: (v) => v.kind === 'EARNING' },
          { name: 'esiWage', label: 'ESI wages', required: true, defaultValue: 'yes', options: [{ value: 'yes', label: 'Counts for ESI wages' }, { value: 'no', label: 'Not an ESI wage' }], showWhen: (v) => v.kind === 'EARNING' },
          { name: 'taxable', label: 'Income tax', required: true, defaultValue: 'yes', options: [{ value: 'yes', label: 'Taxable' }, { value: 'no', label: 'Not taxable' }], showWhen: (v) => v.kind === 'EARNING' },
          {
            name: 'statutoryRole',
            label: 'Statutory amount',
            clearable: true,
            options: [{ value: '', label: 'None' }, ...Object.entries(STATUTORY_ROLE).map(([value, label]) => ({ value, label }))],
            hint: 'The amount payroll works out into this component - one component each. What the employee pays is a deduction (income tax is also entered each month); what the company pays, an employer contribution.',
            showWhen: (v) => v.kind !== 'EARNING',
          },
          {
            // payroll stage 7 (the user, 2026-11-29): HR types these amounts on a leaver's final settlement
            name: 'settlementRole',
            label: 'Settlement item',
            clearable: true,
            options: [{ value: '', label: 'None' }, ...Object.entries(SETTLEMENT_ROLE).map(([value, label]) => ({ value, label }))],
            hint: 'The leaving item typed on a final settlement - one component each. Gratuity, leave encashment and notice pay are earnings; the notice recovery a deduction.',
            showWhen: (v) => v.enteredMonthly === 'yes' && v.kind !== 'EMPLOYER_CONTRIBUTION',
          },
          {
            // payroll stage 7 (the user, 2026-12-02): what loans and advances use this component for
            name: 'loanRole',
            label: 'Loans',
            clearable: true,
            options: [{ value: '', label: 'None' }, ...Object.entries(LOAN_ROLE).map(([value, label]) => ({ value, label }))],
            hint: 'Loan paid out: an earning entered each month, not a PF or ESI wage and not taxable (one). Loan recovery: a deduction from the salary breakup setting (each loan type picks one). Loan interest: a deduction (one).',
            showWhen: (v) => v.kind !== 'EMPLOYER_CONTRIBUTION',
          },
          {
            // payroll stage 7, the tax year (the user, 2026-12-04): what the house-rent exemption of income tax looks at
            name: 'taxRole',
            label: 'House-rent rule (income tax)',
            clearable: true,
            options: [{ value: '', label: 'None' }, ...Object.entries(TAX_ROLE).map(([value, label]) => ({ value, label }))],
            hint: 'House rent allowance: the allowance whose exempt part is worked out from the rent an employee declares. Salary for the house-rent rule: what the rent is measured against (Basic, DA).',
            showWhen: (v) => v.kind === 'EARNING',
          },
        ]}
        toValues={(s) => ({ name: s.name, kind: s.kind, displayOrder: String(s.displayOrder), code: s.code ?? '', enteredMonthly: s.enteredMonthly ? 'yes' : 'no', cutForUnpaidDays: s.cutForUnpaidDays ? 'yes' : 'no', pfWage: s.pfWage ? 'yes' : 'no', esiWage: s.esiWage ? 'yes' : 'no', taxable: s.taxable ? 'yes' : 'no', statutoryRole: s.statutoryRole ?? '', settlementRole: s.settlementRole ?? '', loanRole: s.loanRole ?? '', taxRole: s.taxRole ?? '', wageClassification: s.wageClassification ?? '' })}
        create={(v) =>
          client.organization.salaryComponents.create({
            name: v.name!.trim(),
            kind: v.kind as SalaryKind,
            displayOrder: Number(v.displayOrder),
            code: v.code?.trim() ? v.code.trim() : null,
            enteredMonthly: v.enteredMonthly === 'yes',
            cutForUnpaidDays: v.cutForUnpaidDays !== 'no',
            pfWage: v.pfWage === 'yes',
            esiWage: v.esiWage !== 'no',
            taxable: v.taxable !== 'no',
            statutoryRole: v.kind !== 'EARNING' && v.statutoryRole ? (v.statutoryRole as StatutoryRoleKey) : null,
            settlementRole: v.enteredMonthly === 'yes' && v.settlementRole ? (v.settlementRole as SettlementRoleKey) : null,
            loanRole: v.loanRole ? (v.loanRole as LoanRoleKey) : null,
            wageClassification: v.wageClassification ? (v.wageClassification as WageClassification) : null,
            taxRole: v.kind === 'EARNING' && v.taxRole ? (v.taxRole as TaxRoleKey) : null,
          })
        }
        update={(id, c, isActive) =>
          client.organization.salaryComponents.update({
            id,
            name: opt(c.name ?? ''),
            kind: (c.kind || undefined) as SalaryKind | undefined,
            displayOrder: num(c.displayOrder),
            ...(c.code !== undefined && { code: c.code.trim() ? c.code.trim() : null }),
            ...(c.enteredMonthly !== undefined && { enteredMonthly: c.enteredMonthly === 'yes' }),
            ...(c.cutForUnpaidDays !== undefined && { cutForUnpaidDays: c.cutForUnpaidDays === 'yes' }),
            ...(c.pfWage !== undefined && { pfWage: c.pfWage === 'yes' }),
            ...(c.esiWage !== undefined && { esiWage: c.esiWage === 'yes' }),
            ...(c.taxable !== undefined && { taxable: c.taxable === 'yes' }),
            ...(c.statutoryRole !== undefined && { statutoryRole: c.statutoryRole ? (c.statutoryRole as StatutoryRoleKey) : null }),
            ...(c.settlementRole !== undefined && { settlementRole: c.settlementRole ? (c.settlementRole as SettlementRoleKey) : null }),
            ...(c.loanRole !== undefined && { loanRole: c.loanRole ? (c.loanRole as LoanRoleKey) : null }),
            ...(c.wageClassification !== undefined && { wageClassification: c.wageClassification ? (c.wageClassification as WageClassification) : null }),
            ...(c.taxRole !== undefined && { taxRole: c.taxRole ? (c.taxRole as TaxRoleKey) : null }),
            isActive,
          })
        }
      />
    </>
  )
}
