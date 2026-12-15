import { accessProcedure, authedProcedure } from '#core/rpc/procedures'
import {
  addFileInput,
  createAnnouncementInput,
  fileIdInput,
  updateAnnouncementInput,
  withdrawAnnouncementInput,
} from './announcements.schema.js'
import * as announcementsService from './announcements.service.js'

// Routes + controller layer. Reading one's own announcements and their files: any logged-in employee (the service checks
// the audience). The role portal's list: Announcements View; posting, changing, withdrawing and files: Announcements Edit
// (the service checks the data access over the whole audience).
const viewProcedure = accessProcedure('ANNOUNCEMENTS', 'READ')
const changeProcedure = accessProcedure('ANNOUNCEMENTS', 'WRITE')

export const announcementsRouter = {
  mine: authedProcedure.handler(({ context }) => announcementsService.listMine(context.user)),
  file: authedProcedure.input(fileIdInput).handler(({ input, context }) => announcementsService.downloadFile(context.user, input)),
  list: viewProcedure.handler(({ context }) => announcementsService.listAnnouncements(context.user)),
  create: changeProcedure.input(createAnnouncementInput).handler(({ input, context }) => announcementsService.createAnnouncement(context.user, input)),
  update: changeProcedure.input(updateAnnouncementInput).handler(({ input, context }) => announcementsService.updateAnnouncement(context.user, input)),
  withdraw: changeProcedure.input(withdrawAnnouncementInput).handler(({ input, context }) => announcementsService.withdrawAnnouncement(context.user, input)),
  addFile: changeProcedure.input(addFileInput).handler(({ input, context }) => announcementsService.addFile(context.user, input)),
  removeFile: changeProcedure.input(fileIdInput).handler(({ input, context }) => announcementsService.removeFile(context.user, input)),
}
