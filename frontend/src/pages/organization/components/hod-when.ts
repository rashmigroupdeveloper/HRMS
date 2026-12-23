// When an HOD change takes effect - kept apart from HodDialogs.tsx so that file exports only components (fast refresh)

// now; a day (+ a time if needed), India time; for an end, "no end" (takes back a planned end)
export type When = { mode: 'now' | 'day' | 'none'; day: string; time: string }

// A start at this moment in India time: its day, and the time unless it is midnight - e.g. the successor
// of an HOD who stops then (the gap list's "Appoint next")
export function whenAt(at: Date): When {
  const timeZone = 'Asia/Kolkata'
  const time = at.toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return { mode: 'day', day: at.toLocaleDateString('en-CA', { timeZone }), time: time === '00:00' ? '' : time }
}
