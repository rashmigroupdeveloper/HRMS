import { assertGroupWide } from '#core/auth/scope'
import { assertAccess } from '#core/auth/access'
import type { ActorId, LoanRole, SalaryComponentKind, SettlementRole, StatutoryRole, TaxRole, WageClassification } from '#core/db/prisma'
import { ORPCError } from '@orpc/server'
import { fromPaise, monthlyOf, toPaise } from '#shared/utils/money'
import type { CurrentUser } from '#core/rpc/procedures'
import type { z } from 'zod'
import * as salaryComponentsRepository from './salary-components.repository.js'
import type { createSalaryComponentInput, updateSalaryComponentInput } from './salary-components.schema.js'

// The lines of a salary breakup (Basic, HRA, Employer PF...). Duplicate name -> 409 and unknown id -> 404 are
// mapped centrally (core/rpc/errors.ts). A retired component stays on the offers that already use it.

export function listSalaryComponents(includeInactive = false) {
  return salaryComponentsRepository.list(includeInactive)
}

// For the API: active entries are for everyone (the offer form needs them); inactive ones need Salary · Setup View
// (moved from Organization with the Salaries page - the user, 2026-12-19).
export function listSalaryComponentsFor(viewer: CurrentUser, includeInactive = false) {
  if (includeInactive) assertAccess(viewer.access, 'SALARY_SETUP', 'READ')
  return listSalaryComponents(includeInactive)
}

// A salary breakup (an offer's, or a revision's - 2026-11-20): every line an active earning or employer contribution -
// never a deduction, which payroll takes out of the month's pay (2026-11-24) - and the monthly lines adding up to the
// annual fixed CTC / 12 to the paisa (2026-11-24: 5,84,000 -> 48,666.67 a month; compared in whole paise). Throws
// BAD_REQUEST. An empty breakup is allowed (no lines given).
export async function checkBreakup(lines: { salaryComponentId: number; monthlyAmount: number }[], annualCtc: number) {
  const problem = breakupProblem(lines, annualCtc, new Map((await listSalaryComponents()).map((c) => [c.id, c])))
  if (problem) throw new ORPCError('BAD_REQUEST', { message: problem })
}

// ... the same rules without the database - what is wrong with the breakup, or null - for a caller that checks many
// breakups at once (the opening salaries import, 2026-12-08). `components`: the ACTIVE components by id.
export function breakupProblem(
  lines: { salaryComponentId: number; monthlyAmount: number }[],
  annualCtc: number,
  components: Map<number, { name: string; kind: SalaryComponentKind; enteredMonthly: boolean }>,
): string | null {
  if (lines.length === 0) return null
  if (lines.some((line) => !components.has(line.salaryComponentId))) return 'The salary breakup uses a salary component that is not active'
  if (lines.some((line) => components.get(line.salaryComponentId)!.kind === 'DEDUCTION')) return 'A deduction is not part of a salary breakup - payroll takes it out of the monthly pay'
  const monthly = lines.map((line) => components.get(line.salaryComponentId)!).find((c) => c.enteredMonthly)
  if (monthly) return `${monthly.name} is entered each month in payroll - it is not part of a salary breakup`
  const total = lines.reduce((sum, line) => sum + toPaise(line.monthlyAmount), 0)
  const expected = toPaise(monthlyOf(annualCtc))
  if (total !== expected) return `The salary breakup adds up to ${fromPaise(total).toFixed(2)} a month, but the annual CTC ${annualCtc} / 12 is ${fromPaise(expected).toFixed(2)}`
  return null
}

// An employer contribution is never typed in payroll - it is worked out from the wages (payroll stage 2)
function assertEnteredMonthlyFits(kind: SalaryComponentKind, enteredMonthly: boolean | undefined) {
  if (enteredMonthly && kind === 'EMPLOYER_CONTRIBUTION') {
    throw new ORPCError('BAD_REQUEST', { message: 'An employer contribution is worked out from the wages - it cannot be entered each month' })
  }
}

// A statutory role fits its kind (payroll stage 4): what the employee pays is a deduction, what the company pays on top an
// employer contribution; income tax is also typed in a run, so its component is entered monthly - the others never are
// (a typed PF or PT would bypass the rates)
const EMPLOYEE_ROLES = new Set<StatutoryRole>(['PF_EMPLOYEE', 'ESIC_EMPLOYEE', 'PROFESSIONAL_TAX', 'LWF_EMPLOYEE', 'INCOME_TAX'])
function assertRoleFits(kind: SalaryComponentKind, enteredMonthly: boolean, role: StatutoryRole | null | undefined) {
  if (!role) return
  const employee = EMPLOYEE_ROLES.has(role)
  if (employee && kind !== 'DEDUCTION') throw new ORPCError('BAD_REQUEST', { message: 'What the employee pays (PF, ESIC, professional tax, LWF, income tax) is a deduction' })
  if (!employee && kind !== 'EMPLOYER_CONTRIBUTION') throw new ORPCError('BAD_REQUEST', { message: 'What the company pays on top (its PF, EPS, EDLI, ESIC and LWF shares) is an employer contribution' })
  if (role === 'INCOME_TAX' && !enteredMonthly) throw new ORPCError('BAD_REQUEST', { message: 'Income tax can also be typed in a pay run - mark it "Entered each month in payroll"' })
  if (role !== 'INCOME_TAX' && enteredMonthly) throw new ORPCError('BAD_REQUEST', { message: 'A statutory amount other than income tax is worked out from the rates - it is never typed each month' })
}

// A leaving item of a final settlement (payroll stage 7, approved by the user 2026-11-29) is typed by HR on the settlement,
// so its component is entered monthly; gratuity, leave encashment and notice pay are paid (earnings), the notice recovery is
// taken (a deduction); a statutory amount is never a leaving item too
function assertSettlementRoleFits(kind: SalaryComponentKind, enteredMonthly: boolean, role: SettlementRole | null | undefined, statutoryRole: StatutoryRole | null | undefined) {
  if (!role) return
  if (statutoryRole) throw new ORPCError('BAD_REQUEST', { message: 'A statutory amount cannot also be a leaving item of a settlement' })
  if (role === 'NOTICE_RECOVERY' && kind !== 'DEDUCTION') throw new ORPCError('BAD_REQUEST', { message: 'The notice recovery is taken from the settlement - it is a deduction' })
  if (role !== 'NOTICE_RECOVERY' && kind !== 'EARNING') throw new ORPCError('BAD_REQUEST', { message: 'Gratuity, leave encashment and notice pay are paid to the leaver - they are earnings' })
  if (!enteredMonthly) throw new ORPCError('BAD_REQUEST', { message: 'A leaving item is typed on the settlement - mark it "Entered each month in payroll"' })
}

// The part a component plays for loans and advances (payroll stage 7, approved by the user 2026-12-02): the pay-out is an
// earning that is never wages (entered monthly so it is never on a salary breakup; not PF / ESI wages, not taxable); the
// recovery and the interest are deductions payroll works out, never typed. Never also a statutory amount or leaving item.
function assertLoanRoleFits(c: { kind: SalaryComponentKind; enteredMonthly: boolean; pfWage: boolean; esiWage: boolean; taxable: boolean }, role: LoanRole | null | undefined, statutoryRole: StatutoryRole | null | undefined, settlementRole: SettlementRole | null | undefined) {
  if (!role) return
  if (statutoryRole || settlementRole) throw new ORPCError('BAD_REQUEST', { message: 'A loan component cannot also be a statutory amount or a settlement item' })
  if (role === 'DISBURSAL') {
    if (c.kind !== 'EARNING' || !c.enteredMonthly) throw new ORPCError('BAD_REQUEST', { message: 'The loan paid out with salary is an earning "Entered each month in payroll" (never part of a salary breakup)' })
    if (c.pfWage || c.esiWage || c.taxable) throw new ORPCError('BAD_REQUEST', { message: 'A loan paid out is not wages: not a PF wage, not an ESI wage, not taxable' })
  } else if (c.kind !== 'DEDUCTION' || c.enteredMonthly) {
    throw new ORPCError('BAD_REQUEST', { message: 'A loan recovery or loan interest is a deduction payroll works out - not entered each month' })
  }
}

// An earning's part in the house-rent rule of income tax (payroll stage 7, the tax year - approved by the user 2026-12-04):
// the allowance paid for rent, or a part of the "salary" the rent is measured against. Earnings only - and never the loan
// pay-out, which is not wages.
function assertTaxRoleFits(kind: SalaryComponentKind, role: TaxRole | null | undefined, loanRole: LoanRole | null | undefined) {
  if (!role) return
  if (kind !== 'EARNING' || loanRole) throw new ORPCError('BAD_REQUEST', { message: 'Only an earning of the salary counts in the house-rent rule (the rent allowance, or the salary the rent is measured against)' })
}

function assertWageClassificationFits(kind: SalaryComponentKind, classification: WageClassification | null | undefined, settlementRole: SettlementRole | null | undefined, loanRole: LoanRole | null | undefined) {
  if (!classification) return
  if (kind !== 'EARNING') throw new ORPCError('BAD_REQUEST', { message: 'Classify statutory wages on earnings. Employer PF and pension are counted from their statutory roles.' })
  if (classification !== 'EXCLUDED' && (settlementRole === 'GRATUITY' || loanRole === 'DISBURSAL')) {
    throw new ORPCError('BAD_REQUEST', { message: 'Gratuity and loan payouts are excluded from statutory wages' })
  }
}

export async function createSalaryComponent(input: z.infer<typeof createSalaryComponentInput>, actorId: ActorId) {
  assertTaxRoleFits(input.kind, input.taxRole, input.loanRole)
  assertWageClassificationFits(input.kind, input.wageClassification, input.settlementRole, input.loanRole)
  assertEnteredMonthlyFits(input.kind, input.enteredMonthly)
  assertRoleFits(input.kind, input.enteredMonthly ?? false, input.statutoryRole)
  assertSettlementRoleFits(input.kind, input.enteredMonthly ?? false, input.settlementRole, input.statutoryRole)
  assertLoanRoleFits({ kind: input.kind, enteredMonthly: input.enteredMonthly ?? false, pfWage: input.pfWage ?? false, esiWage: input.esiWage ?? true, taxable: input.taxable ?? true }, input.loanRole, input.statutoryRole, input.settlementRole)
  return salaryComponentsRepository.create(input, actorId)
}

// A component cannot turn into a deduction or stop being one: the earnings and employer contributions sit on salary
// breakups (adding up to the CTC), a deduction never does (2026-11-24). For the same reason "entered monthly" (payroll
// stage 2) can be switched only on a deduction, which is never on a breakup; an earning gets it when it is created
// (e.g. Incentive) and keeps it. Unknown id -> 404 (mapped centrally).
export async function updateSalaryComponent({ id, ...changes }: z.infer<typeof updateSalaryComponentInput>, actorId: ActorId) {
  if (Object.values(changes).some((v) => v !== undefined)) {
    const current = await salaryComponentsRepository.findById(id)
    if (current) {
      const kind = changes.kind ?? current.kind
      if (current.kind !== kind && (current.kind === 'DEDUCTION' || kind === 'DEDUCTION')) {
        throw new ORPCError('BAD_REQUEST', { message: 'A deduction cannot become an earning or an employer contribution, nor the other way round - add a new component instead' })
      }
      const enteredMonthly = changes.enteredMonthly ?? current.enteredMonthly
      assertEnteredMonthlyFits(kind, enteredMonthly)
      if (enteredMonthly !== current.enteredMonthly && kind !== 'DEDUCTION') {
        throw new ORPCError('BAD_REQUEST', { message: 'Whether an earning is entered each month is set when it is added - add a new component instead' })
      }
      const statutoryRole = changes.statutoryRole === undefined ? current.statutoryRole : changes.statutoryRole
      assertRoleFits(kind, enteredMonthly, statutoryRole)
      const settlementRole = changes.settlementRole === undefined ? current.settlementRole : changes.settlementRole
      assertSettlementRoleFits(kind, enteredMonthly, settlementRole, statutoryRole)
      const loanRole = changes.loanRole === undefined ? current.loanRole : changes.loanRole
      assertLoanRoleFits({ kind, enteredMonthly, pfWage: changes.pfWage ?? current.pfWage, esiWage: changes.esiWage ?? current.esiWage, taxable: changes.taxable ?? current.taxable }, loanRole, statutoryRole, settlementRole)
      assertTaxRoleFits(kind, changes.taxRole === undefined ? current.taxRole : changes.taxRole, loanRole)
      assertWageClassificationFits(kind, changes.wageClassification === undefined ? current.wageClassification : changes.wageClassification, settlementRole, loanRole)
    }
  }
  return salaryComponentsRepository.update(id, changes, actorId)
}

// --- From the API (data access, A4 2026-11-18): one list for every company - Salary · Setup Edit for all companies
// (Organization Edit until 2026-12-19) ---
export async function createSalaryComponentFor(viewer: CurrentUser, input: z.infer<typeof createSalaryComponentInput>) {
  assertGroupWide(viewer, 'SALARY_SETUP', 'The list of salary components')
  return createSalaryComponent(input, viewer.employeeId)
}
export async function updateSalaryComponentFor(viewer: CurrentUser, input: z.infer<typeof updateSalaryComponentInput>) {
  assertGroupWide(viewer, 'SALARY_SETUP', 'The list of salary components')
  return updateSalaryComponent(input, viewer.employeeId)
}
