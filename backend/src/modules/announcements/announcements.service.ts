import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import { levelOver } from '#core/auth/scope'
import { prisma, type AccessLevel } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { deleteFile as deleteStoredFile, namedOwner, readStoredFile, saveFile } from '#core/storage/file-storage'
import { today } from '#shared/utils/dates'
import { cleanFileName, detectFileType } from '#shared/utils/file-type'
import { employeesService } from '#modules/employees'
import * as announcementsRepository from './announcements.repository.js'
import {
  MAX_FILES,
  type addFileInput,
  type createAnnouncementInput,
  type fileIdInput,
  type updateAnnouncementInput,
  type withdrawAnnouncementInput,
} from './announcements.schema.js'

// Announcements (approved by the user, 2026-12-16): a notice for a group of employees, shown in Employee self-service from
// its first day to its last. Rules:
// - Who it is for: audience rows (company -> plant -> department, null = all). A reader is in it when their legal or
//   working placement fits a row (employeesService.workPlacesOf), as they are placed today.
// - Posting, changing, withdrawing and its files: Announcements Edit covering EVERY audience row in full (levelOver) -
//   a change of the audience needs it over the old rows and the new. Posted directly, no approval; never e-mailed.
// - The role portal's list: Announcements View covering the whole audience; anything else reads as not there.
// - Withdrawn = shown to nobody from then on, kept for the record; nothing is ever deleted (a file taken off keeps its
//   stored copy).

const AREA = 'ANNOUNCEMENTS' as const
// a reader also sees the announcements that ended in the last year
const PAST_DAYS = 365

type Announcement = NonNullable<Awaited<ReturnType<typeof announcementsRepository.findById>>>
type AudienceRow = announcementsRepository.AudienceRow

export type AnnouncementStatus = 'UPCOMING' | 'SHOWING' | 'ENDED' | 'WITHDRAWN'

const rowsOf = (announcement: Announcement): AudienceRow[] =>
  announcement.audience.map(({ companyId, plantId, departmentId }) => ({ companyId, plantId, departmentId }))
const sameRow = (a: AudienceRow, b: AudienceRow) => a.companyId === b.companyId && a.plantId === b.plantId && a.departmentId === b.departmentId
const distinctRows = (rows: AudienceRow[]) => rows.filter((row, i) => rows.findIndex((other) => sameRow(row, other)) === i)
const endedSince = (on: Date) => new Date(on.getTime() - PAST_DAYS * 86_400_000)

// Whether the viewer's active role has the area at `level` over every row in full
function covers(viewer: CurrentUser, rows: AudienceRow[], level: AccessLevel) {
  return (
    rows.length > 0 &&
    rows.every((row) => {
      const have = levelOver(viewer, AREA, row)
      return have === 'WRITE' || (have === 'READ' && level === 'READ')
    })
  )
}

function assertMayPostTo(viewer: CurrentUser, rows: AudienceRow[]) {
  if (!covers(viewer, rows, 'WRITE')) {
    throw new ORPCError('FORBIDDEN', {
      message: "Your active role's Announcements Edit does not cover all of this audience - choose only companies, plants or departments it covers in full",
    })
  }
}

function statusOf(announcement: Pick<Announcement, 'withdrawnAt' | 'showFrom' | 'showUntil'>, on: Date): AnnouncementStatus {
  if (announcement.withdrawnAt) return 'WITHDRAWN'
  if (announcement.showFrom > on) return 'UPCOMING'
  if (announcement.showUntil && announcement.showUntil < on) return 'ENDED'
  return 'SHOWING'
}

// One announcement in the role portal: outside the viewer's View it is not found (never reveal it exists); to change it,
// Edit over its whole audience and not withdrawn
async function getForViewer(viewer: CurrentUser, id: number, level: AccessLevel) {
  const announcement = await announcementsRepository.findById(id)
  if (!announcement || !covers(viewer, rowsOf(announcement), 'READ')) throw new ORPCError('NOT_FOUND', { message: 'Announcement not found' })
  if (level === 'WRITE') {
    assertMayPostTo(viewer, rowsOf(announcement))
    if (announcement.withdrawnAt) throw new ORPCError('CONFLICT', { message: 'This announcement was withdrawn - it can no longer be changed' })
  }
  return announcement
}

// --- reading ---

// Employee self-service: the announcements addressed to me - those showing today and those that ended in the last year
export async function listMine(viewer: CurrentUser) {
  const on = today()
  const places = await employeesService.workPlacesOf(viewer.employeeId)
  const rows = await announcementsRepository.listForReader(places, on, endedSince(on))
  const person = await employeesService.lookupPeople(rows.map((a) => a.createdById))
  const items = rows.map((a) => ({
    id: a.id,
    title: a.title,
    body: a.body,
    showFrom: a.showFrom,
    showUntil: a.showUntil,
    files: a.files,
    postedBy: person(a.createdById),
  }))
  return {
    showing: items.filter((a) => !a.showUntil || a.showUntil >= on),
    past: items.filter((a) => a.showUntil && a.showUntil < on).sort((x, y) => y.showUntil!.getTime() - x.showUntil!.getTime()),
  }
}

// The role portal: every announcement whose whole audience the viewer's Announcements View covers, the latest first
export async function listAnnouncements(viewer: CurrentUser) {
  const on = today()
  const rows = (await announcementsRepository.list()).filter((a) => covers(viewer, rowsOf(a), 'READ'))
  const person = await employeesService.lookupPeople(rows.flatMap((a) => [a.createdById, a.withdrawnById]))
  return rows.map((a) => ({
    id: a.id,
    title: a.title,
    body: a.body,
    showFrom: a.showFrom,
    showUntil: a.showUntil,
    status: statusOf(a, on),
    audience: a.audience,
    files: a.files,
    postedAt: a.createdAt,
    postedBy: person(a.createdById),
    withdrawnAt: a.withdrawnAt,
    withdrawnBy: person(a.withdrawnById),
    // the version a change must name
    updatedAt: a.updatedAt,
    canChange: !a.withdrawnAt && covers(viewer, rowsOf(a), 'WRITE'),
  }))
}

// --- posting and changing ---

export async function createAnnouncement(viewer: CurrentUser, input: z.infer<typeof createAnnouncementInput>) {
  const audience = distinctRows(input.audience)
  assertMayPostTo(viewer, audience)
  if (input.showFrom < today()) throw new ORPCError('BAD_REQUEST', { message: 'The first day cannot be in the past' })
  const { title, body, showFrom, showUntil } = input
  return announcementsRepository.create({ title, body, showFrom, showUntil, audience }, viewer.employeeId)
}

// A typo can be fixed while it shows - the change history keeps the old text. A changed first or last day cannot be in
// the past (taking it down early is withdrawing).
export async function updateAnnouncement(viewer: CurrentUser, input: z.infer<typeof updateAnnouncementInput>) {
  const { id, expectedUpdatedAt, audience: wanted, title, body, showFrom, showUntil } = input
  const current = await getForViewer(viewer, id, 'WRITE')
  const audience = distinctRows(wanted)
  assertMayPostTo(viewer, audience)
  const on = today()
  if (showFrom.getTime() !== current.showFrom.getTime() && showFrom < on) {
    throw new ORPCError('BAD_REQUEST', { message: 'A changed first day cannot be in the past' })
  }
  if (showUntil && showUntil.getTime() !== current.showUntil?.getTime() && showUntil < on) {
    throw new ORPCError('BAD_REQUEST', { message: 'A changed last day cannot be in the past - withdraw the announcement to take it down' })
  }
  const audienceChanged = audience.length !== current.audience.length || audience.some((row) => !current.audience.some((other) => sameRow(row, other)))
  return prisma.$transaction(async (tx) => {
    const changed = await announcementsRepository.update(id, expectedUpdatedAt, { title, body, showFrom, showUntil }, viewer.employeeId, tx)
    if (!changed.count) throw new ORPCError('CONFLICT', { message: 'Someone changed or withdrew this announcement meanwhile - refresh and try again' })
    if (audienceChanged) await announcementsRepository.replaceAudience(id, audience, viewer.employeeId, tx)
    return (await announcementsRepository.findVersion(id, tx))!
  })
}

export async function withdrawAnnouncement(viewer: CurrentUser, { id, expectedUpdatedAt }: z.infer<typeof withdrawAnnouncementInput>) {
  await getForViewer(viewer, id, 'WRITE')
  const changed = await announcementsRepository.withdraw(id, expectedUpdatedAt, viewer.employeeId)
  if (!changed.count) throw new ORPCError('CONFLICT', { message: 'Someone changed or withdrew this announcement meanwhile - refresh and try again' })
  return { id }
}

// --- files ---

export async function addFile(viewer: CurrentUser, { announcementId, file }: z.infer<typeof addFileInput>) {
  const announcement = await getForViewer(viewer, announcementId, 'WRITE')
  if (announcement.files.length >= MAX_FILES) throw new ORPCError('BAD_REQUEST', { message: `An announcement has at most ${MAX_FILES} files` })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const mimeType = detectFileType(bytes)
  if (!mimeType) throw new ORPCError('BAD_REQUEST', { message: 'Only PDF, JPG or PNG files can be attached' })
  const storageKey = await saveFile({ area: 'announcements', owner: [namedOwner(announcement.id, announcement.title)], what: 'FILE' }, mimeType, bytes)
  try {
    return await prisma.$transaction(async (tx) => {
      const saved = await announcementsRepository.createFile(
        { announcementId, storageKey, fileName: cleanFileName(file.name, 'attachment'), mimeType, sizeBytes: bytes.length },
        viewer.employeeId,
        tx,
      )
      // two uploads at once must not pass the limit together
      if ((await announcementsRepository.countFiles(announcementId, tx)) > MAX_FILES) {
        throw new ORPCError('BAD_REQUEST', { message: `An announcement has at most ${MAX_FILES} files` })
      }
      return saved
    })
  } catch (error) {
    await deleteStoredFile(storageKey)
    throw error
  }
}

// Takes a file off the announcement; its stored copy is kept for recovery (the change history keeps its key)
export async function removeFile(viewer: CurrentUser, { id }: z.infer<typeof fileIdInput>) {
  const file = await announcementsRepository.findFile(id)
  if (!file) throw new ORPCError('NOT_FOUND', { message: 'File not found' })
  await getForViewer(viewer, file.announcementId, 'WRITE')
  return announcementsRepository.deleteFile(id)
}

// A reader opens the files of an announcement they see; the role portal those within its Announcements View
export async function downloadFile(viewer: CurrentUser, { id }: z.infer<typeof fileIdInput>) {
  const file = await announcementsRepository.findFile(id)
  if (!file || !(await mayOpen(viewer, file.announcementId))) throw new ORPCError('NOT_FOUND', { message: 'File not found' })
  const bytes = await readStoredFile(file.storageKey)
  return new File([new Uint8Array(bytes)], file.fileName, { type: file.mimeType })
}

async function mayOpen(viewer: CurrentUser, announcementId: number) {
  const on = today()
  const places = await employeesService.workPlacesOf(viewer.employeeId)
  if (await announcementsRepository.isForReader(announcementId, places, on, endedSince(on))) return true
  const announcement = await announcementsRepository.findById(announcementId)
  return announcement !== null && covers(viewer, rowsOf(announcement), 'READ')
}
