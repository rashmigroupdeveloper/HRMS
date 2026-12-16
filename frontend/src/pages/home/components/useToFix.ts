import { useQuery } from '@tanstack/react-query'
import { useRegularizationWindows } from '@/hooks/useRegularizationWindows'
import { orpc } from '@/lib/orpc'
import type { MonthDay, Overview } from '@/pages/attendance/components/labels'
import { useMyDays } from './useMyDays'

// The days the employee still has to act on (2026-11-27): a working day of the last 30, in a month not locked yet, with
// a missed punch or an absence and no request for it - regularization, leave or on duty waiting or approved. Newest
// first. (The header's count and the "Needs your attention" card read the same queries.) A missed punch only while the
// day's regularization window is open (the user, 2026-12-11) - after it only HR corrects it; an absence also after it,
// as leave can still cover it (`open` false: leave only).
export const problemOf = (d: Pick<MonthDay, 'firstHalf' | 'secondHalf'>) =>
  [d.firstHalf, d.secondHalf].find((s) => s === 'MISSED_PUNCH') ?? [d.firstHalf, d.secondHalf].find((s) => s === 'ABSENT')

export function useToFix(overview: Overview | undefined) {
  const my = useMyDays(overview)
  const regularizations = useQuery({ ...orpc.attendance.regularizations.mine.queryOptions(), enabled: !!overview })
  const leave = useQuery({ ...orpc.leave.applications.mine.queryOptions(), enabled: !!overview })
  const windows = useRegularizationWindows(my.earliest, my.today, !!overview)
  const pending = my.pending || regularizations.isPending || leave.isPending || windows.pending
  const asked = (day: Date) =>
    // (a request by time - 2026-12-16 - approved is already in the day: one still absent or missing a punch after it can be
    // asked again, so only a waiting one hides the day; an approved request by halves covers its day)
    !!regularizations.data?.some((r) => (r.status === 'PENDING' || (r.status === 'APPROVED' && r.portion !== null)) && r.fromDate <= day && r.toDate >= day) ||
    !!leave.data?.some((l) => (l.status === 'PENDING' || l.status === 'APPROVED') && l.fromDate <= day && l.toDate >= day)
  const days = pending
    ? []
    : my.days
        .filter((d) => !d.locked && d.employed && d.planned === 'WORK' && d.date <= my.today! && d.date >= my.earliest! && problemOf(d) && !asked(d.date))
        .map((d) => ({ ...d, open: windows.isOpen(d.date) }))
        .filter((d) => d.open || (d.date < my.today! && problemOf(d) === 'ABSENT'))
        .reverse()
  return { pending, days, error: my.error ?? regularizations.error ?? leave.error ?? windows.error }
}
