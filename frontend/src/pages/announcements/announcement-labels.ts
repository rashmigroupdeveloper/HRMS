import type { Tone } from '@/components/Pill'
import type { client } from '@/lib/orpc'
import { formatDate, relativeDay } from '@/lib/utils'

// Announcements (the user, 2026-12-16): the texts and helpers the pages, the home tile and their skeletons share.

export type ManagedAnnouncement = Awaited<ReturnType<typeof client.announcements.list>>[number]
export type MyAnnouncement = Awaited<ReturnType<typeof client.announcements.mine>>['showing'][number]
export type AnnouncementStatus = ManagedAnnouncement['status']
export type AnnouncementFile = MyAnnouncement['files'][number]
export type AudienceRow = { companyId: number | null; plantId: number | null; departmentId: number | null }

export const ANNOUNCEMENTS_TITLE = 'Announcements'
export const EARLIER_TITLE = 'Earlier'
// the line under the title, on the page and the home tile
export const ANNOUNCEMENTS_SUB = 'Notices for you from the company'
export const LATEST_LABEL = 'Latest'

export const STATUS: Record<AnnouncementStatus, [label: string, tone: Tone]> = {
  SHOWING: ['Showing', 'positive'],
  UPCOMING: ['Upcoming', 'info'],
  ENDED: ['Ended', 'neutral'],
  WITHDRAWN: ['Withdrawn', 'negative'],
}

// the same limits as backend/src/modules/announcements/announcements.schema.ts - change both together
export const MAX_FILES = 5
export const MAX_FILE_BYTES = 5 * 1024 * 1024
export const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png']

// "240 KB", "1.2 MB"
export function fileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// "16 Dec 2026 – 31 Dec 2026", or "From 16 Dec 2026" when it shows until withdrawn
export function shownDays(from: Date, until: Date | null) {
  return until ? `${formatDate(from)} – ${formatDate(until)}` : `From ${formatDate(from)}`
}

// "Showing until 31 Dec 2026", or "Showing until withdrawn"
export function untilText(until: Date | null) {
  return until ? `Showing until ${formatDate(until)}` : 'Showing until withdrawn'
}

// "Today", "2 days ago", "In 3 days" - how long ago it started showing
export function sinceText(day: Date) {
  const text = relativeDay(day.getTime(), Date.now())
  return text.charAt(0).toUpperCase() + text.slice(1)
}

type NamedRow = AudienceRow & { company: { code: string } | null; plant: { name: string } | null; department: { name: string } | null }

// One audience row in words: "Whole group", "RML", "RML · Kharagpur Works", "RML · all plants · Human Resources"
export function audienceText(row: NamedRow) {
  if (row.companyId === null) return row.department ? `All companies · ${row.department.name}` : 'Whole group'
  return [row.company?.code, row.plant?.name ?? (row.department ? 'all plants' : null), row.department?.name].filter(Boolean).join(' · ')
}
