import { z } from 'zod'
import { hasPaiseOnly } from '#shared/utils/money'
const id = z.number().int().positive()
export const money = z.number().min(0).max(10000000).refine(hasPaiseOnly, 'Use at most two decimal places')
export const rangeInput = z.object({
    from: z.date(), to: z.date(), companyId: id.optional(), departmentId: id.optional(), search: z.string().trim().max(100).optional(), status: z.enum(['ALL', 'REVIEW', 'READY', 'RELEASED', 'IN_PAYROLL', 'COLLECTED', 'FREE']).default('ALL'), page: z.number().int().min(1).max(10000).default(1)
}).refine(v => v.from <= v.to && v.to.getTime() - v.from.getTime() <= 366 * 86400000, 'Choose a date range up to one year')
export const policyInput = z.object({
    companyId: id.nullable(), departmentId: id.nullable(), expectedVersion: z.number().int().min(0), effectiveFrom: z.date(), isEnabled: z.boolean(), mode: z.enum(['FULL_COST', 'DISCOUNT_PERCENT', 'FREE']), discountPercent: money.max(100).nullable(), deductionComponentId: id.nullable(), authorisationReference: z.string().trim().min(5).max(2000)
}).refine(v => v.departmentId === null || v.companyId !== null, 'Choose a company for a department rule').refine(v => v.mode === 'DISCOUNT_PERCENT' ? v.discountPercent !== null : v.discountPercent === null, 'Enter a percentage only for Discount')
export const importInput = z.object({
    file: z.file().min(1).max(10 * 1024 * 1024), reviewToken: z.string().regex(/^[a-f0-9]{64}$/).optional(), keepDuplicates: z.array(z.object({
        rowNumber: id, reason: z.string().trim().min(10).max(1000)
    })).max(1000).default([])
})
export const correctionInput = z.object({
    id, actualUnitPrice: money, reason: z.string().trim().min(10).max(2000), expectedUpdatedAt: z.date()
})
export const releaseInput = z.object({
    ids: z.array(id).min(1).max(2000), reviewToken: z.string().regex(/^[a-f0-9]{64}$/)
})
export const releasePreviewInput = z.object({
    ids: z.array(id).min(1).max(2000)
})
export const voidInput = z.object({
    id, expectedChargeId: id, reason: z.string().trim().min(10).max(2000)
})
export const idInput = z.object({
    id
})
