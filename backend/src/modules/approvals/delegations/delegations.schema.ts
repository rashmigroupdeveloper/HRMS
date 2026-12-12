import { z } from 'zod'
import { idSchema } from '#shared/schemas/common.schema'
import { employeesSchemas } from '#modules/employees'
const calendarDate = z.coerce.date().refine(d => d.getTime() % 86400000 === 0, 'Choose a calendar date')
export const saveDelegationInput = z.object({ companyIds: z.array(idSchema).min(1).max(200).refine(ids => new Set(ids).size === ids.length, { message: 'Each company once' }), fromEmployeeCode: employeesSchemas.employeeCodeSchema.optional(), toEmployeeCode: employeesSchemas.employeeCodeSchema, fromDate: calendarDate, toDate: calendarDate }).refine(v => v.fromDate <= v.toDate, { message: 'End date cannot be before the start', path: ['toDate'] })
export const delegationIdInput = z.object({ id: idSchema })
export const delegationListInput = z.object({ companyId: idSchema.optional(), page: z.number().int().min(1).max(100000).default(1) })
