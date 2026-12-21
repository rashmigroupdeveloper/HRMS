import { useQuery } from '@tanstack/react-query'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { holdsOf, missingRoles } from './salary-component-holds'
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
  INCOME_TAX: 'Income tax / TDS (deduction, changes each month)',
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

// --- What each choice allows (2026-12-21: the form offers only what the server accepts - salary-components.service.ts,
// change both together) ---
// what the employee pays: a deduction; what the company pays on top: an employer contribution
const EMPLOYEE_ROLES = new Set<string>(['PF_EMPLOYEE', 'ESIC_EMPLOYEE', 'PROFESSIONAL_TAX', 'LWF_EMPLOYEE', 'INCOME_TAX'])
const NONE = { value: '', label: 'None' }
const choicesOf = <K extends string>(labels: Record<K, string>, keep: (key: K) => boolean) => [NONE, ...(Object.entries(labels) as [K, string][]).filter(([key]) => keep(key)).map(([value, label]) => ({ value, label }))]
const monthly = (v: Record<string, string>) => v.enteredMonthly === 'yes'
const YES_NO = (yes: string, no: string) => [{ value: 'yes', label: yes }, { value: 'no', label: no }]
// a loan paid out is never wages: not a PF or ESI wage, not taxable
const notForPayout = (yes: string, no: string) => (v: Record<string, string>) => (v.loanRole === 'DISBURSAL' ? [{ value: 'no', label: no }] : YES_NO(yes, no))

export function SalaryComponentsTab({ canChange }: { canChange: boolean }) {
  const components = useQuery(orpc.organization.salaryComponents.list.queryOptions({ input: ALL }))
  // the roles another component already carries (one component each - its own stays offered)
  const taken = (pick: (c: NonNullable<typeof components.data>[number]) => string | null, own: string | undefined) =>
    new Set((components.data ?? []).map(pick).filter((role): role is string => !!role && role !== own))
  // what can hold a pay run (2026-12-21): the roles no component carries - shown above the list
  const missing = components.data ? missingRoles(components.data) : null
  const notice = missing && (missing.statute.length > 0 || missing.loans.length > 0) && (
    <span className="flex flex-wrap items-center gap-1">
      {missing.statute.length > 0 && <>No component carries {missing.statute.join(', ')} - the pay run holds everyone that amount is due for.</>}
      {missing.loans.length > 0 && <> No component is marked {missing.loans.join(', ')} - anyone with a loan is held.</>}
      <InfoTip label="Why a missing role holds the pay run">
        The pay run puts each statutory amount (PF, EPS, ESIC, professional tax, LWF, income tax) and each loan instalment on the salary component that carries its role. With no such component it has nowhere to put the amount, so it holds the person rather than leave it out. Set the role on a deduction or employer contribution under "Special roles".
      </InfoTip>
    </span>
  )
  return (
    <>
      <FormError error={components.error} />
      <MasterSection
        title="Salary components" exportSection="salaryComponents"
        singular="salary component"
        about="A fixed line of the salary breakup in offer letters, an item that changes each month in payroll, or a deduction on the payslip."
        canChange={canChange}
        shared
        area="SALARY_SETUP"
        rows={components.data ?? []}
        loading={components.isPending}
        notice={notice || undefined}
        filters={[{ key: 'holds', label: 'Holds pay', test: (c) => c.isActive && holdsOf(c).length > 0, warning: true }]}
        // as the offer letter's breakup prints them: earnings first, each group in its order; deductions last
        sort={(a, b) => SALARY_KIND_GROUP[a.kind].order - SALARY_KIND_GROUP[b.kind].order || a.displayOrder - b.displayOrder}
        groupBy={(s) => ({ key: s.kind, label: SALARY_KIND_GROUP[s.kind].label })}
        searchText={(s) => `${s.name} ${s.code ?? ''} ${SALARY_KIND[s.kind]}`}
        preview={(v) => ({
          lead: <OrderBadge value={v.displayOrder || '?'} title="Order" />,
          title: v.name ?? '',
          subtitle: [SALARY_KIND[v.kind as SalaryKind], v.enteredMonthly === 'yes' ? 'Changes each month' : '', v.kind === 'EARNING' && v.enteredMonthly !== 'yes' && v.cutForUnpaidDays === 'no' ? 'Paid in full for unpaid days' : '', v.code ?? ''].filter(Boolean).join(' · '),
        })}
        // what in this component can hold a pay run, as typed so far (2026-12-21)
        formNotice={(v) => {
          const why = holdsOf({ kind: v.kind as SalaryKind, wageClassification: v.wageClassification || null, settlementRole: v.settlementRole || null, loanRole: v.loanRole || null })
          return why.length > 0 && (
            <p role="status" className="rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning-ink">
              <span className="font-medium">Holds pay: </span>
              {why.join(' ')}
            </p>
          )
        }}
        item={(s) => ({ lead: <OrderBadge value={s.displayOrder} title="Order in the breakup" />, title: s.name, subtitle: [s.code, s.enteredMonthly ? 'Changes each month' : '', s.kind === 'EARNING' && !s.enteredMonthly && !s.cutForUnpaidDays ? 'Paid in full for unpaid days' : '', s.kind === 'EARNING' && s.pfWage ? 'PF wage' : '', s.statutoryRole ? STATUTORY_ROLE[s.statutoryRole] : '', s.settlementRole ? `Settlement: ${SETTLEMENT_ROLE[s.settlementRole]}` : '', s.loanRole ? LOAN_ROLE[s.loanRole] : '', s.taxRole ? TAX_ROLE[s.taxRole] : ''].filter(Boolean).join(' · ') || undefined, tags: s.isActive && <HoldsPay why={holdsOf(s)} /> })}
        fields={[
          { section: 'The line', name: 'name', label: 'Name', required: true, placeholder: 'e.g. Special Allowance', hint: 'As printed in the salary breakup of the offer letter, or on the payslip' },
          {
            section: 'The line',
            name: 'kind',
            label: 'Type',
            required: true,
            options: Object.entries(SALARY_KIND).map(([value, label]) => ({ value, label })),
            // a deduction never becomes anything else, nor the other way round (the breakups add up to the CTC)
            optionsFor: (_v, form) =>
              Object.entries(SALARY_KIND)
                .filter(([value]) => form.isNew || ((value === 'DEDUCTION') === (form.start.kind === 'DEDUCTION') && (value !== 'EMPLOYER_CONTRIBUTION' || form.start.enteredMonthly !== 'yes')))
                .map(([value, label]) => ({ value, label })),
            hint: 'Earnings add up to the Monthly Gross; employer contributions are paid on top (part of the CTC)',
          },
          { section: 'The line', name: 'displayOrder', label: 'Order', required: true, digitsOnly: 3, placeholder: 'e.g. 65', hint: 'Position in the breakup - lower comes first' },
          { section: 'The line', name: 'code', label: 'Code', upperCase: true, clearable: true, placeholder: 'e.g. BASIC', hint: 'Short code for Excel files and the payroll register - capital letters, digits and _' },
          {
            section: 'The line',
            name: 'enteredMonthly',
            label: 'How it is filled',
            required: true,
            defaultValue: 'no',
            options: [
              { value: 'no', label: 'Fixed - from the salary breakup' },
              { value: 'yes', label: 'Changes each month - typed, imported or worked out' },
            ],
            // an employer contribution is always worked out from the wages; an earning keeps what it was added with
            showWhen: (v) => !!v.kind && v.kind !== 'EMPLOYER_CONTRIBUTION',
            optionsFor: (v, form) =>
              [{ value: 'no', label: 'Fixed - from the salary breakup' }, { value: 'yes', label: 'Changes each month - typed, imported or worked out' }].filter(
                (o) => form.isNew || v.kind !== 'EARNING' || o.value === (form.start.enteredMonthly || 'no'),
              ),
            hint: 'Fixed: the same amount every month, saved in each employee\'s salary (Basic, HRA). Changes each month: never part of a salary breakup - the month\'s amount is typed by HR (an incentive), imported from a sheet, or worked out by a module (canteen from the Kent canteen punches, guest house, overtime, income tax). An earning keeps what it was added with.',
          },
          {
            // payroll stage 3 (the user, 2026-11-27): only an earning of the salary breakup is cut for unpaid days
            section: 'In the pay run',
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
            section: 'In the pay run',
            name: 'wageClassification',
            label: 'Statutory wages for deductions',
            clearable: true,
            options: [{ value: '', label: 'Unclassified' }, ...Object.entries(WAGE_CLASSIFICATION).map(([value, label]) => ({ value, label }))],
            hint: 'The Labour Codes: all deductions together may be at most half of statutory wages. Counts as wages: Basic, DA, special allowance. Counts towards the add-back: HRA, conveyance, bonus, LTA - they are added back to wages when they are more than half the pay. Outside statutory remuneration: reimbursements. Unclassified holds the pay run. Gratuity and loan payouts are left out by themselves. Your CA confirms the split.',
            showWhen: (v) => v.kind === 'EARNING' && v.settlementRole !== 'GRATUITY' && v.loanRole !== 'DISBURSAL',
          },
          { section: 'In the pay run', name: 'pfWage', label: 'PF wages', required: true, defaultValue: 'no', options: YES_NO('Counts for PF wages', 'Not a PF wage'), optionsFor: notForPayout('Counts for PF wages', 'Not a PF wage'), hint: 'Basic and DA count for PF (your CA confirms the wage rules)', showWhen: (v) => v.kind === 'EARNING' },
          { section: 'In the pay run', name: 'esiWage', label: 'ESI wages', required: true, defaultValue: 'yes', options: YES_NO('Counts for ESI wages', 'Not an ESI wage'), optionsFor: notForPayout('Counts for ESI wages', 'Not an ESI wage'), hint: 'ESI wages decide whether the person is covered (the ESI wage limit on Statutory settings) and the ESI contributions on them. Usually every regular earning counts; a reimbursement does not.', showWhen: (v) => v.kind === 'EARNING' },
          { section: 'In the pay run', name: 'taxable', label: 'Income tax', required: true, defaultValue: 'yes', options: YES_NO('Taxable', 'Not taxable'), optionsFor: notForPayout('Taxable', 'Not taxable'), hint: 'Taxable earnings are salary income for the monthly TDS. Not taxable: an exempt payment (e.g. a reimbursement against bills) - your CA confirms.', showWhen: (v) => v.kind === 'EARNING' },
          {
            section: 'Special roles',
            name: 'statutoryRole',
            label: 'Statutory amount',
            clearable: true,
            options: [{ value: '', label: 'None' }, ...Object.entries(STATUTORY_ROLE).map(([value, label]) => ({ value, label }))],
            hint: 'The amount payroll works out into this component - one component each. What the employee pays is a deduction (income tax also changes each month); what the company pays, an employer contribution.',
            showWhen: (v) => !!v.kind && v.kind !== 'EARNING',
            // the employee's roles on a deduction, the company's on an employer contribution; income tax alone changes each
            // month; never a role another component carries
            optionsFor: (v, form) => {
              const others = taken((c) => c.statutoryRole, form.start.statutoryRole)
              return choicesOf(STATUTORY_ROLE, (role) => EMPLOYEE_ROLES.has(role) === (v.kind === 'DEDUCTION') && (role === 'INCOME_TAX') === monthly(v) && !others.has(role))
            },
          },
          {
            // payroll stage 7 (the user, 2026-11-29): HR types these amounts on a leaver's final settlement
            section: 'Special roles',
            name: 'settlementRole',
            label: 'Settlement item',
            clearable: true,
            options: [{ value: '', label: 'None' }, ...Object.entries(SETTLEMENT_ROLE).map(([value, label]) => ({ value, label }))],
            hint: 'The leaving item typed on a final settlement - one component each. Gratuity, leave encashment and notice pay are earnings; the notice recovery a deduction.',
            showWhen: (v) => !!v.kind && monthly(v) && v.kind !== 'EMPLOYER_CONTRIBUTION' && !v.statutoryRole,
            // the notice recovery is taken (a deduction); gratuity, leave encashment and notice pay are paid (earnings)
            optionsFor: (v, form) => {
              const others = taken((c) => c.settlementRole, form.start.settlementRole)
              return choicesOf(SETTLEMENT_ROLE, (role) => (role === 'NOTICE_RECOVERY') === (v.kind === 'DEDUCTION') && !others.has(role))
            },
          },
          {
            // payroll stage 7 (the user, 2026-12-02): what loans and advances use this component for
            section: 'Special roles',
            name: 'loanRole',
            label: 'Loans',
            clearable: true,
            options: [{ value: '', label: 'None' }, ...Object.entries(LOAN_ROLE).map(([value, label]) => ({ value, label }))],
            // only the roles the type can have (the server refuses the others): the pay-out is an earning, the recovery
            // and the interest deductions
            // the pay-out is an earning that changes each month; the recovery and the interest deductions payroll works out
            // (fixed); one pay-out and one interest component in all
            optionsFor: (v, form) => {
              const others = taken((c) => (c.loanRole === 'RECOVERY' ? null : c.loanRole), form.start.loanRole)
              return choicesOf(LOAN_ROLE, (role) => (role === 'DISBURSAL' ? v.kind === 'EARNING' && monthly(v) : v.kind === 'DEDUCTION' && !monthly(v)) && !others.has(role))
            },
            hint: 'Loan paid out: an earning that changes each month, not a PF or ESI wage and not taxable (one). Loan recovery: a deduction from the salary breakup setting (each loan type picks one). Loan interest: a deduction (one).',
            showWhen: (v) => !!v.kind && v.kind !== 'EMPLOYER_CONTRIBUTION' && !v.statutoryRole && !v.settlementRole,
          },
          {
            // payroll stage 7, the tax year (the user, 2026-12-04): what the house-rent exemption of income tax looks at
            section: 'Special roles',
            name: 'taxRole',
            label: 'House-rent rule (income tax)',
            clearable: true,
            options: [{ value: '', label: 'None' }, ...Object.entries(TAX_ROLE).map(([value, label]) => ({ value, label }))],
            hint: 'House rent allowance: the allowance whose exempt part is worked out from the rent an employee declares. Salary for the house-rent rule: what the rent is measured against (Basic, DA).',
            showWhen: (v) => v.kind === 'EARNING' && v.loanRole !== 'DISBURSAL',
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

// "Holds pay" on a component that can hold someone's pay in a run, with why behind its (i) (2026-12-21)
function HoldsPay({ why }: { why: string[] }) {
  if (!why.length) return null
  return (
    <span className="inline-flex items-center gap-0.5">
      <Pill tone="warning">Holds pay</Pill>
      <InfoTip label="Why this can hold the pay run">{why.join(' ')}</InfoTip>
    </span>
  )
}
