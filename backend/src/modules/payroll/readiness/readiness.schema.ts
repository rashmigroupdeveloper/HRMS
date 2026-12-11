import { z } from 'zod'

// Pre-payroll readiness & missing employee data follow-up:
// surfaces empty statutory/master settings before creating a run and audits active India-payroll employees for
// missing salary, work location, PAN, Aadhaar, UAN, DOB, or salary bank account within the viewer's data scope.

export const GAP_KINDS = [
  'NO_SALARY',
  'NO_WORK_LOCATION',
  'NO_PAN',
  'NO_AADHAAR',
  'NO_BANK',
  'NO_UAN',
  'NO_DOB',
] as const
export type GapKind = (typeof GAP_KINDS)[number]

const midnight = (d: Date) =>
  d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0

const monthSchema = z
  .date()
  .refine((d) => midnight(d) && d.getUTCDate() === 1 && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100, 'Choose a valid pay month')

const idSchema = z.number().int().positive()

export const readinessInput = z
  .object({
    payMonth: monthSchema.optional(),
    companyId: idSchema.optional(),
    gap: z.enum(GAP_KINDS).optional(),
    search: z.string().trim().max(100).optional(),
    page: z.number().int().min(1).max(100000).default(1),
    pageSize: z.number().int().min(1).max(200).default(50),
  })
  .strict()
  .optional()

export const readinessExportInput = z
  .object({
    payMonth: monthSchema.optional(),
    companyId: idSchema.optional(),
    gap: z.enum(GAP_KINDS).optional(),
    search: z.string().trim().max(100).optional(),
  })
  .strict()
  .optional()

export type ReadinessInput = z.infer<typeof readinessInput>
export type ReadinessExportInput = z.infer<typeof readinessExportInput>
