import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import type { LocationObject } from 'expo-location'
import { rpc } from './hrms'

// Tracked duty: from the punch in to the punch out the phone records the route, also while the app is closed, with a
// notification (Android) or the location sign (iPhone) showing. "While using the app" is permission enough for that,
// because the employee starts it. Points are kept in a file until the server has them, so no connection loses nothing.
const supported = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoTaskManager')
const task = 'rashmione-route'
const EVERY = 15_000
const MOVED = 50
const STILL = 5 * 60_000
const ROUGH = 100
const SEND = 60_000
const BATCH = 200

type Point = { capturedAt: number; latitude: number; longitude: number; accuracyMeters: number }
// `session` null: the punch in is still being sent. `on` false: ended, with points left to send.
type Kept = { employee: string; session: number | null; stopsAt: number; on: boolean; last?: Point; tried: number; points: Point[] }

const location = () => require('expo-location') as typeof import('expo-location')
function file() {
  const { File, Paths } = require('expo-file-system') as typeof import('expo-file-system')
  return new File(Paths.document, 'rashmione-route.json')
}
function read(): Kept | null {
  try {
    const kept = file()
    return kept.exists ? (JSON.parse(kept.textSync()) as Kept) : null
  } catch {
    return null
  }
}
function write(kept: Kept | null) {
  const stored = file()
  if (!kept) {
    if (stored.exists) stored.delete()
    return
  }
  if (!stored.exists) stored.create()
  stored.write(JSON.stringify(kept))
}

function metres(a: Point, b: Point) {
  const rad = Math.PI / 180
  const x = (b.longitude - a.longitude) * rad * Math.cos(((a.latitude + b.latitude) / 2) * rad)
  return 6_371_000 * Math.hypot(x, (b.latitude - a.latitude) * rad)
}

const running = () => location().hasStartedLocationUpdatesAsync(task)
async function halt() {
  if (await running()) await location().stopLocationUpdatesAsync(task)
}
async function start() {
  const { Accuracy, startLocationUpdatesAsync } = location()
  await startLocationUpdatesAsync(task, {
    accuracy: Accuracy.High,
    timeInterval: EVERY,
    distanceInterval: 0,
    deferredUpdatesInterval: EVERY,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'On tracked duty',
      notificationBody: 'Your route is being recorded until you punch out.',
      notificationColor: '#211E1A',
    },
  })
}

// Stops recording. What the server does not have yet stays in the file and is sent the next time the app is open.
async function stop() {
  const kept = read()
  if (kept) write(kept.points.length && kept.session ? { ...kept, on: false } : null)
  await halt()
}

let sending: Promise<void> | null = null
function send() {
  return (sending ??= deliver().finally(() => (sending = null)))
}
async function deliver() {
  for (;;) {
    const kept = read()
    if (!kept?.session || !kept.points.length) return
    const { session } = kept
    const batch = kept.points.slice(0, BATCH)
    write({ ...kept, tried: Date.now() })
    let open: boolean
    try {
      open = (await rpc.attendance.tracking.addPoints({
        sessionId: session,
        points: batch.map((p) => ({ ...p, capturedAt: new Date(p.capturedAt) })),
      })).open
    } catch (e) {
      // Not this employee's duty (someone else signed in): nothing of it may stay. Anything else is tried again later.
      if (e && typeof e === 'object' && 'code' in e && e.code === 'NOT_FOUND') {
        write(null)
        await halt()
      }
      return
    }
    // New points may have been added while this was being sent.
    const now = read()
    if (now?.session !== session) return
    const until = batch[batch.length - 1]!.capturedAt
    const points = now.points.filter((p) => p.capturedAt > until)
    write(points.length || (open && now.on) ? { ...now, points } : null)
    if (!open) await halt()
  }
}

async function record(found: LocationObject[]) {
  const kept = read()
  if (!kept?.on) return halt()
  let last = kept.last
  const points = [...kept.points]
  for (const { coords, timestamp, mocked } of found) {
    const accuracyMeters = coords.accuracy
    if (mocked || !accuracyMeters || accuracyMeters > ROUGH || timestamp > kept.stopsAt) continue
    const point = { capturedAt: Math.round(timestamp), latitude: coords.latitude, longitude: coords.longitude, accuracyMeters }
    if (last) {
      const waited = point.capturedAt - last.capturedAt
      // Standing still, a reading wanders inside its own accuracy: that is not a movement.
      if (waited <= 0 || (waited < STILL && metres(last, point) < Math.max(MOVED, accuracyMeters))) continue
    }
    points.push(point)
    last = point
  }
  write({ ...kept, last, points })
  const over = Date.now() >= kept.stopsAt
  if (over) await stop()
  if (over || Date.now() - kept.tried >= SEND) await send()
}

// The phone can start the app without a screen to run this, so it is defined when the app's code loads (index.ts).
if (supported) {
  const { defineTask } = require('expo-task-manager') as typeof import('expo-task-manager')
  defineTask<{ locations: LocationObject[] }>(task, async ({ data, error }) => {
    if (error || !data?.locations.length) return
    await record(data.locations).catch((e) => console.warn('Route point not kept', e))
  })
}

// Recording starts before the punch in is sent, so nobody is punched in without it; `cancel` when the punch is refused.
export async function begin(employee: string) {
  const left = read()
  if (left?.points.length) await send()
  if (!supported) throw Error('Tracked duty works only in the installed RashmiOne app.')
  write({ employee, session: null, stopsAt: Date.now() + 16 * 60 * 60_000, on: true, tried: 0, points: [] })
  try {
    await start()
  } catch (e) {
    console.warn('Tracking not started', e)
    await cancel()
    throw Error('Tracking could not start. Update the RashmiOne app, turn on location and try again.')
  }
}
export function started(session: { id: number; stopsAt: Date }) {
  const kept = read()
  if (kept) write({ ...kept, session: session.id, stopsAt: session.stopsAt.getTime() })
}
export async function cancel() {
  write(null)
  await halt().catch(() => {})
}
export async function finish() {
  if (!supported) return
  await stop()
  await send()
}

// Each time the records are read: the phone follows what the server says is running. True: it should record and does not
// (the phone restarted, location was turned off, or the punch in was made on another phone).
export async function follow(employee: string, session: { id: number; stopsAt: Date } | null | undefined): Promise<boolean> {
  if (!supported) return !!session
  const kept = read()
  if (kept && kept.employee !== employee) await cancel()
  else if (kept?.on && kept.session !== session?.id) await stop()
  void send()
  if (!session) return false
  return !(read()?.on && (await running()) && (await location().getForegroundPermissionsAsync()).granted)
}
export async function resume(employee: string, session: { id: number; stopsAt: Date }) {
  if (!supported) throw Error('Tracked duty works only in the installed RashmiOne app.')
  if (!(await location().requestForegroundPermissionsAsync()).granted) throw Error('Location permission is required for tracked duty.')
  const kept = read()
  const same = kept?.session === session.id ? kept : null
  write({ employee, session: session.id, stopsAt: session.stopsAt.getTime(), on: true, last: same?.last, tried: 0, points: same?.points ?? [] })
  await start()
}
