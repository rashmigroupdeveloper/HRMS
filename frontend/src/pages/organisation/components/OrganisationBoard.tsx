import type { client } from '@/lib/orpc'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Factory, Search, X } from 'lucide-react'
import { CompanyLogo } from '@/components/CompanyLogo'
import { ExportButton } from '@/components/ExportButton'
import { SegmentedControl } from '@/components/SegmentedControl'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { EMPLOYMENT_TYPE, JOINING_TYPE, WORKFORCE, SALES_CLASSIFICATION } from '@/lib/choices'
import { cn } from '@/lib/utils'
import { BOARD_CAPTION, BOARD_TITLE, CLASS_GROUPS, COLUMNS, COMPACT_GROUPS, COMPOSITION_TITLE, COUNT_NOTE, DEPARTMENT_CAPTION, DRILL_CAPTION, GROUPING_LABEL, GROUPINGS, type Grouping, MONTH_LABEL, ROW, ROW_PAD, SEARCH_FROM, SORT_LABEL, SORTS, type Sort, SPLIT_LABEL, STAT_LABELS, TILE, VIEWS, type BoardView } from '../labels'

type Board = Awaited<ReturnType<typeof client.employees.organisationBoard>>
// Chart/plant aggregates widen classification keys; the source contract still comes from the typed API.
type Counts = { [K in keyof Board['totals']]: Board['totals'][K] extends number ? number : K extends 'gender' | 'ageBand' ? Record<string, number> | null : Record<string, number> }
type Breakdown = Board['breakdowns'][number]
type Slice = Omit<Board['slices'][number], keyof Counts> & Counts
type BaseGroup = (typeof CLASS_GROUPS)[number]['key']
type Group = BaseGroup | Breakdown['key']
// one classification value, as Employee records filters it (its address parameter)
export type PeopleFilter = { param: 'type' | 'workforce' | 'joining' | 'grade' | 'designation' | 'sales'; value: string }
// the people behind a count: one company / department (null = everyone on the board), optionally one classification value
export type PeopleHref = (slice: Slice | null, filter?: PeopleFilter) => string | undefined
// the joiners or leavers of the board's period behind a count (the joiners & leavers report)
export type MovementHref = (slice: Slice | null, kind: 'JOINER' | 'LEAVER') => string | undefined

// the department rows added up per plant (a plant row: no department; `place` keeps the plant's label)
function byPlant(slices: Slice[]): Slice[] {
  const plants = new Map<number, Slice & { departments: number }>()
  for (const s of slices) {
    if (s.plantId === null) continue
    const plant = plants.get(s.plantId) ?? {
      ...s, departmentId: null, code: '', name: s.place ?? '', place: null, departments: 0,
      headcount: 0, active: 0, onNotice: 0, joined: 0, left: 0, employmentType: {}, workforceCategory: {}, joiningType: {}, salesClassification: {},
      tenure: {}, gender: s.gender && {}, ageBand: s.ageBand && {}, grade: {}, designation: {},
    }
    plant.departments++
    for (const key of ['headcount', 'active', 'onNotice', 'joined', 'left'] as const) plant[key] += s[key]
    for (const key of [...CLASS_GROUPS.map((g) => g.key), 'tenure', 'grade', 'designation'] as const) for (const [k, v] of Object.entries(s[key])) plant[key][k] = (plant[key][k] ?? 0) + v
    for (const key of ['gender', 'ageBand'] as const) {
      const src = s[key]
      const dst = plant[key]
      if (!src) plant[key] = null
      else if (dst) for (const [k, v] of Object.entries(src)) dst[k] = (dst[k] ?? 0) + v
    }
    plants.set(s.plantId, plant)
  }
  return [...plants.values()].map(({ departments, ...plant }) => ({ ...plant, place: `${departments} ${departments === 1 ? 'department' : 'departments'}` }))
}

// every value of each classification, in reading order, with its colour (the chart tokens)
const PARTS: Record<BaseGroup, { key: string; color: string }[]> = {
  employmentType: [
    { key: 'PERMANENT', color: 'bg-chart-3' },
    { key: 'CONTRACT', color: 'bg-chart-4' },
    { key: 'TRAINEE', color: 'bg-chart-1' },
    { key: 'CONSULTANT', color: 'bg-chart-2 workforce-stripe' },
    { key: 'APPRENTICE', color: 'bg-chart-5' },
  ],
  workforceCategory: [
    { key: 'WHITE_COLLAR', color: 'bg-chart-3' },
    { key: 'BLUE_COLLAR', color: 'bg-chart-4' },
  ],
  salesClassification: [
    { key: 'SALES', color: 'bg-chart-3' },
    { key: 'NON_SALES', color: 'bg-chart-4' },
    { key: 'NONE', color: 'bg-chart-1' },
  ],
  joiningType: [
    { key: 'REGULAR', color: 'bg-chart-3' },
    { key: 'CONSULTANT_INTERN', color: 'bg-chart-1' },
    { key: 'OVERSEAS', color: 'bg-chart-2' },
  ],
}
const LABELS: Record<BaseGroup, Record<string, string>> = { employmentType: EMPLOYMENT_TYPE, workforceCategory: WORKFORCE, joiningType: JOINING_TYPE, salesClassification: SALES_CLASSIFICATION }
// gender and ageBand open nobody (personal details); tenure has no Employee records filter
const PARAM: Record<Group, PeopleFilter['param'] | null> = { employmentType: 'type', workforceCategory: 'workforce', joiningType: 'joining', salesClassification: 'sales', gender: null, ageBand: null, tenure: null, grade: 'grade', designation: 'designation' }
const PALETTE = ['bg-chart-3', 'bg-chart-4', 'bg-chart-1', 'bg-chart-2', 'bg-chart-5']
const OTHER_COLOR = 'bg-muted-foreground/35'
// the overview draws the board's biggest few values of a long list (grades, designations) and puts the rest in "Other"
const SHOWN = 4
const NONE = 'NONE'

type Value = { key: string; label: string; color: string; other?: boolean }
// every value of each group, in reading order, with its colour; `top` = the values the overview draws on their own
function groupsOf(board: Board) {
  const groups: { key: Group; label: string; values: Value[]; top: Set<string> }[] = CLASS_GROUPS.map((group) => {
    const values = PARTS[group.key].map((part) => ({ ...part, label: LABELS[group.key][part.key] ?? part.key }))
    return { key: group.key, label: group.label, values, top: new Set(values.map((v) => v.key)) }
  })
  for (const b of board.breakdowns) {
    if (b.key === 'tenure' || b.key === 'ageBand') {
      // Preserve chronological band order without collapsing small cohorts into "Other"; keep missing DOB muted.
      let colorIndex = 0
      const values = b.values.map((v) => ({
        ...v,
        color: v.key === NONE ? OTHER_COLOR : PALETTE[colorIndex++ % PALETTE.length]!,
      }))
      groups.push({ key: b.key, label: b.label, values, top: new Set(values.map((v) => v.key)) })
      continue
    }
    const record: Record<string, number> = b.key === 'gender' ? (board.totals.gender ?? {}) : board.totals[b.key]
    const biggest = [...b.values].sort((x, y) => (record[y.key] ?? 0) - (record[x.key] ?? 0)).slice(0, b.values.length > SHOWN + 1 ? SHOWN : SHOWN + 1)
    const colorOf = new Map(biggest.map((v, i) => [v.key, PALETTE[i % PALETTE.length]!]))
    const values = b.values.map((v) => ({ ...v, color: colorOf.get(v.key) ?? OTHER_COLOR }))
    groups.push({ key: b.key, label: b.label, values, top: new Set(biggest.map((v) => v.key)) })
  }
  return groups
}
type BoardGroup = ReturnType<typeof groupsOf>[number]
const recordOf = (group: Group, counts: Counts): Record<string, number> | null => counts[group]
const linkable = (group: Group, key: string) => PARAM[group] !== null && (key !== NONE || group === 'salesClassification')

const count = (n: number) => n.toLocaleString('en-IN')
const percentage = (part: number, total: number) => {
  const value = total ? 100 * part / total : 0
  if (value > 0 && value < 0.1) return '<0.1%'
  if (value < 100 && value > 99.9) return '>99.9%'
  return Number(value.toFixed(1)) + '%'
}
const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)

// the values with someone (null: not shown here); the values outside `top` added up as "Other"
function partsOf(group: BoardGroup, counts: Counts) {
  const record = recordOf(group.key, counts)
  if (!record) return null
  const parts: (Value & { value: number })[] = []
  let other = 0
  for (const v of group.values) {
    const value = record[v.key] ?? 0
    if (value === 0) continue
    if (group.top.has(v.key)) parts.push({ ...v, value })
    else other += value
  }
  return other > 0 ? [...parts, { key: 'OTHER', label: 'Other', color: OTHER_COLOR, other: true, value: other }] : parts
}
const NOT_SHOWN = 'Not shown - your role does not see personal details of everyone here'
const describe = (parts: NonNullable<ReturnType<typeof partsOf>>) => parts.map((p) => `${count(p.value)} ${p.label}`).join(', ')

function SplitBar({ parts, total, className }: { parts: NonNullable<ReturnType<typeof partsOf>>; total: number; className?: string }) {
  return (
    <span className={cn('flex h-2 w-full overflow-hidden rounded-full', className)}>
      {parts.map((p) => <span key={p.key} title={p.label + ' · ' + percentage(p.value, total)} className={cn('crextio-bar-fill h-full', p.color)} style={{ width: `${(p.value / total) * 100}%` }} />)}
    </span>
  )
}

// a count that opens the people behind it (no link for nobody, or without `href`)
function CountLink({ value, href, label, className }: { value: number; href?: string; label: string; className?: string }) {
  if (value === 0) return <span className={className ?? 'text-muted-foreground'}>0</span>
  if (!href) return <span className={className}>{count(value)}</span>
  return <Link to={href} aria-label={label} className={cn('inline-flex min-h-9 min-w-9 items-center justify-end rounded underline decoration-muted-foreground/40 decoration-dotted underline-offset-4 outline-none hover:decoration-foreground hover:decoration-solid focus-visible:ring-2 focus-visible:ring-ring', className)}>{count(value)}</Link>
}

// one figure of the summary. With `href` the whole tile opens the people behind it. `dark`: the charcoal lead tile.
function Tile({ label, value, hint, href, linkLabel, dark = false, tone, children }: {
  label: string; value: number; hint: ReactNode; href?: string; linkLabel?: string; dark?: boolean; tone?: string; children?: ReactNode
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className={cn('text-xs font-medium', dark ? 'text-hero-muted' : 'text-muted-foreground')}>{label}</p>
        {href && <ArrowUpRight aria-hidden className="size-4 text-muted-foreground transition-transform duration-150 group-hover/tile:-translate-y-0.5 group-hover/tile:translate-x-0.5" />}
      </div>
      <p className={cn(dark ? 'crextio-display' : 'text-3xl leading-none font-medium tracking-tight tabular-nums sm:text-[2rem]', !dark && tone)}>{count(value)}</p>
      <div className={cn('space-y-2 text-xs', dark ? 'text-hero-muted' : 'text-muted-foreground')}>{hint}{children}</div>
    </>
  )
  const base = cn(TILE, dark && 'crextio-dark-surface bg-hero! text-hero-foreground')
  if (href) return <Link to={href} aria-label={linkLabel} data-interactive="true" className={cn(base, 'group/tile outline-none focus-visible:ring-2 focus-visible:ring-ring')}>{body}</Link>
  return <div className={base}>{body}</div>
}

type Sorter = (a: Slice, b: Slice) => number
const SORTERS: Record<Sort, Sorter> = {
  people: (a, b) => b.headcount - a.headcount || a.name.localeCompare(b.name),
  name: (a, b) => a.name.localeCompare(b.name),
  notice: (a, b) => b.onNotice - a.onNotice || b.headcount - a.headcount || a.name.localeCompare(b.name),
  joined: (a, b) => b.joined - a.joined || b.headcount - a.headcount || a.name.localeCompare(b.name),
  left: (a, b) => b.left - a.left || b.headcount - a.headcount || a.name.localeCompare(b.name),
}
const initials = (name: string) => name.split(/[^A-Za-z0-9]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '·'

// Company rows open a department board (`companyHref`); department rows open their people (`peopleHref`, given only with
// access to Employee records) unless `onSelect` makes them buttons (the HOD page picks a post). The table shows every
// classification value as a column; each count opens those people. `onExport`: the same board as Excel.
// `limit` + `moreHref`: a short version for a home page, linking to the whole board. `light`: a light lead tile, for a
// page that already has a dark block above it. `toolbar` (the page's filters) and `actions` (its own buttons) sit in
// and under the header. The composition card's split drives the bar of every row.
// Department boards group by department or by plant (the departments added up). Joined / left: the board's period
// (this month), each count opening the joiners & leavers report (`movementHref`).
export function OrganisationBoard({ board, companyHref, peopleHref, movementHref, onBack, onSelect, onExport, heading = 'h2', limit, moreHref, light = false, compact = false, toolbar, actions }: {
  board: Board
  companyHref?: (companyId: number) => string
  peopleHref?: PeopleHref
  movementHref?: MovementHref
  onBack?: () => void
  onSelect?: (slice: Slice) => void
  onExport?: () => Promise<Blob>
  heading?: 'h1' | 'h2'
  limit?: number
  moreHref?: string
  light?: boolean
  compact?: boolean
  toolbar?: ReactNode
  actions?: ReactNode
}) {
  const [lens, setLens] = useState<Group>('employmentType')
  const [view, setView] = useState<BoardView>('overview')
  const [detail, setDetail] = useState<{ companyId: number; name: string } | null>(null)
  const [grouping, setGrouping] = useState<Grouping>('department')
  const [sort, setSort] = useState<Sort>('people')
  const [showAll, setShowAll] = useState(false)
  const [search, setSearch] = useState('')
  if (board.level === 'NONE') return null
  const isCompanies = board.level === 'COMPANY' && !board.company
  const byPlants = !isCompanies && grouping === 'plant'
  const caption = board.company ? DRILL_CAPTION : isCompanies ? BOARD_CAPTION : DEPARTMENT_CAPTION
  const Title = heading
  const Sub = heading === 'h1' ? 'h2' : 'h3'
  const groups = groupsOf(board)
  const lenses = compact ? groups.slice(0, COMPACT_GROUPS) : groups
  const lensGroup = lenses.find((g) => g.key === lens) ?? lenses[0]!
  const lensLabel = lensGroup.label
  // Only the original plant rows can link to employee records or movement reports.
  const departments = !byPlants && !onSelect && board.company ? board.departmentTotals : undefined
  const selected = departments?.find(d => detail?.companyId === d.companyId && detail.name === d.name)
  const summary = !!departments && !selected
  const source = selected ? board.slices.filter(s => selected.departmentIds.includes(s.departmentId))
    : departments ?? (byPlants ? byPlant(board.slices) : board.slices)
  // Plant first in the drill-down. Keep the original identifiers for scoped links.
  const all = (selected ? source.map(slice => ({
    ...slice, name: slice.place || 'Plant not assigned', place: slice.name,
    code: slice.code.toLowerCase() === slice.name.toLowerCase() ? '' : slice.code,
  })) : [...source]).sort(SORTERS[sort])
  const query = search.trim().toLowerCase()
  const sorted = query ? all.filter((s) => [s.name, s.code, s.place].some((v) => v?.toLowerCase().includes(query))) : all
  const rows = limit && !showAll && !query ? sorted.slice(0, limit) : sorted
  const totals = board.totals
  const everyoneHref = peopleHref?.(null)
  const select = summary ? (slice: Slice) => {
    setSearch('')
    setDetail({ companyId: slice.companyId, name: slice.name })
  } : byPlants ? undefined : onSelect
  const rowHref = (slice: Slice) => (isCompanies ? companyHref?.(slice.companyId) : select ? undefined : peopleHref?.(slice))
  const rowsLabel = selected ? 'Plant assignments' : isCompanies ? 'Companies' : byPlants ? 'Plants' : 'Departments'
  const nameColumn = selected ? 'Plant / department' : isCompanies ? COLUMNS.companies : byPlants ? COLUMNS.plants : COLUMNS.departments
  const lensParts = partsOf(lensGroup, totals)
  const searchable = all.length > SEARCH_FROM || !!query
  const sortable = all.length > 1
  const lensParam = PARAM[lensGroup.key]
  return (
    <section className="space-y-4" aria-labelledby="organisation-board-title">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {board.company && onBack && (
            <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
              <button type="button" onClick={onBack} className="group/back inline-flex min-h-9 items-center gap-1 rounded-full bg-card py-1 pr-3.5 pl-2 text-foreground shadow-card outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring">
                <ChevronLeft aria-hidden className="size-4 transition-transform duration-150 group-hover/back:-translate-x-0.5" />{BOARD_TITLE}
              </button>
              <span aria-hidden>/</span>
              <span className="truncate font-medium text-foreground">{board.company.code}</span>
            </nav>
          )}
          <Title id="organisation-board-title" className={heading === 'h1' ? 'page-title' : 'text-xl font-medium tracking-tight'}>
            <span className="flex items-center gap-3">{board.company && <CompanyLogo companyId={board.company.id} code={board.company.code} className="brand-mark h-14 w-24" />}<span>{board.company?.name ?? BOARD_TITLE}</span></span>
          </Title>
          <p className="mt-1 text-sm text-muted-foreground">{caption}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          {everyoneHref && (
            <Link to={everyoneHref} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-card px-4 text-sm shadow-card outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring">
              View people <ArrowRight aria-hidden className="size-4" />
            </Link>
          )}
          {onExport && <ExportButton load={onExport} title="Export these counts to Excel" />}
        </div>
      </header>

      {toolbar}

      {/* the summary: the people working now, and how the month moved them */}
      {!compact && <div className="grid grid-cols-2 gap-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1fr]">
        <div className="col-span-2 grid lg:col-span-1">
          <Tile dark={!light} label={STAT_LABELS.working} value={totals.headcount} href={everyoneHref} linkLabel="Everyone working now: view people"
            hint={<p><span className="tabular-nums">{count(totals.active)}</span> active · <span className={cn('tabular-nums', totals.onNotice > 0 && (light ? 'text-warning-ink' : 'text-gold'))}>{count(totals.onNotice)}</span> on notice</p>}
          >
            <div aria-hidden className={cn('h-1.5 w-full overflow-hidden rounded-full', light ? 'bg-surface-2' : 'bg-hero-foreground/10')}>
              <span className="crextio-bar-fill block h-full rounded-full bg-gold" style={{ width: `${share(totals.active, totals.headcount)}%` }} />
            </div>
          </Tile>
        </div>
        <Tile label={STAT_LABELS.active} value={totals.active} hint={<p>{share(totals.active, totals.headcount)}% of working now</p>} />
        <Tile label={STAT_LABELS.notice} value={totals.onNotice} tone={totals.onNotice > 0 ? 'text-warning-ink' : undefined} hint={<p>{totals.onNotice > 0 ? 'Serving notice before leaving' : 'Nobody serving notice'}</p>} />
        <Tile label={STAT_LABELS.joined} value={totals.joined} tone={totals.joined > 0 ? 'text-positive-ink' : undefined}
          href={totals.joined > 0 ? movementHref?.(null, 'JOINER') : undefined} linkLabel="Joined this month: view them" hint={<p>{MONTH_LABEL}</p>} />
        <Tile label={STAT_LABELS.left} value={totals.left} tone={totals.left > 0 ? 'text-negative-ink' : undefined}
          href={totals.left > 0 ? movementHref?.(null, 'LEAVER') : undefined} linkLabel="Left this month: view them" hint={<p>{MONTH_LABEL}</p>} />
      </div>}

      {/* the composition: one classification at a time, big enough to read - it also colours every row below */}
      <section className="surface-card p-4 sm:p-6" aria-labelledby="organisation-composition-title">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0">
            <Sub id="organisation-composition-title" className="text-base font-medium">{COMPOSITION_TITLE}</Sub>
            <p className="mt-0.5 text-xs text-muted-foreground"><span className="tabular-nums">{count(totals.headcount)}</span> people · By {lensLabel.toLowerCase()}</p>
          </div>
          <SegmentedControl label={SPLIT_LABEL} tone="hero" value={lensGroup.key} onChange={setLens} options={lenses.map((g) => ({ value: g.key, label: g.label }))} />
        </div>
        {lensParts === null ? <p className="mt-5 text-sm text-muted-foreground">{NOT_SHOWN}</p> : lensParts.length === 0 ? <p className="mt-5 text-sm text-muted-foreground">Nobody yet</p> : (
          <>
            <SplitBar parts={lensParts} total={totals.headcount} className="mt-4 h-4 bg-surface-2" />
            <ul className="workforce-figures" aria-label={`${lensLabel}: ${describe(lensParts)}`}>
              {lensParts.map((p) => {
                const href = lensParam && linkable(lensGroup.key, p.key) && !p.other ? peopleHref?.(null, { param: lensParam, value: p.key }) : undefined
                const body = (
                  <>
                    <span className="flex items-center gap-2 text-sm">
                      <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', p.color)} />{p.label}
                      {href && <ArrowUpRight aria-hidden className="size-3.5 text-muted-foreground" />}
                    </span>
                    <span className="flex items-baseline gap-2 tabular-nums">
                      <span className="text-2xl font-medium tracking-tight">{count(p.value)}</span>
                      <span className="text-sm text-muted-foreground">{percentage(p.value, totals.headcount)}</span>
                    </span>
                  </>
                )
                const tile = 'flex h-full flex-wrap items-center justify-between gap-x-2 rounded-xl px-2 py-1.5 outline-none sm:flex-col sm:items-start'
                return (
                  <li key={p.key}>
                    {href
                      ? <Link to={href} aria-label={`${p.label}: ${count(p.value)} - view people`} className={cn(tile, 'transition-colors hover:bg-card hover:shadow-card focus-visible:ring-2 focus-visible:ring-ring')}>{body}</Link>
                      : <span className={tile}>{body}</span>}
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </section>

      <section className="surface-card workforce-directory" aria-labelledby="organisation-rows-title">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 pt-4 pb-3 sm:px-6 sm:pt-5">
          <Sub id="organisation-rows-title" className="text-base font-medium">
            {selected && <button type="button" className="mr-2 inline-flex min-h-9 items-center rounded-full bg-surface-2 px-3 text-sm" onClick={() => { setDetail(null); setSearch('') }}><ChevronLeft className="size-4" />All departments</button>}
            {selected?.name ?? rowsLabel}
            <span className={cn('text-muted-foreground tabular-nums', selected ? 'mt-1 block text-sm font-normal' : 'ml-1')}>
              {selected && <><strong className="font-semibold text-foreground">{count(selected.headcount)} people</strong> · {selected.place} · </>}
              {query || rows.length < all.length ? `${count(rows.length)} of ${count(all.length)}` : count(all.length)}
              {selected && (all.length === 1 ? ' assignment' : ' assignments')}
            </span>
          </Sub>
          <div className="flex flex-wrap items-center gap-2">
            {searchable && (
              <label className="relative flex w-full items-center sm:w-auto">
                <span className="sr-only">Search {rowsLabel.toLowerCase()}</span>
                <Search aria-hidden className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={`Search ${rowsLabel.toLowerCase()}`}
                  className="h-10 w-full min-w-0 rounded-full bg-surface-2 pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring sm:w-56 [&::-webkit-search-cancel-button]:appearance-none"
                />
              </label>
            )}
            {sortable && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="hidden sm:inline">{SORT_LABEL}</span>
                <select aria-label={SORT_LABEL} value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-10 rounded-full bg-surface-2 px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              </label>
            )}
            {!isCompanies && !selected && <SegmentedControl label={GROUPING_LABEL} value={grouping} onChange={value => { setGrouping(value); setDetail(null); setSearch('') }} options={GROUPINGS.map((g) => ({ value: g.key, label: g.label }))} />}
            <SegmentedControl label="View" value={view} onChange={setView} options={VIEWS.map((v) => ({ value: v.key, label: v.label }))} />
          </div>
        </div>
        {rows.length === 0 ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-border/60 px-4 py-8 text-sm text-muted-foreground sm:px-6">
            {query ? <><span>No {rowsLabel.toLowerCase()} match “{search.trim()}”.</span><button type="button" onClick={() => setSearch('')} className="inline-flex min-h-9 items-center gap-1 rounded-full bg-surface-2 px-3 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"><X aria-hidden className="size-3.5" />Clear search</button></> : 'Nobody is working here now.'}
          </div>
        ) : view === 'table' ? (
          <BoardTable groups={groups} rows={rows} totals={selected ?? totals} nameColumn={nameColumn} rowHref={rowHref} onSelect={select} peopleHref={summary ? undefined : peopleHref} movementHref={summary ? undefined : movementHref} detail={!!selected} />
        ) : isCompanies ? (
          <ul className="company-gallery">
            {rows.map(slice => {
              const parts = partsOf(lensGroup, slice)
              const href = rowHref(slice)
              const content = <>
                <span className="flex items-center gap-3">
                  <CompanyLogo companyId={slice.companyId} code={slice.code} className="brand-mark h-14 w-24" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-muted-foreground">{slice.code}</span>
                    <span className="block text-sm leading-snug font-medium [overflow-wrap:anywhere]">{slice.name}</span>
                  </span>
                  {(href || select) && <ArrowUpRight aria-hidden className="company-open size-7 shrink-0 rounded-full bg-surface-2 p-1.5" />}
                </span>
                <span className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                  <strong className="text-3xl font-medium tracking-tight">{count(slice.headcount)}</strong>
                  <span className="text-xs text-muted-foreground">{percentage(slice.headcount, totals.headcount)} of total</span>
                  <span className="ml-auto flex flex-wrap gap-x-2 text-xs">
                    {slice.joined > 0 && <span className="text-positive-ink">{count(slice.joined)} joined</span>}
                    {slice.left > 0 && <span className="text-negative-ink">{count(slice.left)} left</span>}
                    {slice.onNotice > 0 && <span className="text-warning-ink">{count(slice.onNotice)} on notice</span>}
                  </span>
                </span>
                <span className="block">
                  <span className="sr-only">{lensLabel}</span>
                  {!parts ? <span className="text-xs text-muted-foreground">{NOT_SHOWN}</span> : !parts.length ? <span className="text-xs text-muted-foreground">No employees</span> : <>
                    <SplitBar parts={parts} total={slice.headcount} className="h-2.5" />
                    <span className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {parts.map(p => <span key={p.key} className="inline-flex items-center gap-1.5">
                        <span aria-hidden className={cn('size-2 shrink-0 rounded-full', p.color)} />
                        <span className="font-medium text-foreground tabular-nums">{count(p.value)}</span> {p.label}
                      </span>)}
                    </span>
                  </>}
                </span>
              </>
              return <li key={keyOf(slice)}>
                {href ? <Link className="company-panel" to={href}>{content}</Link>
                  : select ? <button className="company-panel" type="button" onClick={() => select(slice)}>{content}</button>
                  : <div className="company-panel">{content}</div>}
              </li>
            })}
          </ul>
        ) : (
          <div className="px-3 pb-3 sm:px-4 sm:pb-4">
            {/* one tile per company or department */}
            <div className={cn(ROW, ROW_PAD, 'hidden py-2 text-xs text-muted-foreground md:grid')} aria-hidden>
              <span>{nameColumn}</span>
              <span className="text-right">{COLUMNS.people}</span>
              <span>{lensLabel}</span>
              <span />
            </div>
            <ul className="space-y-2">
              {rows.map((slice) => {
                const href = rowHref(slice)
                const parts = partsOf(lensGroup, slice)
                const percent = share(slice.headcount, selected?.headcount ?? totals.headcount)
                const label = `${slice.name}${slice.place ? `, ${slice.place}` : ''}: ${count(slice.headcount)} working now. ${lensLabel}: ${parts ? describe(parts) || 'nobody' : 'not shown'}`
                return (
                  <li key={keyOf(slice)}>
                    <Row href={href} onClick={select ? () => select(slice) : undefined} label={label}>
                      <span className="flex min-w-0 items-center gap-3">
                        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-card text-xs font-semibold text-foreground">{selected ? <Factory className="size-4" /> : initials(slice.name)}</span>
                        <span className="min-w-0">
                          <span className={cn('block text-sm font-medium', selected ? '[overflow-wrap:anywhere]' : 'truncate')}>{slice.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {[slice.code, slice.place].filter(Boolean).join(' · ')}
                            {slice.joined > 0 && <span className="text-positive-ink"> · {count(slice.joined)} joined</span>}
                            {slice.left > 0 && <span className="text-negative-ink"> · {count(slice.left)} left</span>}
                          </span>
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="block text-xl leading-none font-medium tabular-nums">{count(slice.headcount)}</span>
                        <span className={cn('mt-1 block text-xs tabular-nums', slice.onNotice > 0 ? 'text-warning-ink' : 'text-muted-foreground')}>
                          {slice.onNotice > 0 ? `${count(slice.onNotice)} on notice` : `${percent === 0 && slice.headcount ? '<1' : percent}% of ${selected ? 'department' : 'all'}`}
                        </span>
                      </span>
                      <span className="col-span-2 min-w-0 md:col-span-1">
                        {parts === null ? <span className="text-xs text-muted-foreground">Not shown</span> : parts.length === 0 ? <span className="text-xs text-muted-foreground">Nobody</span> : (
                          <>
                            <SplitBar parts={parts} total={slice.headcount} className="bg-card" />
                            <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                              {parts.map((p) => (
                                <span key={p.key} className="inline-flex items-center gap-1">
                                  <span aria-hidden className={cn('size-1.5 rounded-full', p.color)} />
                                  <span className="text-foreground tabular-nums">{count(p.value)}</span> {p.label}
                                </span>
                              ))}
                            </span>
                          </>
                        )}
                      </span>
                      <span className="hidden justify-end md:flex">{(href || select) && <ChevronRight aria-hidden className="size-4 text-muted-foreground" />}</span>
                    </Row>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-4 py-3 sm:px-6">
          <p className="text-xs text-muted-foreground">{COUNT_NOTE}</p>
          {limit && !query && all.length > limit && <button type="button" aria-expanded={showAll} onClick={() => setShowAll(!showAll)} className="min-h-10 rounded-full bg-surface-2 px-4 text-sm hover:bg-gold-soft">
            {showAll ? 'Show fewer' : `Show all ${count(all.length)} ${rowsLabel.toLowerCase()}`}
          </button>}
          {moreHref && (
            <Link to={moreHref} className="inline-flex min-h-9 items-center gap-1 rounded-md text-xs outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              Open Workforce <ArrowRight aria-hidden className="size-3.5" />
            </Link>
          )}
        </div>
      </section>
    </section>
  )
}

const keyOf = (slice: Slice) => JSON.stringify([slice.companyId, slice.plantId, slice.departmentId, slice.name])

// Every classification value as a column, grouped; the total last. Counts open those people.
function BoardTable({ groups: all, rows, totals, nameColumn, rowHref, onSelect, peopleHref, movementHref, detail }: {
  detail: boolean
  groups: BoardGroup[]
  rows: Slice[]
  totals: Counts
  nameColumn: string
  rowHref: (slice: Slice) => string | undefined
  onSelect?: (slice: Slice) => void
  peopleHref?: PeopleHref
  movementHref?: MovementHref
}) {
  const groups = all.filter((group) => group.values.length > 0)
  const num = 'text-right tabular-nums'
  const edge = 'border-l border-border/60'
  const cells = (slice: Slice | null, counts: Counts) =>
    groups.flatMap((group) => {
      const record = recordOf(group.key, counts)
      const param = PARAM[group.key]
      return group.values.map((part, i) => (
        <TableCell key={`${group.key}-${part.key}`} className={cn(num, i === 0 && edge)}>
          {record === null ? <span title={NOT_SHOWN} className="text-muted-foreground/60">·</span> : (
            <CountLink
              value={record[part.key] ?? 0}
              href={(!detail || slice) && param && linkable(group.key, part.key) ? peopleHref?.(slice, { param, value: part.key }) : undefined}
              label={`${slice?.name ?? 'Everyone'}, ${part.label}: view people`}
            />
          )}
        </TableCell>
      ))
    })
  const movementCells = (slice: Slice | null, counts: Counts) => (
    <>
      <TableCell className={cn(num, edge)}><CountLink value={counts.joined} href={detail && !slice ? undefined : movementHref?.(slice, 'JOINER')} label={`${slice?.name ?? 'Everyone'}: joined this month`} className={counts.joined ? 'text-positive-ink' : undefined} /></TableCell>
      <TableCell className={num}><CountLink value={counts.left} href={detail && !slice ? undefined : movementHref?.(slice, 'LEAVER')} label={`${slice?.name ?? 'Everyone'}: left this month`} className={counts.left ? 'text-negative-ink' : undefined} /></TableCell>
    </>
  )
  return (
    <Table className="text-sm">
      <TableHeader>
        <TableRow className="border-t border-border/60 hover:bg-transparent">
          <TableHead rowSpan={2} className="sticky left-0 z-10 min-w-44 bg-card pl-5 align-bottom sm:pl-6">{nameColumn}</TableHead>
          <TableHead colSpan={3} className={cn('text-center text-xs', edge)}>{COLUMNS.people}</TableHead>
          <TableHead colSpan={2} className={cn('text-center text-xs', edge)}>{MONTH_LABEL}</TableHead>
          {groups.map((group) => <TableHead key={group.key} colSpan={group.values.length} className={cn('text-center text-xs', edge)}>{group.label}</TableHead>)}
        </TableRow>
        <TableRow className="hover:bg-transparent">
          <TableHead className={cn(num, edge)}>Working now</TableHead>
          <TableHead className={num}>Active</TableHead>
          <TableHead className={num}>On notice</TableHead>
          <TableHead className={cn(num, edge)}>Joined</TableHead>
          <TableHead className={num}>Left</TableHead>
          {groups.flatMap((group) => group.values.map((part, i) => (
            <TableHead key={`${group.key}-${part.key}`} className={cn(num, 'whitespace-nowrap', i === 0 && edge)}>{part.label}</TableHead>
          )))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((slice) => {
          const href = rowHref(slice)
          return (
            <TableRow key={keyOf(slice)}>
              <TableCell className="sticky left-0 z-10 max-w-64 bg-card pl-5 sm:pl-6">
                {href ? <Link to={href} className="block truncate rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{slice.name}</Link>
                  : onSelect ? <button type="button" onClick={() => onSelect(slice)} className="block max-w-full truncate rounded text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{slice.name}</button>
                  : <span className="block truncate">{slice.name}</span>}
                <span className="block truncate text-xs text-muted-foreground">{[slice.code, slice.place].filter(Boolean).join(' · ')}</span>
              </TableCell>
              <TableCell className={cn(num, edge, 'font-medium')}><CountLink value={slice.headcount} href={peopleHref?.(slice)} label={`${slice.name}: view people`} /></TableCell>
              <TableCell className={num}>{count(slice.active)}</TableCell>
              <TableCell className={cn(num, slice.onNotice > 0 && 'text-warning-ink')}>{count(slice.onNotice)}</TableCell>
              {movementCells(slice, slice)}
              {cells(slice, slice)}
            </TableRow>
          )
        })}
      </TableBody>
      <TableFooter className="bg-surface-2/60 font-medium">
        <TableRow className="hover:bg-transparent">
          <TableCell className="sticky left-0 z-10 bg-surface-2 pl-5 sm:pl-6">Total</TableCell>
          <TableCell className={cn(num, edge)}><CountLink value={totals.headcount} href={detail ? undefined : peopleHref?.(null)} label="Everyone: view people" /></TableCell>
          <TableCell className={num}>{count(totals.active)}</TableCell>
          <TableCell className={num}>{count(totals.onNotice)}</TableCell>
          {movementCells(null, totals)}
          {cells(null, totals)}
        </TableRow>
      </TableFooter>
    </Table>
  )
}

function Row({ href, onClick, label, children }: { href?: string; onClick?: () => void; label: string; children: ReactNode }) {
  const className = cn(ROW, ROW_PAD, 'w-full rounded-2xl bg-surface-2/50 py-3.5 text-left outline-none transition-[background-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-ring')
  const interactive = 'hover:bg-card hover:shadow-card active:scale-[0.99] active:bg-gold-soft motion-reduce:active:scale-100'
  if (href) return <Link to={href} aria-label={label} className={cn(className, interactive)}>{children}</Link>
  if (onClick) return <button type="button" onClick={onClick} aria-label={label} className={cn(className, interactive)}>{children}</button>
  return <div aria-label={label} className={className}>{children}</div>
}
