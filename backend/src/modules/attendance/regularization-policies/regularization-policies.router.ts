import { accessProcedure } from '#core/rpc/procedures'
import { listInput } from '#shared/schemas/common.schema'
import { createRegularizationPolicyInput, updateRegularizationPolicyInput } from './regularization-policies.schema.js'
import * as regularizationPoliciesService from './regularization-policies.service.js'

// attendance.regularizationPolicies.* (2026-12-11) - read: Attendance setup View; set up: Attendance setup Edit for all
// companies (checked in the service).
const editProcedure = accessProcedure('ATTENDANCE_SETUP', 'WRITE')

export const regularizationPoliciesRouter = {
  list: accessProcedure('ATTENDANCE_SETUP', 'READ').input(listInput).handler(({ input, context }) => regularizationPoliciesService.listPolicies(context.user, input?.includeInactive)),
  create: editProcedure.input(createRegularizationPolicyInput).handler(({ input, context }) => regularizationPoliciesService.createPolicy(input, context.user)),
  update: editProcedure.input(updateRegularizationPolicyInput).handler(({ input, context }) => regularizationPoliciesService.updatePolicy(input, context.user)),
}
