import { candidatesService } from '#modules/candidates'
import { letterTemplatesService } from '#modules/letter-templates'
import { createdBy, prisma } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { createEmployee } from './organization.js'

type Input = Omit<Parameters<typeof candidatesService.createCandidate>[0], 'approvedPositionId' | 'hiringReason'>
// Synthetic fixtures only: old tests exercise candidate subsystems rather than the vacancy intake form.
export async function createApprovedCandidate(input: Input, viewer: CurrentUser, reviewers?: { managerId: number; hodId: number }) {
  const employee = reviewers && input.departmentId ? null : await createEmployee({ companyId:input.companyId,plantId:input.plantId,...(input.departmentId && {departmentId:input.departmentId}) })
  const departmentId = input.departmentId ?? employee!.department!.id
  const position = await prisma.approvedPosition.create({data:{
    title:'Synthetic approved test position',approvalReference:`TEST-${Date.now()}-${Math.random()}`,approvedOn:new Date('2026-01-01'),
    companyId:input.companyId,plantId:input.plantId,departmentId,managerId:reviewers?.managerId??employee!.id,hodId:reviewers?.hodId??employee!.id,
    annualCtcMin:1,annualCtcMax:2_000_000_000,currency:input.ctcCurrency??'INR',openings:1,...createdBy(0),
  },select:{id:true}})
  return candidatesService.createCandidate({...input,departmentId,approvedPositionId:position.id,hiringReason:'NEW_POSITION'},viewer)
}

// A shared Letter of Intent template for hiring reviews (the review is sent with one since 2026-12-13) - made once per run
let loiTemplate: Promise<number> | undefined
export function testLoiTemplateId() {
  loiTemplate ??= letterTemplatesService
    .createTemplate({ kind: 'LETTER_OF_INTENT', name: `Test LOI ${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Letter of Intent.' }] }] } }, 0)
    .then((t) => t.id)
  return loiTemplate
}
