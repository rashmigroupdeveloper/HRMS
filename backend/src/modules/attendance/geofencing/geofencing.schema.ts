import { idSchema } from '#shared/schemas/common.schema'
import { z } from 'zod'
import { employeeCodeSchema } from '../attendance.schema.js'

const modeSchema = z.enum(['OFF', 'GEOFENCED', 'TRACKED'])

export const setSitesInput = z.object({ workLocationIds: z.array(idSchema).min(1).max(500), mode: modeSchema }).strict()

export const listPeopleInput = z
  .object({
    search: z.string().trim().max(100).optional(),
    companyIds: z.array(idSchema).max(100).optional(),
    departmentIds: z.array(idSchema).max(200).optional(),
    workLocationIds: z.array(idSchema).max(200).optional(),
    // the mode that applies to them (their own, else their location's)
    mode: modeSchema.optional(),
    // true: only those with a mode of their own; false: only those following their location
    own: z.boolean().optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(50),
  })
  .strict()

export const setPeopleInput = z
  .object({
    employeeCodes: z.array(employeeCodeSchema).min(1).max(2000),
    // null: follow their work location again
    mode: modeSchema.nullable(),
  })
  .strict()

export type SetSitesInput = z.infer<typeof setSitesInput>
export type ListPeopleInput = z.infer<typeof listPeopleInput>
export type SetPeopleInput = z.infer<typeof setPeopleInput>
