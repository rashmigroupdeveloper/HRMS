import { ORPCError } from '@orpc/client'

export { cn } from 'cn'

// ---- Calendar dates -------------------------------------------------------------------------------------------
// The backend keeps calendar dates (joining date, date of birth...) as Dates at UTC midnight. An
// <input type="date"> works with "YYYY-MM-DD"; converting through UTC means the day never shifts in India time.

export function toDateInput(date: Date | null | undefined): string {
  return date ? date.toISOString().slice(0, 10) : ''
}

// Today as a calendar day where the viewer is (UTC midnight, like the API's dates) - never new Date() through toISOString,
// which gives yesterday before 5:30 am in India
export function todayDay() {
  const now = new Date()
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
}

export function fromDateInput(value: string): Date | undefined {
  return value ? new Date(`${value}T00:00:00Z`) : undefined
}

// "11 Nov 2026"
export function formatDate(date: Date | null | undefined): string {
  if (!date) return '—'
  return date.toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' })
}

// A code and a name are often the same thing written two ways: letters and digits only, capitals
const plain = (value: string) => value.replace(/[^a-z0-9]/gi, '').toUpperCase()

// A cost centre by its name. Most codes are the name cut short with a made-up ending (RML_SM_DIGI_SOC_BF33 for
// RML-SM-DIGI-SOCIA-KHAR), so the code is added only when it says something different.
export function costCentreLabel(centre: { code: string; name: string }) {
  const name = plain(centre.name)
  const same = name.startsWith(plain(centre.code)) || name.startsWith(plain(centre.code.replace(/_[0-9A-F]{4}$/, '')))
  return same ? centre.name : `${centre.name} (${centre.code})`
}

// A plant by its name, never "RML · RML" (the user, 2026-12-27): only an SAP plant number is added - "RML 1 (1102)";
// a letter code (RML_PROJECT, RML_APPR) only repeats the name
export function plantLabel(plant: { plantCode: string; name: string }) {
  return /^\d+$/.test(plant.plantCode) && plant.name !== plant.plantCode ? `${plant.name} (${plant.plantCode})` : plant.name
}

// Where someone works (OUMIS): the plant and department - the company only when it is not their own
export function workingPlaceLabel(place: { company: { code: string }; plant: { plantCode: string; name: string }; department: { name: string } }, ownCompanyCode: string) {
  return [place.company.code !== ownCompanyCode && place.company.code, plantLabel(place.plant), place.department.name].filter(Boolean).join(' · ')
}

// "11 Nov 2026, 4:35 pm" in the browser's time zone (for moments, not calendar dates)
export function formatDateTime(date: Date | null | undefined): string {
  if (!date) return '—'
  return date.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

// ---- Moments in India time (HOD appointments start and end at a moment, India time for every plant - 2026-11-19) ----

const IST = 'Asia/Kolkata'
const clockAt = (date: Date) => date.toLocaleTimeString('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const dayAt = (date: Date, short?: boolean) =>
  date.toLocaleDateString('en-IN', { timeZone: IST, day: '2-digit', month: 'short', ...(short ? {} : { year: 'numeric' }) })

// A start: "20 Nov 2026" at midnight (a day), else "20 Nov 2026, 15:05"; `short`
// without the year
export function formatMoment(date: Date | null | undefined, short?: boolean): string {
  if (!date) return '—'
  const clock = clockAt(date)
  return clock === '00:00' ? dayAt(date, short) : `${dayAt(date, short)}, ${clock}`
}

// An end (the moment it stops - not included) as the last day it covers: midnight -> the day before ("19 Nov 2026"), else
// the moment ("20 Nov 2026, 15:05")
export function formatLastDay(date: Date | null | undefined, short?: boolean): string {
  if (!date) return '—'
  return clockAt(date) === '00:00' ? dayAt(new Date(date.getTime() - 1), short) : formatMoment(date, short)
}

// A time and who did it: "12 Nov 2026, 3:10 pm · Priya Sharma" (the backend sends the person as { employeeCode, name };
// "System" for scripts and automatic jobs). "—" when it has not happened.
export function formatDoneBy(date: Date | null | undefined, person: { name: string } | null | undefined): string {
  if (!date) return '—'
  return person ? `${formatDateTime(date)} · ${person.name}` : formatDateTime(date)
}

// "₹6,00,000" / "USD 85,000"
// Whole amounts without decimals (₹1,250), others to the paisa (₹48,666.67 - salary lines have 2 decimals, 2026-11-24)
export function formatMoney(amount: number, currency: string): string {
  const digits = Number.isInteger(Math.round(amount * 100) / 100) ? 0 : 2
  try {
    const domestic = currency.toUpperCase() === 'INR'
    return new Intl.NumberFormat(domestic ? 'en-IN' : 'en-US', { style: 'currency', currency, currencyDisplay: domestic ? 'symbol' : 'code', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount)
  } catch {
    return `${currency} ${amount.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
  }
}

// Money to the paisa, as the backend checks it (backend shared/utils/money.ts - change both together): sums in whole
// paise so floating point never adds a stray fraction
export const toPaise = (amount: number) => Math.round(amount * 100)
export const sumMoney = (amounts: number[]) => amounts.reduce((total, amount) => total + toPaise(amount), 0) / 100
// a salary breakup's monthly total for an annual CTC: 5,84,000 -> 48,666.67
export const monthlyOf = (annual: number) => Math.round((annual * 100) / 12) / 100

// ---- People ---------------------------------------------------------------------------------------------------

// Initials of a name, for the round avatar of a person (used by several pages): "Priya Sharma" -> "PS"
// A notice period (2026-12-22): "1M" one month, "30D" 30 days; a bare number is months (how notices saved before read, and
// how a hiring review sent before shows them). Copies of parseNotice / noticeText / noticeEnd in
// backend/src/shared/utils/notice.ts - change both together.
export function parseNotice(value: string | number | null | undefined): { count: number; unit: 'M' | 'D' } | null {
  const match = value === null || value === undefined ? null : /^(\d{1,3})\s*([MD])?$/.exec(String(value).trim().toUpperCase())
  return match ? { count: Number(match[1]), unit: match[2] === 'D' ? 'D' : 'M' } : null
}
// "1 month", "2 months", "30 days"; '—' when there is none
export function noticeText(value: string | number | null | undefined): string {
  const notice = parseNotice(value)
  if (!notice) return '—'
  return `${notice.count} ${notice.unit === 'D' ? 'day' : 'month'}${notice.count === 1 ? '' : 's'}`
}
// The day a notice given on `from` ends: calendar months clamped to the month's last day, days counted on; null when none
export function noticeEnd(from: Date, value: string | number | null | undefined): Date | null {
  const notice = parseNotice(value)
  if (!notice) return null
  if (notice.unit === 'D') return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + notice.count))
  const end = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + notice.count + 1, 0))
  return new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), Math.min(from.getUTCDate(), end.getUTCDate())))
}

// The last day of `months` calendar months from `start` (01 Jan + 6 = 30 Jun), and how long `start` to `end` is (both days
// included: whole months, then the days left; null when `end` is earlier). Copies of periodEnd / periodLength in
// backend/src/shared/utils/dates.ts - change both together.
export function periodEnd(start: Date, months: number): Date {
  const month = start.getUTCMonth() + months
  const lastDay = new Date(Date.UTC(start.getUTCFullYear(), month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(start.getUTCFullYear(), month, Math.min(start.getUTCDate(), lastDay)) - 86_400_000)
}
export function periodLength(start: Date, end: Date): { months: number; days: number } | null {
  if (end < start) return null
  let months = 0
  while (periodEnd(start, months + 1) <= end) months++
  return { months, days: Math.round((end.getTime() - periodEnd(start, months).getTime()) / 86_400_000) }
}
// "11 months", "10 months 15 days", "20 days"
export function periodText(length: { months: number; days: number }): string {
  const part = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`
  if (!length.months) return part(length.days, 'day')
  return length.days ? `${part(length.months, 'month')} ${part(length.days, 'day')}` : part(length.months, 'month')
}

export function initialsOf(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')
}

// ---- API errors -----------------------------------------------------------------------------------------------

// A message to show the user. Validation errors list every bad field ("bankAccount.ifsc: An IFSC looks like...").
export function errorMessage(error: unknown): string {
  if (error instanceof ORPCError) {
    const issues = (error.data as { issues?: { path: string; message: string }[] } | undefined)?.issues
    if (issues?.length) return issues.map((issue) => (issue.path ? `${issue.path}: ${issue.message}` : issue.message)).join(' · ')
    return error.message
  }
  if (error instanceof TypeError) return 'Cannot reach the server. Check your connection and try again.'
  return 'Something went wrong. Please try again.'
}

// Opens a file the API returns (e.g. a PDF letter) in a new tab; a failure goes to `onError` as a message
export async function openPdf(load: () => Promise<Blob>, onError: (message: string) => void) {
  try {
    const blob = await load()
    window.open(URL.createObjectURL(blob), '_blank', 'noopener')
  } catch (error) {
    onError(errorMessage(error))
  }
}

// Saves a file the API returns (e.g. an Excel export) to the computer, under the name the API gave it; a failure goes
// to `onError` as a message
export async function downloadFile(load: () => Promise<Blob>, onError: (message: string) => void) {
  try {
    const blob = await load()
    const url = URL.createObjectURL(blob)
    const link = Object.assign(document.createElement('a'), { href: url, download: blob instanceof File ? blob.name : 'download' })
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  } catch (error) {
    onError(errorMessage(error))
  }
}

// A file the API returned (e.g. an image) as a data: URL for <img src>. Unlike an object URL there is nothing to
// release afterwards.
export function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ORPCError && error.code === 'UNAUTHORIZED'
}

// "in 5 months", "2 months ago", "today" - from a day (the job dates timeline, the Pay & career list). A calendar day
// (stored as midnight UTC) against today's date where the viewer is - not against the moment, which made today's date
// "1 day ago" in the evening (fixed 2026-11-21)
export function relativeDay(at: number, now: number) {
  const day = new Date(at)
  const today = new Date(now)
  const days = Math.round((Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000)
  if (days === 0) return 'today'
  const abs = Math.abs(days)
  const months = Math.round(abs / 30.44)
  const span =
    abs < 31
      ? `${abs} ${abs === 1 ? 'day' : 'days'}`
      : months < 12
        ? `${months} ${months === 1 ? 'month' : 'months'}`
        : `${Math.floor(months / 12)} yr${months % 12 ? ` ${months % 12} mo` : ''}`
  return days > 0 ? `in ${span}` : `${span} ago`
}

// ---- A new version on the server ------------------------------------------------------------------------------
// Each deploy replaces the app's files with newly named ones and removes the old. A tab opened before the deploy still
// asks for the old names when it opens a page it has not loaded yet, and the server no longer has them ("Failed to
// fetch dynamically imported module"). Loading the app again gets the new version. Once a minute at most: a second
// failure right after reloading is a real fault, shown instead of reloading forever.
const RELOADED_AT = 'hrms:reloaded-for-new-version'

export function isOldVersionError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  // Chrome / Edge, Safari, Firefox, and a stylesheet of the page
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(message)
}

// true when the page is being reloaded
export function reloadForNewVersion(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_AT) ?? 0) < 60_000) return false
    sessionStorage.setItem(RELOADED_AT, String(Date.now()))
  } catch {
    // storage blocked: reloading without the guard could loop - show the error instead
    return false
  }
  window.location.reload()
  return true
}
