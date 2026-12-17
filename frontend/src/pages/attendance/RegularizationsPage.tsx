import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BriefcaseBusiness, CalendarDays, Check, FileClock, Fingerprint } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { OpenDaysSkeleton, RegularizationFigureSkeleton, RegularizationRowsSkeleton } from '@/components/skeletons/attendance/RegularizationsSkeleton'
import { Button } from '@/components/ui/button'
import { useRegularizationWindows } from '@/hooks/useRegularizationWindows'
import { orpc } from '@/lib/orpc'
import { cn, formatDate, formatDateTime, todayDay } from '@/lib/utils'
import { SegmentedControl } from '@/components/SegmentedControl'
import { REQUEST_KIND, REQUEST_STATUS, requestWhen, type Regularization } from './components/labels'
import { RegularizationDialog } from './components/RegularizationDialog'

// My regularizations (/ess/regularizations - the user, 2026-12-16): asking for time to count on a day - a regularization
// or official duty, by time - and the history of one's own requests - a page of its own, as leave has. The dark card counts them by
// where they stand (a figure filters the list), the days open now go straight to the form, and the list can be narrowed
// by status and kind. My attendance keeps its own button and list; each page has a button to the other.

type Stage = 'WAITING' | 'RETURNED' | 'APPROVED' | 'REJECTED' | 'CANCELLED'
const stageOf = (r: Regularization): Stage => (r.status === 'PENDING' ? (r.approval?.status === 'SENT_BACK' ? 'RETURNED' : 'WAITING') : r.status)
// the dark card's figures and the filter's choices, in one order
const STAGES: [Stage, string][] = [
  ['WAITING', 'Waiting'],
  ['RETURNED', 'Needs correction'],
  ['APPROVED', 'Approved'],
  ['REJECTED', 'Rejected'],
  ['CANCELLED', 'Withdrawn'],
]
const KINDS = [
  { value: 'ALL', label: 'All kinds' },
  { value: 'MISSED_PUNCH', label: REQUEST_KIND.MISSED_PUNCH },
  { value: 'ON_DUTY', label: REQUEST_KIND.ON_DUTY },
] as const
// the windows read: one may open up to a week after its shift and stay open up to a month (as RegularizationDialog)
const LOOK_BACK_DAYS = 45
const DAY_MS = 86_400_000

export function RegularizationsPage() {
  const queryClient = useQueryClient()
  const requests = useQuery(orpc.attendance.regularizations.mine.queryOptions())
  const withdraw = useMutation(orpc.attendance.regularizations.cancel.mutationOptions({ onSuccess: () => void queryClient.invalidateQueries({ queryKey: orpc.attendance.key() }) }))
  const today = todayDay()
  const windows = useRegularizationWindows(new Date(today.getTime() - LOOK_BACK_DAYS * DAY_MS), new Date(today.getTime() + DAY_MS))
  const [asking, setAsking] = useState<{ date?: Date } | null>(null)
  const [correcting, setCorrecting] = useState<Regularization | null>(null)
  // the page opens on the requests still waiting (the user, 2026-12-16); All is one tap away
  const [stage, setStage] = useState<Stage | null>('WAITING')
  const [kind, setKind] = useState<(typeof KINDS)[number]['value']>('ALL')
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(null), 4000)
    return () => window.clearTimeout(timeout)
  }, [notice])

  const rows = requests.data
  const count = (s: Stage) => rows?.filter((r) => stageOf(r) === s).length ?? 0
  const shown = rows?.filter((r) => (!stage || stageOf(r) === stage) && (kind === 'ALL' || r.kind === kind))

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <h1 className="page-title">My regularizations</h1>
          <InfoTip label="About regularization and on duty" className="size-9">
            Regularization: time that should count on a day - you came late, left early or a punch is missing. On duty: time
            you worked for the company away from the office. Once approved the time joins your punches and the day is judged
            again. A day can be asked for only while its window is open, from after its shift ends.
          </InfoTip>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" className="min-h-10 rounded-full" nativeButton={false} render={<Link to="/ess/attendance" />}>
            <CalendarDays /> My attendance
          </Button>
          <Button variant="gold" className="min-h-10 rounded-full" onClick={() => setAsking({})}>
            <FileClock /> Regularize / on duty
          </Button>
        </div>
      </header>

      {notice && (
        <p role="status" className="flex items-start gap-1.5 text-sm text-positive-ink">
          <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {notice}
        </p>
      )}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        {/* where one's requests stand - a figure picks that filter */}
        <section aria-label="Your requests by status" className="requests-hero u-grain relative isolate overflow-hidden rounded-3xl p-5 shadow-float">
          {/* rings spreading from the corner (the announcement block has waves - this one its own motif, the user 2026-12-16) */}
          <svg aria-hidden viewBox="0 0 420 220" preserveAspectRatio="xMaxYMax slice" className="requests-rings">
            {Array.from({ length: 14 }, (_, i) => (
              <circle key={i} cx="420" cy="220" r={34 + i * 24} />
            ))}
          </svg>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-lg font-normal tracking-tight">Your requests</h2>
            <span className="text-xs text-hero-muted">latest 50</span>
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {STAGES.map(([key, label]) => {
              const n = count(key)
              return (
                <li key={key}>
                  <button
                    type="button"
                    aria-pressed={stage === key}
                    onClick={() => setStage(stage === key ? null : key)}
                    className={cn('w-full rounded-2xl px-2 py-1.5 text-left transition-colors hover:bg-hero-foreground/10', stage === key && 'bg-hero-foreground/10')}
                  >
                    <span className="block text-xs text-hero-muted">{label}</span>
                    {requests.isPending ? (
                      <RegularizationFigureSkeleton />
                    ) : (
                      <span className={cn('block text-4xl leading-tight font-light tracking-tight tabular-nums', key === 'RETURNED' && n > 0 && 'text-gold')}>{n}</span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        {/* the days whose window is open now - one tap opens the form for that day */}
        <section className="space-y-3 surface-card p-5 shadow-card">
          <h2 className="text-lg font-normal tracking-tight">Open to regularize now</h2>
          <FormError error={windows.error} />
          {windows.pending ? (
            <OpenDaysSkeleton label="Loading the days open now" />
          ) : windows.openDays.length ? (
            <ul className="flex flex-wrap gap-2">
              {windows.openDays.map((day) => (
                <li key={day.getTime()}>
                  <button type="button" onClick={() => setAsking({ date: day })} className="min-w-36 rounded-2xl bg-surface-2 px-3 py-2.5 text-left transition-colors hover:bg-gold-soft">
                    <span className="block text-sm font-medium">{formatDate(day)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {!windows.windowOf(day)!.working && 'Day off · '}till {formatDateTime(windows.windowOf(day)!.closesAt)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            !windows.error && <p className="text-sm text-muted-foreground">No day is open right now.</p>
          )}
        </section>
      </div>

      <nav aria-label="Filter requests" className="flex flex-wrap items-center gap-2">
        {/* the dark chip glides to the status / kind picked, and the list below settles in (the user, 2026-12-16) */}
        <SegmentedControl
          tone="pill"
          label="Status"
          value={stage ?? 'ALL'}
          onChange={(value) => setStage(value === 'ALL' ? null : value)}
          options={[
            { value: 'ALL', label: <>All{rows && <span className="rounded-full bg-gold px-2 py-0.5 text-xs text-gold-foreground tabular-nums">{rows.length}</span>}</> },
            ...STAGES.map(([value, label]) => ({ value, label })),
          ]}
        />
        <SegmentedControl tone="pill" label="Kind" value={kind} onChange={setKind} options={KINDS} />
      </nav>

      <section aria-label="Requests" className="surface-card p-2 shadow-card sm:p-3">
        <FormError error={requests.error ?? withdraw.error} />
        {requests.isError && (
          <Button variant="secondary" size="sm" onClick={() => void requests.refetch()}>
            Retry
          </Button>
        )}
        {requests.isPending && <RegularizationRowsSkeleton label="Loading your requests" />}
        {shown &&
          (shown.length ? (
            <ul key={`${stage}-${kind}`} className="divide-y divide-border/60">
              {shown.map((r, i) => {
                const s = stageOf(r)
                const Icon = r.kind === 'ON_DUTY' ? BriefcaseBusiness : Fingerprint
                return (
                  <li key={r.id} className="filter-row-enter flex flex-wrap items-center gap-3 px-2 py-3 sm:px-3" style={{ '--row': Math.min(i, 8) } as React.CSSProperties}>
                    <span aria-hidden className={cn('grid size-10 shrink-0 place-items-center rounded-full', r.kind === 'ON_DUTY' ? 'bg-info/15 text-info-ink' : 'bg-warning/15 text-warning-ink')}>
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1 basis-56">
                      <p className="text-sm font-medium">
                        {REQUEST_KIND[r.kind]} · {requestWhen(r)}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        Asked {formatDate(r.createdAt)} · {r.reason}
                      </p>
                      {/* the colleagues copied on its first e-mail (2026-12-17) */}
                      {r.cc.length > 0 && <p className="truncate text-xs text-muted-foreground">CC: {r.cc.map((c) => c.name).join(', ')}</p>}
                      {s === 'RETURNED' && <p className="text-xs text-warning-ink">Sent back for correction</p>}
                      {s === 'WAITING' && r.approval?.step && (
                        <p className="text-xs text-muted-foreground">
                          Step {r.approval.step.stepNo} of {r.approval.step.of}: with {r.approval.step.approver?.name ?? r.approval.step.who}
                          {r.approval.held && <span className="text-warning-ink"> · held: {r.approval.held}</span>}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Pill tone={s === 'RETURNED' ? 'warning' : REQUEST_STATUS[r.status].tone}>
                        {s === 'RETURNED' ? 'Needs correction' : s === 'CANCELLED' ? 'Withdrawn' : REQUEST_STATUS[r.status].label}
                      </Pill>
                      {s === 'RETURNED' && (
                        <Button variant="secondary" size="sm" className="rounded-full" onClick={() => setCorrecting(r)}>
                          Correct &amp; resubmit
                        </Button>
                      )}
                      {r.status === 'PENDING' && (
                        <Button variant="ghost" size="sm" className="rounded-full" disabled={withdraw.isPending} onClick={() => withdraw.mutate({ id: r.id })}>
                          Withdraw
                        </Button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : rows?.length ? (
            <EmptyState key={`${stage}-${kind}`} title="No request matches" hint="Pick another status or kind." />
          ) : (
            <EmptyState title="No regularization or on-duty requests yet" hint="Ask for one with Regularize / on duty." />
          ))}
      </section>

      {asking && <RegularizationDialog initialDate={asking.date} onClose={() => setAsking(null)} onSent={setNotice} />}
      {correcting && <RegularizationDialog returned={correcting} onClose={() => setCorrecting(null)} onSent={setNotice} />}
    </div>
  )
}
