// Sets the pretend date of DEVELOPMENT (core/clock/pretend-clock.ts; the user, 2026-12-09: simulate an employee day by
// day - "today is 26 Nov, 10 pm").
//
//   npm run pretend:date -w backend -- 2026-11-26 22:00   the app's clock reads 26 Nov 2026, 22:00 India time, and runs on
//   npm run pretend:date -w backend -- 2026-11-27         27 Nov at the time of day the app's clock reads now
//   npm run pretend:date -w backend -- off                back to the real clock
//   npm run pretend:date -w backend                       shows what is set
//
// Writes PRETEND_NOW / PRETEND_SET_AT in backend/.env (the API and the worker restart by themselves - `npm run dev`
// watches it) and VITE_PRETEND_NOW / VITE_PRETEND_SET_AT in frontend/.env.local (Vite restarts; reload the page).
// Both files are git-ignored. Every other line of them is left as it is.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { IST_OFFSET_MS } from '#shared/utils/dates'

const BACKEND_ENV = fileURLToPath(new URL('../.env', import.meta.url))
const FRONTEND_ENV = fileURLToPath(new URL('../../frontend/.env.local', import.meta.url))

function readEnv(file: string): string[] {
  return existsSync(file) ? readFileSync(file, 'utf8').split(/\r?\n/) : []
}

function valueOf(lines: string[], key: string): string | undefined {
  const line = lines.find((l) => l.startsWith(`${key}=`))
  return line?.slice(key.length + 1).trim() || undefined
}

// Puts the keys' values in place (or adds them at the end); undefined removes the line
function writeEnv(file: string, values: Record<string, string | undefined>) {
  // nothing to remove from a file that is not there
  if (!existsSync(file) && Object.values(values).every((v) => v === undefined)) return
  // keeps the file's own line endings
  const eol = existsSync(file) && readFileSync(file, 'utf8').includes('\r\n') ? '\r\n' : '\n'
  let lines = readEnv(file)
  for (const [key, value] of Object.entries(values)) {
    const at = lines.findIndex((l) => l.startsWith(`${key}=`))
    if (value === undefined) {
      if (at >= 0) lines.splice(at, 1)
    } else if (at >= 0) {
      lines[at] = `${key}=${value}`
    } else {
      while (lines.length && lines[lines.length - 1] === '') lines.pop()
      lines.push(`${key}=${value}`, '')
    }
  }
  if (!lines.length || lines[lines.length - 1] !== '') lines = [...lines, '']
  writeFileSync(file, lines.join(eol))
}

// "2026-11-26T22:00:00+05:30" - a moment written in India time
function indiaText(moment: number): string {
  return `${new Date(moment + IST_OFFSET_MS).toISOString().slice(0, 19)}+05:30`
}

function show(label: string, moment: number) {
  console.log(`${label}: ${new Date(moment).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'full', timeStyle: 'short' })} (India)`)
}

const backendLines = readEnv(BACKEND_ENV)
if (!backendLines.length) throw new Error('backend/.env not found')
const realNow = Date.now()
const oldNow = valueOf(backendLines, 'PRETEND_NOW')
const oldSetAt = valueOf(backendLines, 'PRETEND_SET_AT')
const oldOffset = oldNow && oldSetAt ? Date.parse(oldNow) - Date.parse(oldSetAt) : 0
const appNow = realNow + (Number.isNaN(oldOffset) ? 0 : oldOffset)

const [dateArg, timeArg] = process.argv.slice(2)
if (!dateArg) {
  show(oldOffset ? 'Pretend clock' : 'Real clock (no pretend date set)', appNow)
  process.exit(0)
}

if (dateArg === 'off') {
  writeEnv(BACKEND_ENV, { PRETEND_NOW: undefined, PRETEND_SET_AT: undefined })
  writeEnv(FRONTEND_ENV, { VITE_PRETEND_NOW: undefined, VITE_PRETEND_SET_AT: undefined })
  show('Pretend date removed - real clock', realNow)
  process.exit(0)
}

if (!/^\d{4}-\d{2}-\d{2}$/.test(dateArg)) throw new Error('Give the date as 2026-11-26 (and optionally a time: 22:00)')
// no time given: keep the time of day the app's clock reads now
const time = timeArg ?? new Date(appNow + IST_OFFSET_MS).toISOString().slice(11, 16)
if (!/^\d{2}:\d{2}$/.test(time)) throw new Error('Give the time as 24-hour hh:mm, e.g. 22:00')
const target = Date.parse(`${dateArg}T${time}:00+05:30`)
if (Number.isNaN(target)) throw new Error(`Not a real date and time: ${dateArg} ${time}`)

const values = { now: indiaText(target), setAt: new Date(realNow).toISOString() }
writeEnv(BACKEND_ENV, { PRETEND_NOW: values.now, PRETEND_SET_AT: values.setAt })
writeEnv(FRONTEND_ENV, { VITE_PRETEND_NOW: values.now, VITE_PRETEND_SET_AT: values.setAt })
show('Pretend clock set', target)
console.log('The API and the worker restart by themselves; reload the page in the browser.')
