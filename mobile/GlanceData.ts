import type { Overview } from './hrms'
// What the home-screen widgets show. Never pay, identity numbers or names.
export type Snapshot = {
  day: string
  status: string
  times: string
  shift: string
  leave: string
  // What needs this person: requests to review, else missed punches, else nothing.
  need: string
  needName: string
  needTo: string
  holiday: string
  holidayName: string
  sky: string
  accent: string
  deep: string
  art: string
  // The shift, and when this stops being today's news (milliseconds, 0 = none).
  start: number
  end: number
  until: number
}
export type Timer = { start: number; end: number; until: string }
export const blank: Snapshot = {
  day: 'RashmiOne',
  status: 'My Day',
  times: 'Sign in to see your day',
  shift: '',
  leave: '',
  need: '',
  needName: '',
  needTo: 'inbox',
  holiday: '',
  holidayName: '',
  sky: '#FFF1CE',
  accent: '#FFCF49',
  deep: '#81401E',
  art: '',
  start: 0,
  end: 0,
  until: 0,
}

// Today's part of the widgets, the same whether the app is open or reads it in the background.
export function todayOf(day: Overview['today'] | undefined, date: Date) {
  const start = day?.shiftHours?.startsAt.getTime() ?? 0
  const end = day?.shiftHours?.endsAt.getTime() ?? 0
  const weekday = date.toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
  // The home screen says when this was true.
  const at = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return {
    day: weekday + ' · at ' + at,
    status: !day
      ? 'Attendance unavailable'
      : day.notTracked
        ? 'Not tracked'
        : day.outAt
          ? 'Punched out'
          : day.inAt
            ? 'Punched in'
            : day.planned === 'WEEKLY_OFF'
              ? 'Weekly off'
              : (day.holiday ?? 'No punch yet'),
    times: day?.inAt ? (day.outAt ? day.inAt + ' – ' + day.outAt : 'In ' + day.inAt) : '',
    shift: day?.shiftHours ? day.shiftHours.start + ' – ' + day.shiftHours.end : '',
    start,
    end,
    // Midnight in India, or the end of a night shift.
    until: Math.max((Math.floor(date.getTime() / 86400000) + 1) * 86400000 - 330 * 60000, end),
  }
}
