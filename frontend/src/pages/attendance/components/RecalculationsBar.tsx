import { useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, LoaderCircle, RefreshCw } from 'lucide-react'
import { InfoTip } from '@/components/InfoTip'
import { Button } from '@/components/ui/button'
import { orpc } from '@/lib/orpc'
import { formatDateTime } from '@/lib/utils'

const number = (n: number) => n.toLocaleString('en-IN')

// Days being worked out again in the background (2026-12-15 - saving a pattern for the whole group ran past the server's
// wait and showed "Bad Gateway"): at the top of Attendance setup, each waiting / running run with its progress, and each
// failed one in red with why and a Retry - it stays until it is retried and done, so a failure is never silent. Asked
// again every few seconds while something runs; when a run ends, the attendance on screen is read again.
export function RecalculationsBar() {
  const queryClient = useQueryClient()
  const list = useQuery({
    ...orpc.attendance.recalculations.list.queryOptions(),
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === 'WAITING' || r.status === 'RUNNING') ? 5000 : false),
  })
  const retry = useMutation(orpc.attendance.recalculations.retry.mutationOptions({ onSuccess: () => void queryClient.invalidateQueries({ queryKey: orpc.attendance.recalculations.key() }) }))
  const rows = list.data ?? []
  const active = rows.filter((r) => r.status === 'WAITING' || r.status === 'RUNNING')
  // a run that was going and is no more: its days changed - read the attendance again
  const going = useRef(new Set<number>())
  useEffect(() => {
    const now = new Set(active.map((r) => r.id))
    if ([...going.current].some((id) => !now.has(id))) void queryClient.invalidateQueries({ queryKey: orpc.attendance.key() })
    going.current = now
  })
  const failed = rows.filter((r) => r.status === 'FAILED')
  if (!active.length && !failed.length) return null
  return (
    <div className="space-y-2">
      {active.map((r) => {
        const total = r.totalPeople
        const share = total ? Math.round((r.donePeople / total) * 100) : 0
        return (
          <section key={r.id} role="status" className="surface-card flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
            <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {r.status === 'WAITING' && r.donePeople === 0 && r.attempts === 0 ? 'Recalculating attendance - starting shortly' : 'Recalculating attendance'}
                {total !== null && ` - ${number(r.donePeople)} of ${number(total)} people`}
                {r.attempts > 0 && ` (try ${r.attempts + 1})`}
              </p>
              <p className="truncate text-xs text-muted-foreground" title={r.reason}>
                {r.reason} · {r.by?.name ?? 'System'}, {formatDateTime(r.createdAt)}
              </p>
            </div>
            {total ? (
              <div className="order-last h-2 w-full overflow-hidden sm:order-none sm:w-40 rounded-full bg-muted" role="progressbar" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
                <div className="h-full rounded-full bg-gold transition-[width]" style={{ width: `${share}%` }} />
              </div>
            ) : null}
            <InfoTip label="About the recalculation">
              The change is saved. The worker works the days out again in the background, a few hundred people at a time; this page updates by itself. If it fails it is tried again, then shown here in red with a Retry.
            </InfoTip>
          </section>
        )
      })}
      {failed.map((r) => (
        <section key={r.id} role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm">
          <AlertTriangle aria-hidden className="size-4 shrink-0 text-negative-ink" />
          <div className="min-w-56 flex-1">
            <p className="font-medium text-negative-ink">
              Attendance recalculation failed{r.totalPeople !== null && ` - ${number(r.donePeople)} of ${number(r.totalPeople)} people done`}. Those days may be out of date, and their month cannot be locked until this is done.
            </p>
            <p className="text-xs text-muted-foreground">
              {r.reason} · {r.by?.name ?? 'System'}, {formatDateTime(r.createdAt)}
            </p>
            {r.error && <p className="mt-1 text-xs break-words">Why: {r.error}</p>}
          </div>
          {r.canRetry && (
            <Button variant="secondary" disabled={retry.isPending} onClick={() => retry.mutate({ id: r.id })}>
              <RefreshCw aria-hidden className={retry.isPending ? 'size-4 animate-spin' : 'size-4'} />
              Retry
            </Button>
          )}
        </section>
      ))}
      {retry.error && <p role="alert" className="text-sm text-negative-ink">{retry.error.message}</p>}
    </div>
  )
}
