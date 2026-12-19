import { z } from 'zod'
import { idSchema } from '#shared/schemas/common.schema'
import { employeeCodeSchema } from '../employees.schema.js'

// The Salaries page's list (the user, 2026-12-19): everyone's current salary, filtered like a list of employees.
const filters = {
  // matches the employee code or any part of the name
  search: z.string().trim().max(100).optional(),
  // any of these; an empty list = no filter (legal placement - the salary follows the legal employer)
  companyIds: z.array(idSchema).max(100).optional(),
  plantIds: z.array(idSchema).max(200).optional(),
  departmentIds: z.array(idSchema).max(100).optional(),
  // WORKING (default) = active and on notice; EXITED = those who left; ALL = both
  status: z.enum(['WORKING', 'EXITED', 'ALL']).optional(),
  // WITH = only those with a salary saved; WITHOUT = only those without one (to load or correct); MISMATCH = only those
  // whose salary shown has a monthly breakup that does not add up to the annual CTC / 12, to the paisa (2026-12-19)
  salary: z.enum(['WITH', 'WITHOUT', 'MISMATCH']).optional(),
  // the annual fixed CTC of the salary shown (in force today, else the first still to start), at least / at most - in
  // whole units of each person's own currency (2026-12-19); either set = only people with a salary
  ctcFrom: z.number().int().min(0).max(2_000_000_000).optional(),
  ctcTo: z.number().int().min(0).max(2_000_000_000).optional(),
  // the salary structure recorded on the salary shown (2026-12-19 - to find whose components to change when it changes);
  // NONE = no structure recorded (typed, loaded from a sheet, or saved before)
  structureId: z.union([idSchema, z.literal('NONE')]).optional(),
}

export const listSalariesInput = z
  .object({
    ...filters,
    // 1 = first page
    page: z.number().int().min(1).max(100_000).optional(),
    pageSize: z.number().int().min(1).max(100).optional(),
  })
  .strict()
  .optional()

export const exportSalariesInput = z
  .object({
    ...filters,
    // the filters as the screen shows them, for the file's cover sheet
    selection: z.string().max(300).optional(),
  })
  .strict()
  .optional()

export type SalaryFilters = { [K in keyof typeof filters]?: z.infer<(typeof filters)[K]> }

// One employee's salary on the page's "One employee" view (the user, 2026-12-19); none = one's own
export const getSalaryInput = z.object({ employeeCode: employeeCodeSchema.optional() }).strict().optional()
