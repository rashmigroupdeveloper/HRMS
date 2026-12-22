// A notice period (the user, 2026-12-22): written and stored as a count and its unit - "1M" one month, "30D" 30 days.
// A bare number is months ("1" = 1M): the default, and how every notice saved before reads (the columns held months).
// Pure helpers - the offer, the employee record, the exit case and the letters all read a notice through these.

export type NoticeUnit = 'M' | 'D'
export type Notice = { count: number; unit: NoticeUnit }

// the longest notice that may be written: two years either way
export const NOTICE_MAX: Record<NoticeUnit, number> = { M: 24, D: 730 }
export const NOTICE_HELP = 'Write the notice as months or days, e.g. 1M or 30D (a number alone is months) - up to 24M or 730D'

// "1M", "30d", " 2 m ", "1" or 1 -> { count, unit }; null when it is not a notice or is longer than NOTICE_MAX
export function parseNotice(value: string | number | null | undefined): Notice | null {
  if (value === null || value === undefined) return null
  const match = /^(\d{1,3})\s*([MD])?$/.exec(String(value).trim().toUpperCase())
  if (!match) return null
  const count = Number(match[1]), unit = (match[2] ?? 'M') as NoticeUnit
  return count <= NOTICE_MAX[unit] ? { count, unit } : null
}

// The stored form: "1M" / "30D"; null when it is not a notice
export function normalizeNotice(value: string | number): string | null {
  const notice = parseNotice(value)
  return notice ? `${notice.count}${notice.unit}` : null
}

// For screens and Excel: "1 month", "2 months", "30 days", "1 day"
export function noticeText(value: string | number | null | undefined): string | undefined {
  const notice = parseNotice(value)
  if (!notice) return undefined
  const word = notice.unit === 'M' ? 'month' : 'day'
  return `${notice.count} ${word}${notice.count === 1 ? '' : 's'}`
}

// The day the notice given on `from` ends: calendar months land on the same date, clamped to the month's last day
// (31 Jan + one month = 28/29 Feb); days are counted on (filed 1 Mar + 30D = 31 Mar)
export function noticeEnd(from: Date, value: string | number): Date {
  const notice = parseNotice(value)
  if (!notice) throw new Error(`Not a notice period: ${value}`)
  if (notice.unit === 'D') return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + notice.count))
  const end = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + notice.count + 1, 0))
  return new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), Math.min(from.getUTCDate(), end.getUTCDate())))
}
