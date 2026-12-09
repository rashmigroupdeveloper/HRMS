// The pretend date in the browser - DEVELOPMENT ONLY (the user, 2026-12-09: simulate an employee day by day). Imported
// first in main.tsx, so every `new Date()` / `Date.now()` of the app (todayDay(), date pickers, the Today card) reads
// the same pretend clock as the API. The two values come from frontend/.env.local, written together with backend/.env by
// `npm run pretend:date -w backend`; the shifting is the same as the backend's core/clock/pretend-clock.ts - change both
// together. A production build never does any of this.

const nowText: string = import.meta.env.DEV ? String(import.meta.env.VITE_PRETEND_NOW ?? '').trim() : ''
const setAtText: string = import.meta.env.DEV ? String(import.meta.env.VITE_PRETEND_SET_AT ?? '').trim() : ''

function shiftClock(offsetMs: number) {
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

// A small badge in the corner, so nobody forgets the clock is not the real one
function showBadge() {
  const badge = document.createElement('div')
  badge.setAttribute('role', 'status')
  badge.style.cssText =
    'position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom, 0px));z-index:2147483647;padding:4px 10px;border-radius:9999px;' +
    'background:#b45309;color:#fff;font:500 12px/1.5 Inter,system-ui,sans-serif;box-shadow:0 2px 8px rgb(0 0 0 / 0.25);pointer-events:none'
  const paint = () => {
    badge.textContent = `Pretend date (dev): ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}`
  }
  paint()
  setInterval(paint, 30_000)
  document.body.appendChild(badge)
}

if (nowText) {
  const offset = Date.parse(nowText) - Date.parse(setAtText)
  if (Number.isNaN(offset)) {
    console.error('[pretend-clock] VITE_PRETEND_NOW / VITE_PRETEND_SET_AT are not moments - the real clock is used')
  } else {
    shiftClock(offset)
    showBadge()
  }
}

export {}
