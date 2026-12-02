import { z } from 'zod'
import { idSchema, calendarDateSchema } from '#shared/schemas/common.schema'
export const companyInput=z.object({companyId:idSchema})
export const policyInput=companyInput.extend({leaveTypeId:idSchema,expectedVersion:z.number().int().nonnegative(),effectiveFrom:calendarDateSchema,isEnabled:z.boolean(),maximumDays:z.number().positive().max(366).multipleOf(0.01),retainedDays:z.number().nonnegative().max(3660).multipleOf(0.01),yearlyDays:z.number().positive().max(366).multipleOf(0.01),basisComponentId:idSchema,monthlyDays:z.number().positive().max(366).multipleOf(0.01),earningComponentId:idSchema}).refine(v=>v.maximumDays<=v.yearlyDays,'Per-request limit cannot exceed the yearly limit')
export const requestInput=z.object({leaveTypeId:idSchema,days:z.number().positive().max(366).multipleOf(0.01).multipleOf(0.5),effectiveDate:calendarDateSchema,reason:z.string().trim().min(10).max(1000)})
export const listInput=z.object({from:calendarDateSchema,to:calendarDateSchema,companyId:idSchema.optional()}).refine(v=>v.to>=v.from,'End must follow start')
export const getInput=z.object({approvalRequestId:idSchema})
export const transferAllocation=z.array(z.object({leaveTypeId:idSchema,carriedDays:z.number().nonnegative().max(9999).multipleOf(0.01),encashmentId:idSchema.optional()})).max(100).refine(rows=>new Set(rows.map(r=>r.leaveTypeId)).size===rows.length,'List each leave type once')
