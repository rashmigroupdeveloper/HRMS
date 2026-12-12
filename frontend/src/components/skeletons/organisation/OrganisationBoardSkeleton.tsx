import type { ReactNode } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { ExportButton } from '@/components/ExportButton'
import { SegmentedControl } from '@/components/SegmentedControl'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { BOARD_CAPTION, BOARD_TITLE, BREAKDOWN_LABELS, CLASS_GROUPS, COLUMNS, COMPACT_GROUPS, COMPOSITION_TITLE, COUNT_NOTE, DEPARTMENT_CAPTION, DRILL_CAPTION, GROUPINGS, MONTH_LABEL, ROW, ROW_PAD, SPLIT_LABEL, STAT_LABELS, TILE, VIEWS } from '@/pages/organisation/labels'

// The Workforce board while its counts load: the real titles, labels and switches; bars where the numbers, names and
// splits go. `kind` matches the board this role will get. Change it with OrganisationBoard.
// `people` / `exports`: the header's "View people" link and Export button, as the loaded board will have them.
// `breakdowns`: the groups allowed by the active role, including inside Master Control.
// `toolbar` / `actions`: the page's filters and its own buttons - they stay usable while the counts load.
export function OrganisationBoardSkeleton({ kind, heading = 'h2', label = 'Loading the workforce', light = false, rows, people = false, exports = false, breakdowns = [], compact = false, toolbar, actions }: {
  kind: 'companies' | 'departments' | 'drill'
  heading?: 'h1' | 'h2'
  label?: string
  light?: boolean
  compact?: boolean
  rows?: number
  people?: boolean
  exports?: boolean
  breakdowns?: readonly (keyof typeof BREAKDOWN_LABELS)[]
  toolbar?: ReactNode
  actions?: ReactNode
}) {
  const groups = [...CLASS_GROUPS, ...breakdowns.map((key) => ({ key, label: BREAKDOWN_LABELS[key] }))]
  const lenses = compact ? groups.slice(0, COMPACT_GROUPS) : groups
  const caption = kind === 'drill' ? DRILL_CAPTION : kind === 'departments' ? DEPARTMENT_CAPTION : BOARD_CAPTION
  const Title = heading
  const Sub = heading === 'h1' ? 'h2' : 'h3'
  const count = rows ?? (kind === 'companies' ? 6 : 5)
  const dark = !light
  const bar = dark ? 'bg-hero-foreground/10' : undefined
  const stats = [STAT_LABELS.active, STAT_LABELS.notice, STAT_LABELS.joined, STAT_LABELS.left]
  return (
    <section role="status" aria-label={label} className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {kind === 'drill' && (
            <div className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
              <span className="inline-flex min-h-9 items-center gap-1 rounded-full bg-card py-1 pr-3.5 pl-2 text-foreground shadow-card"><ChevronLeft aria-hidden className="size-4" />{BOARD_TITLE}</span><span aria-hidden>/</span><Skeleton className="h-3.5 w-14 rounded" />
            </div>
          )}
          {kind === 'drill'
            ? <div className="flex items-center gap-3"><Skeleton className="h-14 w-24 shrink-0 rounded-xl" /><Skeleton className={cn('rounded', heading === 'h1' ? 'h-8 w-56' : 'h-6 w-44', 'max-w-full')} /></div>
            : <Title className={heading === 'h1' ? 'page-title' : 'text-xl font-medium tracking-tight'}>{BOARD_TITLE}</Title>}
          <p className="mt-1 text-sm text-muted-foreground">{caption}</p>
        </div>
        {(people || exports || actions) && (
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            {people && <span className="inline-flex h-10 items-center gap-1.5 rounded-full bg-card px-4 text-sm text-muted-foreground shadow-card">View people <ArrowRight aria-hidden className="size-4" /></span>}
            {exports && <ExportButton load={() => Promise.reject(new Error('loading'))} disabled />}
          </div>
        )}
      </header>

      {toolbar}

      {!compact && <div className="grid grid-cols-2 gap-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1fr]">
        <div className="col-span-2 grid lg:col-span-1">
          <div className={cn(TILE, dark && 'crextio-dark-surface bg-hero! text-hero-foreground')}>
            <p className={cn('text-xs font-medium', dark ? 'text-hero-muted' : 'text-muted-foreground')}>{STAT_LABELS.working}</p>
            <Skeleton className={cn('h-10 w-28 rounded-lg sm:h-12', bar)} />
            <div className="space-y-2">
              <Skeleton className={cn('h-3 w-40 max-w-full rounded', bar)} />
              <Skeleton className={cn('h-1.5 w-full rounded-full', bar)} />
            </div>
          </div>
        </div>
        {stats.map((stat) => (
          <div key={stat} className={TILE}>
            <p className="text-xs font-medium text-muted-foreground">{stat}</p>
            <Skeleton className="h-8 w-14 rounded-lg" />
            <p className="text-xs text-muted-foreground">{stat === STAT_LABELS.joined || stat === STAT_LABELS.left ? MONTH_LABEL : <Skeleton className="h-3 w-24 rounded" />}</p>
          </div>
        ))}
      </div>}

      <section className="surface-card p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0">
            <Sub className="text-base font-medium">{COMPOSITION_TITLE}</Sub>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">{lenses[0]!.label} of the <Skeleton className="inline-block h-3 w-8 rounded" /> people working now</p>
          </div>
          <SegmentedControl label={SPLIT_LABEL} tone="hero" value={lenses[0]!.key} onChange={() => undefined} options={lenses.map((g) => ({ value: g.key, label: g.label }))} />
        </div>
        <Skeleton className="mt-4 h-4 w-full rounded-full" />
        <div className="workforce-figures">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex justify-between gap-2 p-2 sm:flex-col">
              <Skeleton className="h-4 w-24 rounded" />
              <Skeleton className="h-6 w-20 rounded" />
            </div>
          ))}
        </div>
      </section>

      <section className="surface-card">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 pt-4 pb-3 sm:px-6 sm:pt-5">
          <Sub className="flex items-center gap-1.5 text-base font-medium">{kind === 'companies' ? 'Companies' : 'Departments'} <Skeleton className="h-4 w-5 rounded" /></Sub>
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-10 w-44 rounded-full" /><Skeleton className="h-10 w-28 rounded-full" />
            {kind !== 'companies' && <SegmentedControl label="Group by" value={GROUPINGS[0].key} onChange={() => undefined} options={GROUPINGS.map((g) => ({ value: g.key, label: g.label }))} />}
            <SegmentedControl label="View" value={VIEWS[0].key} onChange={() => undefined} options={VIEWS.map((v) => ({ value: v.key, label: v.label }))} />
          </div>
        </div>
        {kind === 'companies' ? <ul className="company-gallery">
          {Array.from({ length: count }, (_, i) => (
            <li className="company-panel" key={i}>
              <div className="flex items-center gap-3"><Skeleton className="h-14 w-24 rounded-xl" /><Skeleton className="h-6 flex-1" /></div>
              <Skeleton className="h-8 w-28" />
              <div><Skeleton className="h-2.5 rounded-full" /><Skeleton className="mt-3 h-8 w-4/5" /></div>
            </li>
          ))}
        </ul> :
        <div className="px-3 pb-3 sm:px-4 sm:pb-4">
          <div className={cn(ROW, ROW_PAD, 'hidden py-2 text-xs text-muted-foreground md:grid')}>
            <span>{COLUMNS.departments}</span>
            <span className="text-right">{COLUMNS.people}</span>
            <span>{CLASS_GROUPS[0].label}</span>
            <span />
          </div>
          <ul className="space-y-2">
            {Array.from({ length: count }, (_, i) => (
              <li key={i} className={cn(ROW, ROW_PAD, 'rounded-2xl bg-surface-2/50 py-3.5')}>
                <span className="flex min-w-0 items-center gap-3">
                  <Skeleton className="size-10 shrink-0 rounded-xl" />
                  <span className="min-w-0 flex-1">
                    <Skeleton className={cn('h-4 rounded', i % 2 ? 'w-32' : 'w-44', 'max-w-full')} />
                    <Skeleton className="mt-1.5 h-3 w-20 rounded" />
                  </span>
                </span>
                <span className="flex flex-col items-end">
                  <Skeleton className="h-5 w-9 rounded" />
                  <Skeleton className="mt-1 h-3 w-12 rounded" />
                </span>
                <span className="col-span-2 min-w-0 md:col-span-1">
                  <Skeleton className="h-2 w-full rounded-full" />
                  <Skeleton className="mt-1.5 h-3 w-40 max-w-full rounded" />
                </span>
                <span className="hidden justify-end md:flex"><ChevronRight aria-hidden className="size-4 text-muted-foreground/50" /></span>
              </li>
            ))}
          </ul>
        </div>}
        <div className="border-t border-border/60 px-4 py-3 sm:px-6">
          <p className="text-xs text-muted-foreground">{COUNT_NOTE}</p>
        </div>
      </section>
    </section>
  )
}
