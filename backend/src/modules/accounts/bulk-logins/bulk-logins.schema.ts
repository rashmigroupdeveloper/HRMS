import { employeesSchemas } from '#modules/employees'
import { z } from 'zod'

// A2 (the user, 2026-12-10): logins for many employees at once - chosen from the list of people without a login, or
// from an Excel list of employee codes. Each gets a temporary password by e-mail; no role is ever given.

const id = z.number().int().positive()
// a call hashes one password per person (about 0.2 s each) - the page sends the people in groups of this size
export const MAX_PER_CALL = 25
export const MAX_SHEET_BYTES = 5 * 1024 * 1024
export const MAX_SHEET_ROWS = 5000
// "all matching": at most this many codes come back for one run
export const MAX_CODES = 5000

// The people without a login the viewer may give one to
export const candidatesInput = z
  .object({
    companyId: id.optional(),
    plantId: id.optional(),
    departmentId: id.optional(),
    // employee code or name, any part
    search: z.string().trim().max(100).optional(),
    page: z.number().int().min(1).max(100000).default(1),
    pageSize: z.number().int().min(1).max(200).default(50),
    // also the codes of everyone matching who can be e-mailed (for "all matching")
    withCodes: z.boolean().optional(),
  })
  .strict()

export const createInput = z.object({ employeeCodes: z.array(employeesSchemas.employeeCodeSchema).min(1).max(MAX_PER_CALL) }).strict()

const file = z.file().min(1, 'The file is empty').max(MAX_SHEET_BYTES, 'The file must be 5 MB or smaller')
const sheet = z.string().trim().min(1).max(100).optional()
const column = z.number().int().min(0).max(500)
export const sheetReadInput = z.object({ file, sheet }).strict()
// which column has the employee codes, and - to confirm a number written without its leading zeros - the names
export const sheetCheckInput = z
  .object({ file, sheet, codeColumn: column, nameColumn: column.optional() })
  .strict()
  .refine((v) => v.nameColumn === undefined || v.nameColumn !== v.codeColumn, { message: 'The name and the employee code are two columns', path: ['nameColumn'] })

export type CandidatesInput = z.infer<typeof candidatesInput>
export type CreateInput = z.infer<typeof createInput>
export type SheetReadInput = z.infer<typeof sheetReadInput>
export type SheetCheckInput = z.infer<typeof sheetCheckInput>
