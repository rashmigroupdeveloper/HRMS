// Preview only. The server owns authorisation, timestamps, attendance status and payroll.
export const scheduledStart = 9 * 3600
export const scheduledEnd = 18 * 3600
export const sampleNow = scheduledStart + 2 * 3600 + 32 * 60 + 8
const site = { name: 'Kolkata office', radiusMeters: 150, timezone: 'Asia/Kolkata' }

export type Punch = { at: number; source: 'Biometric' | 'Mobile' }
export type Day = {
  mobileSite: typeof site | null
  locked: boolean
  first: Punch | null
  last: Punch | null
  distance: number
  accuracy: number
}

export const scenarios = ['In progress','Before work','Biometric only','Outside site','Locked day'] as const
export function sampleDay(mode: typeof scenarios[number]): Day {
  return {
    mobileSite: mode==='Biometric only' ? null : site,
    locked: mode==='Locked day',
    first: mode==='Before work' ? null : { at:scheduledStart+8*60, source:'Biometric' },
    last:null,
    distance:mode==='Outside site' ? 185 : 32,
    accuracy:12,
  }
}
export const pad=(v:number)=>String(v).padStart(2,'0')
export const time=(v:number)=>pad(Math.floor(v/3600)%24)+':'+pad(Math.floor(v/60)%60)
export function span(v:number) {
  const mins=Math.ceil(Math.max(0,v)/60)
  return Math.floor(mins/60)+'h '+pad(mins%60)+'m'
}
export function action(day:Day) {
  if (!day.mobileSite || day.locked || day.last) return null
  return day.first ? 'Punch Out' : 'Punch In'
}
export function blocked(day:Day) {
  if (!action(day) || !day.mobileSite) return 'Mobile punching unavailable.'
  if (day.distance > day.mobileSite.radiusMeters) return 'Outside your assigned site. Move inside or contact HR.'
  if (day.distance + day.accuracy > day.mobileSite.radiusMeters) return 'Location is too uncertain. Move closer to the site centre.'
  return null
}
export function record(day:Day, expected:ReturnType<typeof action>, at:number): Day {
  if (!expected || expected!==action(day) || blocked(day) || (day.first && day.first.at>=at)) return day
  const punch:Punch={ at,source:'Mobile' }
  return day.first ? {...day,last:punch} : {...day,first:punch}
}
export function punchSummary(day:Day){
  if(!day.first)return 'No punch yet'
  return time(day.first.at)+(day.last?' – '+time(day.last.at):' · In progress')
}
