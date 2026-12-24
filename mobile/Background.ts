import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { todayOf, type Snapshot } from './GlanceData'
import { rpc } from './hrms'

// Looks for new punches while the app is closed, so the home-screen widgets show them by themselves. It reads today's
// attendance only, with the session of the last sign-in; leave, requests and the holiday stay as the app last showed them.
const supported = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoWidgets')
const task = 'rashmione-today'
// Minutes; the shortest Android allows. The phone decides the real time.
const every = 15

// What the widgets show and whose it is. No file = nothing to keep up to date (signed out, or summaries hidden).
function kept() {
  const { File, Paths } = require('expo-file-system') as typeof import('expo-file-system')
  return new File(Paths.document, 'rashmione-widget.json')
}
function read() {
  const file = kept()
  return file.exists ? file.textSync() : ''
}
function write(employee: string, shown: Snapshot) {
  const file = kept()
  if (!file.exists) file.create()
  file.write(JSON.stringify({ employee, shown }))
}
function forget() {
  const file = kept()
  if (file.exists) file.delete()
}

export async function refreshToday() {
  const before = read()
  if (!before) return
  const { employee, shown } = JSON.parse(before) as { employee: string; shown: Snapshot }
  const { publish } = require('./Glance') as typeof import('./Glance')
  const me = await rpc.accounts.me().catch((e) => {
    // The session has ended. Any other failure is no connection, and leaves the widgets as they are.
    if (e && typeof e === 'object' && 'code' in e && e.code === 'UNAUTHORIZED') return undefined
    throw e
  })
  const today = me?.employeeCode === employee && !me.isFormerEmployee ? (await rpc.attendance.overview()).today : undefined
  // The app was opened, or signed out, while this was being read: what it wrote is newer.
  if (read() !== before) return
  if (!today) {
    forget()
    publish({ ...shown, status: 'Sign in to update', times: '', shift: '', until: 0 })
    return
  }
  const next = { ...shown, ...todayOf(today, today.date) }
  write(employee, next)
  publish(next)
}

// Android starts the app without a screen to run this, so it is defined when the app's code loads (index.ts).
if (supported) {
  const { defineTask } = require('expo-task-manager') as typeof import('expo-task-manager')
  const { BackgroundTaskResult } = require('expo-background-task') as typeof import('expo-background-task')
  defineTask(task, async () => {
    try {
      await refreshToday()
      return BackgroundTaskResult.Success
    } catch {
      // No connection: the widgets keep what they show, with its time, until the next run.
      return BackgroundTaskResult.Failed
    }
  })
}

export async function keepUpdated(employee: string, shown: Snapshot) {
  if (!supported) return
  write(employee, shown)
  const { registerTaskAsync } = require('expo-background-task') as typeof import('expo-background-task')
  // The widgets still update when the app is open if the phone refuses this.
  await registerTaskAsync(task, { minimumInterval: every }).catch((e) => console.warn('Background update not started', e))
}
export async function stopUpdates() {
  if (!supported) return
  forget()
  const { unregisterTaskAsync } = require('expo-background-task') as typeof import('expo-background-task')
  await unregisterTaskAsync(task)
}
