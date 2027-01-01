import { prisma, type DbClient } from '#core/db/prisma'

// Database access for the deductions (payroll stage 4): what earlier pay runs of the tax year gave the same people -
// their taxable earnings and income tax - for the month's TDS.

// Every line of the people's earlier runs of the tax year (pay months from..before `beforePayMonth`, any company of the
// group: a transfer keeps one year's tax), other than the run being worked out, with what the TDS needs of each component.
// `finalisedOnly` (the payroll setting tdsCountsDraftRuns off - the default, stage 5): only finalised runs count;
// `releasedOnly` (an employee's own tax sheet, stage 7): only finalised runs whose payslips are released
// data access: the people of one pay run (found with whole-company Payroll scope) - or one employee's tax sheet, or the
// people of a company's yearly tax sheet (Payroll and Salary View over the whole company); their own earlier pay in the
// tax year is needed for their income tax whichever company paid it
export async function listEarlierTaxLines(employeeIds: number[], taxYearFrom: Date, beforePayMonth: Date, which: { exceptRunId?: number; throughPayMonth?: boolean; finalisedOnly: boolean; releasedOnly?: boolean }, db: DbClient = prisma) {
  const rows = await db.payrollRunLine.findMany({
    where: {
      runEmployee: {
        employeeId: { in: employeeIds },
        run: {
          ...(which.exceptRunId !== undefined && { id: { not: which.exceptRunId } }),
          payMonth: which.throughPayMonth ? { gte: taxYearFrom, lte: beforePayMonth } : { gte: taxYearFrom, lt: beforePayMonth },
          ...((which.finalisedOnly || which.releasedOnly) && { status: 'FINALISED' as const }),
          ...(which.releasedOnly && { payslipsReleasedAt: { not: null } }),
        },
      },
    },
    select: {
      amount: true,
      kind: true,
      statutoryRole: true,
      // (stage 7: a loan instalment's line carries the month's taxable benefit of the loan as its base)
      base: true,
      loanId: true,
      taxable: true,
      taxRole: true,
      // (stage 7: an arrear line - the month it pays, which has no pay of its own when the salary was held back)
      arrearsOf: { select: { payMonth: true } },
      runEmployee: { select: { employeeId: true, run: { select: { payMonth: true, companyId: true, kind: true } } } },
    },
  })
  return rows.map((r) => ({
    employeeId: r.runEmployee.employeeId,
    // (the company that paid it - the yearly tax sheet shows this company's pay apart from the rest, stage 7 part 4)
    companyId: r.runEmployee.run.companyId,
    runKind: r.runEmployee.run.kind,
    payMonth: r.runEmployee.run.payMonth,
    amount: r.amount.toNumber(),
    kind: r.kind,
    taxable: r.taxable,
    taxRole: r.taxRole,
    loanBenefit: r.loanId !== null && r.kind === 'DEDUCTION' ? (r.base?.toNumber() ?? 0) : 0,
    statutoryRole: r.statutoryRole,
    arrearsOfMonth: r.arrearsOf?.payMonth ?? null,
  }))
}
