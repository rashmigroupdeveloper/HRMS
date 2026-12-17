import { z } from 'zod'
import { idSchema, calendarDateSchema } from '#shared/schemas/common.schema'
const note = z.string().trim().min(3).max(2000)
export const idInput = z.object({ id: idSchema })
export const categoryInput = z.object({ id: idSchema.optional(), expectedUpdatedAt: z.coerce.date().optional(), companyId: idSchema.nullable(), code: z.string().trim().toUpperCase().min(1).max(30), name: z.string().trim().min(1).max(100), managingRoleId: idSchema, returnRequired: z.boolean(), clearanceStage: z.enum(['IT', 'ADMIN']).nullable(), acknowledgementRequired: z.boolean(), isActive: z.boolean() }).refine(v => v.returnRequired === (v.clearanceStage !== null), 'Returnable categories need an IT or Admin clearance stage')
export const assetInput = z.object({ id: idSchema.optional(), expectedUpdatedAt: z.coerce.date().optional(), companyId: idSchema, plantId: idSchema, categoryId: idSchema, assetTag: z.string().trim().toUpperCase().min(1).max(80), serialNumber: z.string().trim().max(100).nullable(), description: z.string().trim().max(1000).nullable(), brand: z.string().trim().max(100).nullable(), model: z.string().trim().max(150).nullable(), purchasedOn: calendarDateSchema.nullable(), warrantyUntil: calendarDateSchema.nullable(), condition: z.enum(['GOOD', 'DAMAGED', 'UNKNOWN']) })
export const listInput = z.object({ companyId: idSchema.optional(), plantId: idSchema.optional(), categoryId: idSchema.optional(), categoryCodes: z.array(z.string().trim().toUpperCase().min(1).max(30)).max(10).optional(), search: z.string().trim().max(100).optional(), view: z.enum(['ALL', 'STOCK', 'ASSIGNED', 'LEAVING', 'REPAIRS', 'LOST', 'RETIRED']).default('ALL'), page: z.number().int().positive().max(100000).default(1) })
export const assigneeInput = z.object({ search: z.string().trim().min(2).max(100) })
export const issueInput = idInput.extend({ employeeCode: z.string().trim().min(1).max(30).optional(), thirdPartyName: z.string().trim().min(2).max(150).optional(), thirdPartyOrg: z.string().trim().max(150).optional(), note: note.optional() }).refine(v => Boolean(v.employeeCode) !== Boolean(v.thirdPartyName) && (!v.employeeCode || !v.thirdPartyOrg), 'Choose an employee or identify a third party')
export const returnInput = idInput.extend({ condition: z.enum(['GOOD', 'DAMAGED', 'MISSING']), note })
export const maintenanceInput = idInput.extend({ kind: z.enum(['SCHEDULED', 'INCIDENT', 'DAMAGE', 'LOSS']), description: note, scheduledFor: calendarDateSchema.nullable() })
export const resolveMaintenanceInput = idInput.extend({ resolution: note, cost: z.number().nonnegative().max(999999999).nullable(), currency: z.string().regex(/^[A-Z]{3}$/).nullable(), outcome: z.enum(['IN_SERVICE', 'RETIRED']) }).refine(v => (v.cost === null) === (v.currency === null), 'Cost needs its currency')
export const uploadInput = idInput.extend({ file: z.file().min(1).max(4 * 1024 * 1024), sourceUrl: z.url().refine(v => new URL(v).protocol === 'https:').optional() })
export const imageSearchInput = z.object({ query: z.string().trim().min(3).max(160) })
export const selectImageInput = idInput.extend({ title: z.string().startsWith('File:').max(300) })
export const recoverInput = idInput.extend({ condition: z.enum(['GOOD', 'DAMAGED']), note })

export const detailInput = idInput.extend({ historyPage: z.number().int().positive().max(100000).default(1), maintenancePage: z.number().int().positive().max(100000).default(1) })
