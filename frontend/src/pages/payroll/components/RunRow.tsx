import { ArrowUpRight, Check, Clock3, Plus } from 'lucide-react'
import { Link } from 'react-router'
import { CompanyLogo } from '@/components/CompanyLogo'
import { Pill } from '@/components/Pill'
import { useCompanyLogo } from '@/hooks/useCompanyLogo'
import { cn, formatDate, formatMoney } from '@/lib/utils'
import { BOARD_COLUMNS, MONTH_STATES, NET_PAY, RUN_KIND, RUN_ROW, RUN_ROW_NET, RUN_STEPS, SETTLEMENT_TITLE, monthLabel, runNeed } from './payroll-labels'
import { count, plural, type Run, stepsDone } from './payroll-month'

// The rows' heading on a laptop: the four steps over their discs (narrower, the pill says it in words). `money`: with the
// net pay column
export function RunRowHead({ byMonth = false, money }: { byMonth?: boolean; money: boolean }) {
  return (
    <div aria-hidden className={cn(money ? RUN_ROW_NET : RUN_ROW, 'border-b border-border/60 px-2 pb-2 text-xs text-muted-foreground max-lg:hidden')}>
      <span>{byMonth ? 'Pay month' : BOARD_COLUMNS[0]}</span>
      <span className="text-right">{BOARD_COLUMNS[1]}</span>
      {money && <span className="text-right">{NET_PAY}</span>}
      <span className="grid grid-cols-4 text-center">
        {RUN_STEPS.map((s) => (
          <span key={s}>{s}</span>
        ))}
      </span>
      <span>{BOARD_COLUMNS[2]}</span>
      <span />
    </div>
  )
}

// A run's four steps as discs on one line: done, waiting for approval, the next one, not yet
export function RunSteps({ run, className }: { run: Run | undefined; className?: string }) {
  const done = stepsDone(run)
  const next = done.indexOf(false)
  const state = (i: number) => (done[i] ? 'done' : run && i === next ? (i === 2 && run.status === 'IN_APPROVAL' ? 'waiting' : 'next') : 'later')
  const words = { done: 'done', waiting: 'waiting', next: 'next', later: 'not yet' } as const
  return (
    <span className={cn('pay-run-steps grid grid-cols-4', className)} role="img" aria-label={RUN_STEPS.map((s, i) => `${s}: ${words[state(i)]}`).join(', ')}>
      {RUN_STEPS.map((s, i) => (
        <i key={s} data-step={state(i)}>
          <span>{state(i) === 'done' ? <Check aria-hidden strokeWidth={2.75} /> : state(i) === 'waiting' ? <Clock3 aria-hidden strokeWidth={2.25} /> : null}</span>
        </i>
      ))}
    </span>
  )
}

// One company's run - or, with none, the company and "+ Create" (`onCreate`). `rolls`: people working now on its rolls,
// named where they are not the people its run holds; `period`: the month's own dates, a run's are named only where they
// differ (a settlement's). `byMonth`: on one company's history the pay month is the row's name. The company's code is on its
// tile - written beside the name only where the tile is a logo. A settlement opens on its Settlement tab. Below a laptop
// the discs sit under the pill. `money`: the viewer may see salaries - with what the run pays out. Keep RunRowsSkeleton in step.
export function RunRow({ company, run, month, rolls = null, period, byMonth = false, money, onCreate }: { company: Run['company']; run?: Run; month: Date; rolls?: number | null; period?: { from: Date; to: Date }; byMonth?: boolean; money: boolean; onCreate?: () => void }) {
  const logo = useCompanyLogo(company.id)
  const own = run && (byMonth ? run.kind === 'REGULAR' : (period && (run.attendanceFrom.getTime() !== period.from.getTime() || run.attendanceTo.getTime() !== period.to.getTime())))
  const people = run ? run.people : rolls
  const net = run && run.netPay !== null ? formatMoney(run.netPay, 'INR') : null
  const leaver = run?.settlement ? (run.settlement.employee?.name ?? '—') : null
  // the second line: always below a laptop (the code and the people have no column there), else only what the first lacks
  const dates = own && `${formatDate(run.attendanceFrom)} – ${formatDate(run.attendanceTo)}`
  const left = run?.settlement && `left ${formatDate(run.settlement.leavingDate)}`
  const kind = run && run.kind !== 'REGULAR' && (byMonth || !leaver) ? RUN_KIND[run.kind] : null
  const line = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ')
  const wide = line(byMonth && leaver, left, dates)
  const narrow = line(!byMonth && company.code, people !== null && !leaver && plural(people, 'person', 'people'), byMonth && leaver, byMonth && kind, left, !byMonth && dates)
  const need = run ? runNeed(run) : { label: MONTH_STATES.NONE, tone: 'neutral' as const }
  const create = !run && onCreate
  const cells = (
    <>
      <span className={cn('flex min-w-0 items-center gap-3 lg:row-span-1', !create && 'row-span-2')}>
        {!byMonth && <CompanyLogo companyId={company.id} code={company.code} className="brand-mark hidden h-8 w-14 rounded-xl sm:grid" />}
        <span className="min-w-0">
          <span className="flex min-w-0 items-center gap-2">
            <span className="line-clamp-2 text-sm leading-5 font-medium">{byMonth ? monthLabel(month) : leaver ? `${SETTLEMENT_TITLE} · ${leaver}` : company.name}</span>
            {logo && !byMonth && <span className="text-xs text-muted-foreground max-lg:hidden">{company.code}</span>}
            {kind && <Pill tone="neutral" className={cn(byMonth && 'max-lg:hidden')}>{kind}</Pill>}
          </span>
          <span className="block truncate text-xs text-muted-foreground tabular-nums lg:hidden">{narrow}</span>
          {net && <span className="block text-xs text-muted-foreground tabular-nums lg:hidden">{net}</span>}
          {wide && <span className="hidden truncate text-xs text-muted-foreground tabular-nums first-letter:uppercase lg:block">{wide}</span>}
        </span>
      </span>
      <span className="hidden text-right text-sm leading-tight tabular-nums lg:block">
        {people === null ? '—' : count(people)}
        {run && rolls !== null && rolls !== people && <span className="block text-xs whitespace-nowrap text-muted-foreground">{count(rolls)} on rolls</span>}
      </span>
      {money && <span className="hidden text-right text-sm tabular-nums lg:block">{net ?? '—'}</span>}
      <RunSteps run={run} className={cn('order-3 w-28 justify-self-end lg:order-none lg:w-auto lg:justify-self-stretch', create && 'max-lg:hidden')} />
      <span className={cn('flex justify-end lg:justify-start', create && 'max-lg:hidden')}>
        <Pill tone={need.tone}>{need.label}</Pill>
      </span>
    </>
  )
  const row = cn(money ? RUN_ROW_NET : RUN_ROW, 'min-h-12 rounded-2xl px-2 py-1.5')
  if (!run)
    return (
      <div className={row}>
        {cells}
        {create && (
          <button type="button" onClick={create} aria-label={`Create ${company.code} payroll for ${monthLabel(month)}`} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-surface-2 px-3.5 text-xs font-medium outline-none transition-colors hover:bg-card focus-visible:ring-2 focus-visible:ring-ring lg:size-9 lg:justify-self-end lg:px-0">
            <Plus className="size-4" aria-hidden />
            <span className="lg:hidden">Create</span>
          </button>
        )}
      </div>
    )
  return (
    <Link to={`/manage/payroll/${run.id}${run.settlement ? '?tab=settlement' : ''}`} className={cn(row, 'group outline-none transition-colors hover:bg-card focus-visible:ring-2 focus-visible:ring-ring')}>
      {cells}
      <span aria-hidden className="hidden size-9 place-items-center justify-self-end rounded-full bg-surface-2 text-muted-foreground transition-colors group-hover:bg-hero group-hover:text-hero-foreground lg:grid">
        <ArrowUpRight className="size-4" />
      </span>
    </Link>
  )
}
