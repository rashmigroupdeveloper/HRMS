import { z } from 'zod'
import { idSchema, calendarDateSchema } from '#shared/schemas/common.schema'
export const companyInput=z.object({companyId:idSchema})
export const policyInput=companyInput.extend({expectedVersion:z.number().int().nonnegative(),effectiveFrom:calendarDateSchema,isEnabled:z.boolean(),employmentTypes:z.array(z.enum(['PERMANENT','CONTRACT','TRAINEE','CONSULTANT','APPRENTICE'])).min(1),workforceCategories:z.array(z.enum(['WHITE_COLLAR','BLUE_COLLAR'])).min(1),minimumMinutes:z.number().int().positive().max(1440),roundingMinutes:z.number().int().positive().max(1440),maximumMinutes:z.number().int().positive().max(1440),decisionHours:z.number().int().positive().max(8760),onBreach:z.enum(['WAIT','EXPIRE','AUTO_REJECT']),allowPay:z.boolean(),allowCompOff:z.boolean(),basisComponentId:idSchema.nullable(),monthlyHours:z.number().positive().max(744).multipleOf(0.01).nullable(),multiplier:z.number().positive().max(100).multipleOf(0.001).nullable(),earningComponentId:idSchema.nullable(),minutesPerDay:z.number().int().positive().max(1440).nullable(),expiryDays:z.number().int().positive().max(3660).nullable()}).superRefine((v,c)=>{
 const problem=(path:string,message:string)=>c.addIssue({code:'custom',path:[path],message})
 if(v.minimumMinutes>v.maximumMinutes) problem('maximumMinutes','Maximum must cover the minimum')
 if(!v.allowPay&&!v.allowCompOff) problem('allowPay','Allow pay, comp-off, or both')
 if(v.allowPay&&(!v.basisComponentId||!v.monthlyHours||!v.multiplier||!v.earningComponentId)) problem('monthlyHours','Complete the pay basis, divisor, multiplier and earning component')
 if(v.allowCompOff&&(!v.minutesPerDay||!v.expiryDays)) problem('minutesPerDay','Complete the comp-off conversion and expiry')
})
export const claimInput=z.object({workDate:calendarDateSchema,minutes:z.number().int().positive().max(1440),outcome:z.enum(['PAY','COMP_OFF']),reason:z.string().trim().min(10).max(1000)})
export const previewInput=claimInput.pick({workDate:true})
export const listInput=z.object({from:calendarDateSchema,to:calendarDateSchema,companyId:idSchema.optional()}).refine(v=>v.to>=v.from,'End must follow start')
export const getInput=z.object({approvalRequestId:idSchema})
