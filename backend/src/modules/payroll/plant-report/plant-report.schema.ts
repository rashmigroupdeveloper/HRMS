import { z } from 'zod'
import { idSchema } from '#shared/schemas/common.schema'

// Stage 3: Plant-based headcount and total salary report (monthly worked-out payroll runs OR active workforce salaries).
export const plantReportInput = z
  .object({
    source: z.enum(['PAYROLL', 'ACTIVE']).default('PAYROLL'),
    basis: z.enum(['MIS', 'LEGAL']).default('MIS'),
    // PAYROLL source only: pay month (YYYY-MM-01 UTC) or a specific runId.
    payMonth: z.date().optional(),
    runId: idSchema.optional(),
    // Optional filters: legal billing company (companyId) or current working MIS company / sales group.
    companyId: idSchema.optional(),
    salesGroup: z.enum(['SALES', 'NON_SALES', 'NONE']).optional(),
  })
  .strict()

export type PlantReportInput = z.infer<typeof plantReportInput>
