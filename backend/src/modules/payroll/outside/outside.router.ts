import { accessProcedure } from '#core/rpc/procedures'
import { comeBackInput, outsideAttendanceInput, outsideListInput, outsidePersonInput, removeOutsideInput, setOutsideInput } from './outside.schema.js'
import * as outsideService from './outside.service.js'

// Who is paid outside HRMS (the user, 2026-12-31): an area of its own, over the employee's whole company
const view = accessProcedure('PAYROLL_OUTSIDE', 'READ')
const edit = accessProcedure('PAYROLL_OUTSIDE', 'WRITE')

export const outsideRouter = {
  // Everyone paid outside HRMS in the companies covered in full
  list: view.input(outsideListInput).handler(({ input, context }) => outsideService.listOutside(context.user, input)),
  // One employee: their months outside, and what HRMS has not deducted or paid yet
  person: view.input(outsidePersonInput).handler(({ input, context }) => outsideService.getPerson(context.user, input)),
  // Puts someone outside from a pay month
  set: edit.input(setOutsideInput).handler(({ input, context }) => outsideService.setOutside(context.user, input)),
  // Brings them back from a later pay month (or takes a planned return back)
  comeBack: edit.input(comeBackInput).handler(({ input, context }) => outsideService.comeBack(context.user, input)),
  // Removes an entry made by mistake
  remove: edit.input(removeOutsideInput).handler(({ input, context }) => outsideService.removeOutside(context.user, input)),
  // Their paid and unpaid days of a month as Excel, for whoever runs the payroll outside
  attendance: view.input(outsideAttendanceInput).handler(({ input, context }) => outsideService.attendanceSheet(context.user, input)),
}
