import { z } from 'zod'
import { idSchema } from '#shared/schemas/common.schema'

// Variable pay & incentives report: who ever received performance pay / incentives, bonus or allowances.
// Two sources:
//   SALARY  - from each employee's CTC salary records (performance_pay_annual + fixed bonus / perf bonus / allowance lines).
//             Needs EMPLOYEES: READ + SALARY: READ over the caller's data-access scope.
//   PAYROLL - from monthly pay-run inputs (entered_monthly earnings).
//             Needs whole-company PAYROLL: READ + whole-company SALARY: READ.
export const variablePayInput = z
  .object({
    source: z.enum(['SALARY', 'PAYROLL']).default('SALARY'),
    // Which variable component to focus on (SALARY source only)
    kind: z.enum(['ALL', 'PERFORMANCE_PAY', 'BONUS', 'ALLOWANCES']).default('ALL'),
    // Whether to include exited employees (SALARY source only)
    statusFilter: z.enum(['ALL_EVER', 'ACTIVE_CURRENT']).default('ALL_EVER'),
    companyId: idSchema.optional(),
    search: z.string().trim().max(100).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict()

export type VariablePayInput = z.infer<typeof variablePayInput>
