import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { orpc } from '@/lib/orpc'

// One's own regularization windows (the user, 2026-12-11 - replaces "30 days back"): when each day from..to (`working`:
// a working day - a weekly off or holiday can be asked too since 2026-12-16) may
// be regularized or asked on duty - from some time after its shift ends until the policy of its shift closes it. The
// server checks the same on every request; the screens only offer what is open. At most 62 days at a time.
export function useRegularizationWindows(from: Date | undefined, to: Date | undefined, enabled = true) {
  const windows = useQuery({ ...orpc.attendance.regularizations.windows.queryOptions({ input: { from: from!, to: to! } }), enabled: enabled && !!from && !!to })
  const byDay = new Map((windows.data ?? []).map((w) => [w.date.getTime(), w]))
  // the clock, moved on every minute: a window opens and closes while the page stays open
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const windowOf = (day: Date) => byDay.get(day.getTime())
  const stateOf = (day: Date): 'OPEN' | 'NOT_YET' | 'CLOSED' | null => {
    const w = windowOf(day)
    if (!w) return null
    return now < w.opensAt.getTime() ? 'NOT_YET' : now < w.closesAt.getTime() ? 'OPEN' : 'CLOSED'
  }
  return {
    pending: windows.isPending && !!from && !!to,
    error: windows.error,
    windowOf,
    stateOf,
    isOpen: (day: Date) => stateOf(day) === 'OPEN',
    // the days open now, the latest first
    openDays: (windows.data ?? []).filter((w) => now >= w.opensAt.getTime() && now < w.closesAt.getTime()).map((w) => w.date).reverse(),
  }
}
