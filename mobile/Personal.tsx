import { loadSettings, saveSettings } from './PreferencesStore'
import { useEffect, useRef, useState, useCallback, type ReactNode } from 'react'
import { Platform, Switch, Text, View } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { blank, type Snapshot, type Timer } from './GlanceData'
import type { LiveData } from './Live'
import { tints, type Tint } from './theme'
import { Tap } from './Motion'
import { ui } from './Workspace'

import { Context, defaults, buzz, usePersonal } from './Choices'
export { usePersonal }
const supported = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoWidgets')
const extension = supported ? (require('./Glance') as typeof import('./Glance')) : null
const reminder = 'rashmione-shift-end'
async function schedule(at?: number) {
  if (Platform.OS === 'web') return
  const n = await import('expo-notifications')
  await n.cancelScheduledNotificationAsync(reminder)
  if (!at || at <= Date.now()) return
  if (Platform.OS === 'android')
    await n.setNotificationChannelAsync('shifts', {
      name: 'Shift reminders',
      importance: n.AndroidImportance.DEFAULT,
    })
  const permission = await n.requestPermissionsAsync()
  if (!permission.granted) throw Error('Allow notifications in device settings to receive reminders.')
  await n.scheduleNotificationAsync({
    identifier: reminder,
    content: { title: 'RashmiOne', body: 'Your scheduled shift is ending. Check attendance.' },
    trigger: { type: n.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: 'shifts' },
  })
}
let jobs = Promise.resolve()
function enqueue(task: () => Promise<void>, fail: (e: Error) => void) {
  jobs = jobs.then(task).catch(fail)
}
export function clearDeviceUpdates(fail: () => void = () => {}) {
  if (!supported) return
  enqueue(async () => {
    await Promise.all([schedule(), extension?.track(), Promise.resolve().then(() => extension?.publish(blank))])
  }, fail)
}
export function Preferences({ children, employee }: { children: ReactNode; employee?: string }) {
  const [loaded] = useState(() => loadSettings(employee))
  const [settings, set] = useState(loaded.settings)
  const { choices, tint, pins } = settings
  const [storageError, problem] = useState(loaded.error)
  const stored = useRef(loaded.settings)
  useEffect(() => {
    if (!employee || stored.current === settings) return
    try {
      saveSettings(employee, settings)
      stored.current = settings
      problem(false)
    } catch {
      problem(true)
    }
  }, [employee, settings])
  const setTint = useCallback(
    (action: Tint | ((old: Tint) => Tint)) =>
      set((old) => ({ ...old, tint: typeof action === 'function' ? action(old.tint) : action })),
    [],
  )
  useEffect(() => {
    buzz(choices.haptics)
    return () => {
      buzz(true)
    }
  }, [choices.haptics])
  useEffect(() => {
    return () => clearDeviceUpdates()
  }, [])
  return (
    <Context.Provider
      value={{
        choices,
        tint,
        pins,
        setTint,
        storageError,
        savePins: (pins) => set((old) => ({ ...old, pins })),
        change: (key, on) => {
          set((old) => ({ ...old, choices: { ...old.choices, [key]: on } }))
        },
      }}
    >
      {children}
    </Context.Provider>
  )
}
export function useDay(live?: LiveData) {
  const day = live?.work?.overview.today
  const date = day?.date ?? (live ? new Date() : new Date('2026-12-15'))
  const holiday = live
    ? live.work?.cycle.days.find((d) => d.employed && d.date >= date && d.planned === 'HOLIDAY' && d.holiday)
    : { date: new Date('2026-12-25'), holiday: 'Christmas' }
  const start = day?.shiftHours?.startsAt.getTime(),
    end = day?.shiftHours?.endsAt.getTime()
  const label = (d: Date) => d.toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
  const shift = live
    ? day?.shiftHours
      ? day.shiftHours.start + ' – ' + day.shiftHours.end
      : day?.planned === 'WEEKLY_OFF'
        ? 'Weekly off'
        : (day?.holiday ?? 'No shift hours available')
    : '09:00 – 18:00'
  const status = !live
    ? 'On shift'
    : !day
      ? 'Attendance unavailable'
      : day.notTracked
        ? 'Not tracked'
        : day.outAt
          ? 'Punched out'
          : day.inAt
            ? 'Punched in'
            : 'No punch recorded'
  const requests = live ? live.waiting?.length : 2
  const leave = live ? live.leave : 15
  const info: Snapshot = {
    day: label(date),
    shift,
    status,
    attendance: live ? [day?.inAt, day?.outAt].filter(Boolean).join(' – ') : '09:08',
    holiday: holiday ? label(holiday.date) + ' · ' + holiday.holiday : '',
    leave: leave == null ? '' : leave + ' leave days',
    requests: requests === undefined ? '' : requests + ' to review',
  }
  const { choices } = usePersonal()
  const [error, warn] = useState('')
  const share = !!live && !live.me.isFormerEmployee && !choices.private && supported
  const key = JSON.stringify(info)
  const running = !!day?.inAt && !day.outAt && !day.notTracked
  useEffect(() => {
    if (!share && !supported) return
    const timer: Timer | undefined =
      share && choices.activity && running && start && end
        ? { start, end, until: 'Scheduled end · ' + day?.shiftHours?.end }
        : undefined
    enqueue(
      async () => {
        extension?.publish(share && choices.widget ? JSON.parse(key) : blank)
        await extension?.track(timer)
      },
      () => warn('Device update unavailable. Check widget and Live Activity settings.'),
    )
  }, [share, key, choices.widget, choices.activity, start, end, running])
  useEffect(() => {
    if (!supported) return
    enqueue(
      () => schedule(share && choices.reminder && running ? end : undefined),
      (e) => warn(e.message),
    )
  }, [share, choices.reminder, running, end])
  return { info, requests, date, error, holiday }
}
export function Controls({
  live,
  tint,
  error,
  appearance,
  edit,
}: {
  live?: LiveData
  tint: Tint
  error: string
  appearance: () => void
  edit: () => void
}) {
  const { choices, change, storageError } = usePersonal()
  const settings: [keyof typeof defaults, string][] = [
    ['brief', 'Show My Day before shortcuts'],
    ['quiet', 'Reduce motion'],
    ['haptics', 'Haptic feedback'],
    ['sound', 'Wallet sound'],
    ['hindi', 'My Day in Hindi'],
    ['private', 'Hide personal summaries'],
  ]
  return (
    <View style={{ gap: 10 }}>
      <Text style={ui.label}>
        {storageError
          ? 'Device storage unavailable. Changes may not persist.'
          : live
            ? 'Saved for you on this device.'
            : 'Sample preferences last for this session.'}{' '}
        System Reduce Motion takes priority.
      </Text>
      <View style={ui.row}>
        {[
          ['Appearance', appearance],
          ['Edit Home', edit],
        ].map(([label, run]) => (
          <Tap key={String(label)} label={String(label)} style={{ flex: 1 }} onPress={run as () => void}>
            <View style={[ui.button, { backgroundColor: tints[tint][0] }]}>
              <Text style={ui.body}>{String(label)}</Text>
            </View>
          </Tap>
        ))}
      </View>
      {settings.map(([key, title]) => (
        <View key={key} style={[ui.row, { minHeight: 44 }]}>
          <Text style={[ui.body, { flex: 1 }]}>{title}</Text>
          <Switch accessibilityLabel={title} value={choices[key]} onValueChange={(v) => change(key, v)} />
        </View>
      ))}
      <Text style={ui.title}>On your device</Text>
      <Text style={ui.label}>
        {!live
          ? 'Sign in to enable real device updates.'
          : !supported
            ? 'Requires the native app with widgets.'
            : choices.private
              ? 'Personal summaries are hidden.'
              : 'Anyone who can see the widget can read the schedule, punches, balances and counts. Snapshots refresh when the app loads records. Reminders and the iOS timer use scheduled times, not paid hours.'}
      </Text>
      {live &&
        supported &&
        !choices.private &&
        (['widget', 'reminder', 'activity'] as const).map((key) =>
          key === 'activity' && Platform.OS !== 'ios' ? null : (
            <View key={key} style={[ui.row, { minHeight: 44 }]}>
              <Text style={ui.body}>
                {{ widget: 'My Day widget', reminder: 'Shift-end reminder', activity: 'Shift Live Activity' }[key]}
              </Text>
              <Switch value={choices[key]} accessibilityLabel={key} onValueChange={(v) => change(key, v)} />
            </View>
          ),
        )}
      {!!error && <Text style={ui.body}>{error}</Text>}
    </View>
  )
}
