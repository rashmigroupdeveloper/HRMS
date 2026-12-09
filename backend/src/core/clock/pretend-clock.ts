// The pretend date - DEVELOPMENT ONLY (the user, 2026-12-09: "simulate an employee day by day - when I say today is
// 26 Nov, whatever I do in dev happens on 26 Nov"). Loaded before the app by the `dev` and `worker` scripts
// (`--import ./src/core/clock/pretend-clock.ts`), never by `start` / `start:worker` or the tests.
//
// backend/.env holds two moments, both written by `npm run pretend:date -w backend` (scripts/set-pretend-date.ts):
//   PRETEND_NOW     the moment the app pretends it was when the date was set, e.g. 2026-11-26T22:00:00+05:30
//   PRETEND_SET_AT  the real moment it was set
// Every `new Date()` / `Date.now()` in the process then reads the real clock moved by (PRETEND_NOW - PRETEND_SET_AT):
// the pretend clock keeps running, and a restart (a code change, a .env change) does not move it back. Dates built from
// a value (`new Date('2026-11-26')`) are untouched, and the objects are real Dates (instanceof Date, Prisma, zod).
// Timers and performance.now() keep real time. Prisma fills createdAt / updatedAt from this clock too (checked
// 2026-12-09); only a now() written in SQL would read the database's real clock.
// The browser follows the same two values (frontend/src/lib/pretend-clock.ts - change both together).

export function pretendOffsetMs(nowText: string | undefined, setAtText: string | undefined): number {
  if (!nowText) return 0
  const target = Date.parse(nowText)
  const setAt = Date.parse(setAtText ?? '')
  if (Number.isNaN(target) || Number.isNaN(setAt)) throw new Error('PRETEND_NOW and PRETEND_SET_AT must both be moments (npm run pretend:date -w backend)')
  return target - setAt
}

// Replaces the global Date with one whose "now" is moved by offsetMs
export function shiftClock(offsetMs: number) {
  const RealDate = Date
  const now = () => RealDate.now() + offsetMs
  function PretendDate(this: unknown, ...args: unknown[]) {
    // Date() called without `new` gives the time as text
    if (!new.target) return new RealDate(now()).toString()
    return Reflect.construct(RealDate, args.length ? args : [now()], new.target) as Date
  }
  PretendDate.prototype = RealDate.prototype
  PretendDate.now = now
  PretendDate.parse = RealDate.parse
  PretendDate.UTC = RealDate.UTC
  globalThis.Date = PretendDate as unknown as DateConstructor
}

const offset = pretendOffsetMs(process.env.PRETEND_NOW, process.env.PRETEND_SET_AT)
if (offset) {
  if (process.env.NODE_ENV === 'production') throw new Error('PRETEND_NOW is for development only - remove it from the environment')
  shiftClock(offset)
  console.log(`[pretend-clock] the app's clock reads ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST (real time moved by ${(offset / 86_400_000).toFixed(2)} days)`)
}
