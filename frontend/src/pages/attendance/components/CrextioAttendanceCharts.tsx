import { Building2, ChevronDown, ChevronUp, Factory, Layers } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { hours } from './labels'

export type RingSegment = {
  label: string
  value: number
  strokeClass: string
}

// Radial SVG ring chart in Crextio dark surface style (`r = 54`, circumference `339.292`).
export function AttendanceRingGauge({
  valueLabel,
  subLabel,
  total,
  segments,
  ariaLabel,
}: {
  valueLabel: string
  subLabel: string
  total: number
  segments: RingSegment[]
  ariaLabel: string
}) {
  const radius = 54
  const circumference = 2 * Math.PI * radius
  const safeTotal = Math.max(total, 1)
  let offset = 0

  return (
    <div className="relative mx-auto grid size-36 shrink-0 place-items-center sm:size-40" role="img" aria-label={ariaLabel}>
      <svg viewBox="0 0 132 132" className="size-full -rotate-90">
        <circle
          cx="66"
          cy="66"
          r={radius}
          fill="none"
          strokeWidth="11"
          className="stroke-hero-foreground/10"
        />
        {total > 0 && segments.map((seg) => {
          if (seg.value <= 0) return null
          const length = (seg.value / safeTotal) * circumference
          const dashArray = `${Math.max(length - 2, 1)} ${circumference}`
          const dashOffset = -offset
          offset += length
          return (
            <circle
              key={seg.label}
              cx="66"
              cy="66"
              r={radius}
              fill="none"
              strokeWidth="11"
              strokeLinecap="round"
              strokeDasharray={dashArray}
              strokeDashoffset={dashOffset}
              className={cn('crextio-ring-progress', seg.strokeClass)}
            />
          )
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[30px] leading-none font-medium tracking-tight text-hero-foreground tabular-nums">{valueLabel}</span>
        <span className="mt-1 max-w-24 text-[11px] leading-tight text-hero-muted">{subLabel}</span>
      </div>
    </div>
  )
}

// Parse "09:04" into minutes from midnight (returns null if invalid/absent).
function parseClockMinutes(clock: string | null | undefined): number | null {
  if (!clock) return null
  const m = /^(\d{1,2}):(\d{2})$/.exec(clock.trim())
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2])
}

// Visual punch-to-shift timeline inside a table row.
// When shiftWindow is provided (Day Board), shows planned shift span vs actual punches + late gap.
// When only clocks are provided (Reports), renders a clean punch span pill bar.
export function PunchTimelineBar({
  inAt,
  outAt,
  atWork,
  lateMinutes,
  earlyMinutes,
  shiftCode,
  shiftWindow,
}: {
  inAt: string | null
  outAt: string | null
  atWork?: boolean
  lateMinutes: number
  earlyMinutes?: number
  shiftCode?: string | null
  shiftWindow?: { startMinute: number; endMinute: number } | null
}) {
  const inMin = parseClockMinutes(inAt)
  const outMin = parseClockMinutes(outAt)

  if (!inAt && !outAt) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="h-1.5 w-20 rounded-full bg-surface-2" />
        <span>{shiftCode ? `${shiftCode} · no punch` : 'No punch'}</span>
      </div>
    )
  }

  let fillLeft = 0
  let fillWidth = 100
  let lateWidth = 0

  if (shiftWindow) {
    const start = shiftWindow.startMinute
    const end = shiftWindow.endMinute <= start ? shiftWindow.endMinute + 1440 : shiftWindow.endMinute
    const span = Math.max(end - start, 60)
    const normIn = inMin !== null ? (inMin < start - 240 ? inMin + 1440 : inMin) : start
    const normOut = outMin !== null ? (outMin < normIn ? outMin + 1440 : outMin) : null
    const clamp = (pct: number) => Math.max(0, Math.min(100, pct))
    const startPct = clamp(((normIn - start) / span) * 100)
    const endPct = normOut !== null ? clamp(((normOut - start) / span) * 100) : Math.max(startPct + 14, 48)
    fillLeft = startPct
    fillWidth = Math.max(8, endPct - startPct)
    if (lateMinutes > 0 && startPct > 0) lateWidth = Math.min(startPct, 40)
  } else if (inMin !== null && !outMin) {
    fillWidth = 42
  }

  return (
    <div className="min-w-36 space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
        <span className="font-medium text-foreground">
          {inAt ?? '—'}
          <span className="mx-1 text-muted-foreground">→</span>
          {outAt ?? (atWork ? 'Active' : '—')}
        </span>
        {shiftCode && <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{shiftCode}</span>}
      </div>
      <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-surface-2" aria-hidden>
        {lateWidth > 0 && (
          <span
            className="absolute top-0 bottom-0 left-0 rounded-l-full bg-destructive/65"
            style={{ width: `${lateWidth}%` }}
          />
        )}
        <span
          className={cn(
            'crextio-bar-fill absolute top-0 bottom-0 rounded-full',
            atWork
              ? 'bg-positive'
              : !outAt
                ? 'bg-warning'
                : (earlyMinutes ?? 0) > 0 || lateMinutes > 0
                  ? 'bg-[var(--crextio-accent)]'
                  : 'bg-positive',
          )}
          style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
        />
      </div>
    </div>
  )
}

export type BoardOrgItem = {
  id: number | null
  name: string
  companyName?: string
  total: number
  in: number
  late: number
  notIn: number
  absent: number
  missedPunch: number
  leave: number
  onDuty: number
  off: number
}

export type ReportOrgItem = {
  id: number | null
  name: string
  companyName?: string
  days: number
  people: number
  workedMinutes: number
  lateMinutes: number
  earlyMinutes: number
}

type OrgLevel = 'companies' | 'plants' | 'departments'

// Super Admin organization breakdown strip with 1-click drilldown.
export function OrgPulseBreakdown({
  mode,
  boardBreakdown,
  reportBreakdown,
  selectedCompanyId,
  selectedPlantId,
  selectedDepartmentId,
  onSelectCompany,
  onSelectPlant,
  onSelectDepartment,
}: {
  mode: 'board' | 'report'
  boardBreakdown?: { companies: BoardOrgItem[]; plants: BoardOrgItem[]; departments: BoardOrgItem[] }
  reportBreakdown?: { companies: ReportOrgItem[]; plants: ReportOrgItem[]; departments: ReportOrgItem[] }
  selectedCompanyId?: number
  selectedPlantId?: number
  selectedDepartmentId?: number
  onSelectCompany: (id?: number) => void
  onSelectPlant: (id?: number) => void
  onSelectDepartment: (id?: number) => void
}) {
  const source = mode === 'board' ? boardBreakdown : reportBreakdown
  const companyCount = source?.companies.length ?? 0
  const plantCount = source?.plants.length ?? 0
  const deptCount = source?.departments.length ?? 0

  const defaultLevel: OrgLevel = companyCount > 1 ? 'companies' : plantCount > 1 ? 'plants' : 'departments'
  const [chosenLevel, setChosenLevel] = useState<OrgLevel | null>(null)
  const [collapsed, setCollapsed] = useState(false)

  if (!source || (companyCount <= 1 && plantCount <= 1 && deptCount <= 1)) return null

  const level: OrgLevel = chosenLevel ?? defaultLevel
  const tabs: { key: OrgLevel; label: string; count: number; icon: typeof Building2 }[] = [
    ...(companyCount > 0 ? [{ key: 'companies' as const, label: 'Companies', count: companyCount, icon: Building2 }] : []),
    ...(plantCount > 0 ? [{ key: 'plants' as const, label: 'Plants', count: plantCount, icon: Factory }] : []),
    ...(deptCount > 0 ? [{ key: 'departments' as const, label: 'Departments', count: deptCount, icon: Layers }] : []),
  ]

  const isSelected = (id: number | null) =>
    level === 'companies' ? selectedCompanyId === id : level === 'plants' ? selectedPlantId === id : selectedDepartmentId === id

  const handleToggle = (id: number | null) => {
    if (id === null) return
    if (level === 'companies') onSelectCompany(selectedCompanyId === id ? undefined : id)
    else if (level === 'plants') onSelectPlant(selectedPlantId === id ? undefined : id)
    else onSelectDepartment(selectedDepartmentId === id ? undefined : id)
  }

  const boardItems = boardBreakdown?.[level] ?? []
  const reportItems = reportBreakdown?.[level] ?? []
  const maxReportDays = Math.max(...reportItems.map((r) => r.days), 1)

  return (
    <section className="crextio-glass crextio-enter p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">Organization pulse</h2>
          <div className="inline-flex rounded-full bg-surface-2/80 p-0.5" role="group" aria-label="Breakdown level">
            {tabs.map(({ key, label, count, icon: Icon }) => (
              <button
                key={key}
                type="button"
                aria-pressed={level === key}
                onClick={() => {
                  setChosenLevel(key)
                  if (collapsed) setCollapsed(false)
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  level === key ? 'crextio-dark-pill shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-3.5" aria-hidden />
                {label}
                <span className="opacity-70 tabular-nums">{count}</span>
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-muted-foreground hover:bg-surface-2 hover:text-foreground"
        >
          {collapsed ? 'Show' : 'Hide'}
          {collapsed ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
        </button>
      </div>

      {!collapsed && (
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {mode === 'board' &&
            boardItems.slice(0, 8).map((item) => {
              const expected = Math.max(0, item.total - item.off)
              const pct = expected > 0 ? Math.round((item.in / expected) * 100) : item.total > 0 ? 100 : 0
              const active = isSelected(item.id)
              const problems = item.late + item.absent + item.missedPunch
              return (
                <button
                  key={`${item.id ?? 'none'}-${item.name}`}
                  type="button"
                  disabled={item.id === null}
                  data-interactive={item.id !== null}
                  data-active={active}
                  onClick={() => handleToggle(item.id)}
                  className="crextio-glass-card flex flex-col justify-between gap-2 p-3 text-left disabled:cursor-default disabled:opacity-80"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">{item.name}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {item.companyName ? `${item.companyName} · ` : ''}
                        <span className="tabular-nums">{item.in}/{expected || item.total}</span> in
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold tabular-nums">
                      {pct}%
                    </span>
                  </div>
                  <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-surface-2">
                    {item.in > 0 && <span className="crextio-bar-fill h-full bg-positive" style={{ flex: `${item.in} 1 0%` }} />}
                    {item.leave + item.onDuty > 0 && <span className="crextio-bar-fill h-full bg-[var(--crextio-accent)]" style={{ flex: `${item.leave + item.onDuty} 1 0%` }} />}
                    {item.notIn > 0 && <span className="crextio-bar-fill h-full bg-muted-foreground/30" style={{ flex: `${item.notIn} 1 0%` }} />}
                    {item.absent + item.missedPunch > 0 && <span className="crextio-bar-fill h-full bg-destructive" style={{ flex: `${item.absent + item.missedPunch} 1 0%` }} />}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums">
                    {item.notIn > 0 && <span>{item.notIn} not in</span>}
                    {item.late > 0 && <span className="text-warning-ink">{item.late} late</span>}
                    {item.absent + item.missedPunch > 0 && <span className="text-negative-ink">{item.absent + item.missedPunch} absent/MP</span>}
                    {problems === 0 && item.notIn === 0 && <span className="text-positive-ink">All accounted</span>}
                  </div>
                </button>
              )
            })}

          {mode === 'report' &&
            reportItems.slice(0, 8).map((item) => {
              const active = isSelected(item.id)
              const widthPct = Math.max(8, Math.round((item.days / maxReportDays) * 100))
              return (
                <button
                  key={`${item.id ?? 'none'}-${item.name}`}
                  type="button"
                  disabled={item.id === null}
                  data-interactive={item.id !== null}
                  data-active={active}
                  onClick={() => handleToggle(item.id)}
                  className="crextio-glass-card flex flex-col justify-between gap-2 p-3 text-left disabled:cursor-default disabled:opacity-80"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">{item.name}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {item.companyName ? `${item.companyName} · ` : ''}
                        <span className="tabular-nums">{item.people}</span> {item.people === 1 ? 'person' : 'people'} · <span className="tabular-nums">{item.days}</span> days
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold tabular-nums">
                      {hours(item.workedMinutes)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                    <div className="crextio-bar-fill h-full rounded-full bg-[var(--crextio-accent)]" style={{ width: `${widthPct}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                    <span className={item.lateMinutes > 0 ? 'text-warning-ink' : undefined}>Late {item.lateMinutes}m</span>
                    <span className={item.earlyMinutes > 0 ? 'text-negative-ink' : undefined}>Early {item.earlyMinutes}m</span>
                  </div>
                </button>
              )
            })}
        </div>
      )}
    </section>
  )
}
