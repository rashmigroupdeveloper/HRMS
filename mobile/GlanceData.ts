export type Snapshot = {
  day: string
  status: string
  shift: string
  leave: string
  holiday: string
  requests: string
  attendance: string
}
export type Timer = { start: number; end: number; until: string }
export const blank: Snapshot = {
  day: 'RashmiOne',
  status: 'Open the app',
  shift: 'Enable My Day in preferences',
  leave: '',
  holiday: '',
  requests: '',
  attendance: '',
}
