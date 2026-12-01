import { accessAllProcedure, authedProcedure, selfServiceProcedure } from '#core/rpc/procedures'
import { getProfileRequestInput, listProfileRequestsInput, profileRequestIdInput, submitProfileChangeInput } from './profile-requests.schema.js'
import * as service from './profile-requests.service.js'

// Self-service family & nominee change requests (2026-11-30). Own view & submit strictly bind to viewer.employeeId;
// HR review & queue require both Employees View and Personal details access covering the employee.
export const profileRequestsRouter = {
  mine: selfServiceProcedure.handler(({ context }) => service.mine(context.user)),
  submit: selfServiceProcedure.input(submitProfileChangeInput).handler(({ context, input }) => service.submit(context.user, input)),
  withdraw: selfServiceProcedure.input(profileRequestIdInput).handler(({ context, input }) => service.withdraw(context.user, input.id)),
  get: authedProcedure.input(getProfileRequestInput).handler(({ context, input }) => service.getBy(context.user, input)),
  list: accessAllProcedure(['EMPLOYEES', 'READ'], ['EMPLOYEE_PERSONAL_DETAILS', 'READ'])
    .input(listProfileRequestsInput)
    .handler(({ context, input }) => service.list(context.user, input)),
}
