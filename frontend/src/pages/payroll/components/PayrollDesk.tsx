import { ArrowUpRight, Building2, Users } from 'lucide-react'
import { Link } from 'react-router'
import type { client } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
import { PAYROLL_DESK_COUNTS, PAYROLL_DESK_SCOPE, PAYROLL_DESK_TITLE, PAYROLL_STATE_LABELS, monthLabel } from './payroll-labels'

type Run = Awaited<ReturnType<typeof client.payroll.list>>['items'][number]

// The latest month within the current page. Counts and the segmented strip refer only to these returned runs,
// never to hidden companies or runs on another page. Keep the loading layout in PayrollRunsSkeleton in sync.
export function PayrollDesk({ items }: { items: Run[] }) {
  const latest = items[0]?.payMonth
  if (!latest) return null
  const runs = items.filter(run => run.payMonth.getTime() === latest.getTime())
  const first = runs[0]!
  const shared = runs.every(run => run.attendanceFrom.getTime() === first.attendanceFrom.getTime() && run.attendanceTo.getTime() === first.attendanceTo.getTime())
  const counts = [runs.filter(run => run.status === 'FINALISED').length, runs.filter(run => run.status === 'IN_APPROVAL').length, runs.filter(run => run.status === 'DRAFT').length]
  const next = runs.find(run => run.status === 'DRAFT') ?? runs.find(run => run.status === 'IN_APPROVAL') ?? first
  const people = runs.reduce((sum, run) => sum + run.people, 0)
  const colors = ['bg-gold', 'bg-hero-foreground/75', 'bg-hero-foreground/20']
  return <section aria-label={PAYROLL_DESK_TITLE} className="grid gap-3 md:grid-cols-2">
    <div className="surface-card min-w-0 p-4">
      <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-medium tracking-tight sm:text-2xl">{monthLabel(latest)}</h2><span className="rounded-full bg-surface-2 px-3 py-1 text-xs">{PAYROLL_DESK_TITLE}</span></div>
      <p className="mt-1 text-xs text-muted-foreground">{PAYROLL_DESK_SCOPE}</p>
      <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
        <div className="flex flex-col"><dt className="order-2 mt-1 text-xs text-muted-foreground">{PAYROLL_DESK_COUNTS[0]}</dt><dd className="order-1 flex items-baseline gap-2 text-[32px] font-medium leading-none tracking-[-0.03em] tabular-nums"><Building2 className="size-4 self-center text-muted-foreground" aria-hidden />{runs.length}</dd></div>
        <div className="flex flex-col"><dt className="order-2 mt-1 text-xs text-muted-foreground">{PAYROLL_DESK_COUNTS[1]}</dt><dd className="order-1 flex items-baseline gap-2 text-[32px] font-medium leading-none tracking-[-0.03em] tabular-nums"><Users className="size-4 self-center text-muted-foreground" aria-hidden />{people.toLocaleString('en-IN')}</dd></div>
      </dl>
      {shared ? <p className="mt-3 text-xs text-muted-foreground tabular-nums">Pay period · {formatDate(first.attendanceFrom)} – {formatDate(first.attendanceTo)}</p> : <p className="mt-3 text-xs text-muted-foreground">Each run below has its own pay period.</p>}
    </div>
    <div className="flex min-w-0 flex-col justify-between rounded-[24px] bg-hero p-4 text-hero-foreground shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-medium">Keep pay moving</h2></div><Link to={`/manage/payroll/${next.id}`} aria-label={`Open next run: ${next.company.code} payroll for ${monthLabel(latest)}`} className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-full bg-hero-foreground px-4 text-sm font-medium text-hero transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring motion-reduce:hover:translate-y-0">Open next run<ArrowUpRight className="size-4" aria-hidden /></Link></div>
      <div className="mt-3">
        <div className="flex h-2 gap-1 overflow-hidden rounded-full" role="img" aria-label={PAYROLL_STATE_LABELS.map((label,i) => `${counts[i]} ${label}`).join(', ')}>{counts.map((count,i) => count > 0 && <span key={PAYROLL_STATE_LABELS[i]} className={`min-w-3 rounded-full ${colors[i]}`} style={{flex:count}} />)}</div>
        <dl className="mt-3 grid grid-cols-3 gap-3">{PAYROLL_STATE_LABELS.map((label,i) => <div key={label} className="flex flex-col"><dt className="order-2 mt-1 flex items-center gap-1.5 text-xs text-hero-foreground/70"><span className={`size-1.5 shrink-0 rounded-full ${colors[i]}`} aria-hidden />{label}</dt><dd className="order-1 text-2xl font-medium leading-none tabular-nums">{counts[i]}</dd></div>)}</dl>
      </div>
      <p className="mt-3 text-xs text-hero-foreground/70">Status of these regular runs</p>
    </div>
  </section>
}
