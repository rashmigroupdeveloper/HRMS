import { accessProcedure } from '#core/rpc/procedures'
import { listPeopleInput, setPeopleInput, setSitesInput } from './geofencing.schema.js'
import * as geofencingService from './geofencing.service.js'

// attendance.geofencing.* - how people punch from their phone (2026-12-29): part of the attendance setup.
const viewProcedure = accessProcedure('ATTENDANCE_SETUP', 'READ')
const editProcedure = accessProcedure('ATTENDANCE_SETUP', 'WRITE')

export const geofencingRouter = {
  sites: viewProcedure.handler(() => geofencingService.listSites()),
  setSites: editProcedure.input(setSitesInput).handler(({ input, context }) => geofencingService.setSites(input, context.user)),
  people: viewProcedure.input(listPeopleInput).handler(({ input, context }) => geofencingService.listPeople(context.user, input)),
  setPeople: editProcedure.input(setPeopleInput).handler(({ input, context }) => geofencingService.setPeople(input, context.user)),
}
