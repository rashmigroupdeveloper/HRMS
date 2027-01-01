import { PostureProvider } from './Hinge'
import { loadSettings, saveSettings } from './PreferencesStore'
import { useEffect, useRef, useState, useCallback, type ReactNode } from 'react'
import { Image, Platform, Switch, Text, View } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { blank, todayOf, type Timer } from './GlanceData'
import { keepUpdated, stopUpdates } from './Background'
import type { LiveData } from './Live'
import { tints, type Tint } from './theme'
import { Tap } from './Motion'
import { ui } from './Workspace'

import { Context, defaults, buzz, usePersonal } from './Choices'
export { usePersonal }
const supported = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoWidgets')
const extension = supported ? (require('./Glance') as typeof import('./Glance')) : null
const reminder = 'rashmione-shift-end'
const landscapes: Record<Tint, number> = {
  Marigold: require('./widgets/marigold.webp'),
  Apricot: require('./widgets/apricot.webp'),
  Rose: require('./widgets/rose.webp'),
  Iris: require('./widgets/iris.webp'),
  Sky: require('./widgets/sky.webp'),
  Lagoon: require('./widgets/lagoon.webp'),
  Jade: require('./widgets/jade.webp'),
  Lime: require('./widgets/lime.webp'),
  Rashmi: require('./widgets/rashmi.webp'),
}
// An installed app keeps its pictures as named resources, which the home screen can open. A development server gives a web
// address, which it cannot, so the widget is then drawn on plain colour.
function landscape(tint: Tint) {
  const uri = Image.resolveAssetSource(landscapes[tint])?.uri ?? ''
  return uri.startsWith('http') ? '' : uri
}
// Asking for permission pauses the app, so only switching the reminder on asks; opening the app just looks.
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
  if (!(await n.getPermissionsAsync()).granted) throw Error(refused)
  await n.scheduleNotificationAsync({
    identifier: reminder,
    content: { title: 'RashmiOne', body: 'Your scheduled shift is ending. Check attendance.' },
    trigger: { type: n.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: 'shifts' },
  })
}
const refused = 'Allow notifications in device settings to receive reminders.'
export async function askToNotify() {
  const n = await import('expo-notifications')
  if ((await n.getPermissionsAsync()).granted) return true
  // Android 13 and later shows its question only once the app has a channel.
  if (Platform.OS === 'android')
    await n.setNotificationChannelAsync('shifts', { name: 'Shift reminders', importance: n.AndroidImportance.DEFAULT })
  return (await n.requestPermissionsAsync()).granted
}
let jobs = Promise.resolve()
function enqueue(task: () => Promise<void>, fail: (e: Error) => void) {
  jobs = jobs.then(task).catch(fail)
}
// Only on sign-out. Opening the app or losing the connection keeps the last update on the home screen.
export function clearDeviceUpdates(fail: () => void = () => {}) {
  if (!supported) return
  enqueue(async () => {
    await stopUpdates()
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
      <PostureProvider>{children}</PostureProvider>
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
  const info = { shift, holiday: holiday ? label(holiday.date) + ' · ' + holiday.holiday : '' }
  const { choices, tint } = usePersonal()
  const [error, warn] = useState('')
  const share = !!live && !live.me.isFormerEmployee && !choices.private && supported
  const [accent, sky, , , deep] = tints[tint]
  const cycle = live?.work?.cycle
  const missed =
    cycle && !cycle.locked
      ? cycle.days.filter((d) => d.date < date && [d.firstHalf, d.secondHalf, d.status].includes('MISSED_PUNCH')).length
      : 0
  const facts = {
    leave: leave == null ? '—' : String(leave),
    ...(requests
      ? { need: String(requests), needName: 'To review', needTo: 'inbox' }
      : missed
        ? { need: String(missed), needName: missed === 1 ? 'Missed punch' : 'Missed punches', needTo: 'fix' }
        : requests === undefined
          ? { need: '—', needName: 'To review', needTo: 'inbox' }
          : { need: 'All clear', needName: 'Nothing waiting', needTo: 'inbox' }),
    holiday: holiday ? label(holiday.date) : '—',
    holidayName: holiday?.holiday ?? 'Next holiday',
  }
  const key = JSON.stringify(facts)
  const running = !!day?.inAt && !day.outAt && !day.notTracked
  const work = live?.work
  const signedIn = !!live
  useEffect(() => {
    if (!supported || !signedIn) return
    const timer: Timer | undefined =
      share && choices.activity && running && start && end
        ? { start, end, until: 'Scheduled end · ' + day?.shiftHours?.end }
        : undefined
    enqueue(
      async () => {
        const look = { sky, accent, deep, art: landscape(tint) }
        if (share) {
          const shown = { ...JSON.parse(key), ...todayOf(day, date), ...look }
          extension?.publish(shown)
          await keepUpdated(live.me.employeeCode, shown)
        } else {
          await stopUpdates()
          extension?.publish({ ...blank, ...look, times: choices.private ? 'Personal summaries are hidden' : '' })
        }
        await extension?.track(timer)
      },
      () => warn('The home-screen widget could not be updated.'),
    )
  }, [share, key, work, tint, choices.private, choices.activity, start, end, running, signedIn])
  useEffect(() => {
    if (!supported || !signedIn) return
    enqueue(
      () => schedule(share && choices.reminder && running ? end : undefined),
      (e) => warn(e.message),
    )
  }, [share, choices.reminder, running, end, signedIn])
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
  const [denied, deny] = useState('')
  async function remind(on: boolean) {
    deny('')
    if (on && !(await askToNotify().catch(() => false))) return deny(refused)
    change('reminder', on)
  }
  const settings: [keyof typeof defaults, string][] = [
    ['brief', 'Show My Day before shortcuts'],
    ['quiet', 'Reduce motion'],
    ['haptics', 'Haptic feedback'],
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
              ? 'Personal summaries are hidden, on the widgets too.'
              : Platform.OS === 'android'
                ? 'Hold an empty spot on your home screen, open Widgets and choose RashmiOne. The widgets look for new punches about every 15 to 30 minutes, when the phone allows it. If they fall behind, set RashmiOne’s battery use to Unrestricted in the phone’s settings.'
                : 'Hold your home screen, tap Edit, then Add Widget and choose RashmiOne. The widget updates each time you open the app.'}
      </Text>
      {live &&
        supported &&
        !choices.private &&
        (['reminder', 'activity'] as const).map((key) =>
          key === 'activity' && Platform.OS !== 'ios' ? null : (
            <View key={key} style={[ui.row, { minHeight: 44 }]}>
              <Text style={ui.body}>
                {{ reminder: 'Shift-end reminder', activity: 'Shift Live Activity' }[key]}
              </Text>
              <Switch value={choices[key]} accessibilityLabel={key === 'reminder' ? 'Shift-end reminder' : 'Shift Live Activity'} onValueChange={(v) => (key === 'reminder' ? void remind(v) : change(key, v))} />
            </View>
          ),
        )}
      {!!(denied || error) && <Text style={ui.body}>{denied || error}</Text>}
    </View>
  )
}
