import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Expand, Minimize2, Minus, Plus, Search, X } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { FormError } from '@/components/FormError'
import { OrgChartSkeleton } from '@/components/skeletons/employees/OrgChartSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { orpc, type client } from '@/lib/orpc'
import { cn, initialsOf } from '@/lib/utils'
import { ColleagueCard } from './ColleagueCard'

type ChartPerson = Awaited<ReturnType<typeof client.employees.orgChart>>['items'][number]
type Graph = { people: Map<string, ChartPerson>; children: Map<string, ChartPerson[]> }

// One group-wide reporting forest. Small top-level teams spread across the desktop; wide/deep teams use compact branches.
// The saved reporting manager alone determines placement; titles, legal companies and OUMIS never determine a level.
export function OrgChartView({ employeeCode, onMove }: { employeeCode: string | null; onMove: (employeeCode: string | null) => void }) {
  const query = useQuery(orpc.employees.orgChart.queryOptions({ input: undefined }))
  const [company, setCompany] = useState('')
  const [zoom, setZoom] = useState(1)
  const [full, setFull] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const frame = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const tree = useRef<HTMLDivElement>(null)
  const graph = useMemo(() => {
    const people = new Map<string, ChartPerson>()
    const children = new Map<string, ChartPerson[]>()
    for (const person of query.data?.items ?? []) {
      people.set(person.employeeCode, person)
      if (person.parentCode) {
        const siblings = children.get(person.parentCode) ?? []
        siblings.push(person)
        children.set(person.parentCode, siblings)
      }
    }
    const roots = [...people.values()].filter((p) => !p.parentCode)
    // Larger connected lines first, then name. This does not infer authority from title or company.
    roots.sort((a, b) => b.totalReports - a.totalReports || a.name.localeCompare(b.name))
    const companies = [...new Map([...people.values()].map((p) => [p.company.code, p.company])).values()]
      .sort((a, b) => a.code.localeCompare(b.code))
    return { people, children, roots, companies }
  }, [query.data])
  const path = useMemo(() => {
    const codes = new Set<string>()
    let code = employeeCode
    while (code && !codes.has(code)) {
      codes.add(code)
      code = graph.people.get(code)?.parentCode ?? null
    }
    return codes
  }, [employeeCode, graph])
  const lines = graph.roots.filter((p) => p.directReports > 0 || p.issue)
  const unassigned = graph.roots.filter((p) => !p.directReports && !p.issue)
  const selected = picked ? graph.people.get(picked) : undefined
  const matches = company ? [...graph.people.values()].filter((p) => p.company.code === company).length : graph.people.size
  const issueCount = [...graph.people.values()].filter((p) => p.issue).length

  useEffect(() => {
    const change = () => setFull(document.fullscreenElement === frame.current)
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])
  useEffect(() => {
    const view = box.current
    if (!employeeCode || !query.data || !view) return
    const reveal = () => {
      const card = [...view.querySelectorAll<HTMLElement>('[data-code]')]
        .find((element) => element.dataset.code === employeeCode)
      if (!card) return
      const v = view.getBoundingClientRect()
      const c = card.getBoundingClientRect()
      view.scrollBy({ left: c.left - v.left - 12, top: c.top - v.top - 12, behavior: 'instant' })
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(view)
    return () => observer.disconnect()
  }, [employeeCode, query.data, zoom])

  const fit = () => {
    if (!box.current || !tree.current) return
    // Keep names legible; long trees scroll vertically rather than becoming unreadable thumbnails.
    setZoom(Math.max(0.75, Math.min(1, box.current.clientWidth / (tree.current.scrollWidth + 24))))
  }
  const move = (code: string | null) => { setPicked(null); onMove(code) }

  return (
    <div ref={frame} className={cn('flex min-w-0 flex-col rounded-2xl bg-card shadow-card', full && 'h-full rounded-none')}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b p-3 sm:p-4">
        <div>
          <h2 className="text-base font-medium">Group organisation</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{query.data ? `${graph.people.size.toLocaleString('en-IN')} people · ${graph.companies.length} companies` : 'Reporting lines across all companies'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {employeeCode && <Button variant="secondary" className="min-h-9" onClick={() => move(null)}>Show whole group</Button>}
          {document.fullscreenEnabled && <Button variant="ghost" size="icon-lg" aria-label={full ? 'Leave full screen' : 'Full screen'} onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen()
            else void frame.current?.requestFullscreen?.()
          }}>{full ? <Minimize2 /> : <Expand />}</Button>}
        </div>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
          <Jump people={graph.people} onPick={move} />
          <label className="flex min-h-9 items-center gap-2 text-xs text-muted-foreground">
            Highlight company
            <select aria-label="Highlight company" value={company} onChange={(e) => setCompany(e.target.value)} className="h-9 max-w-40 rounded-lg border border-input bg-card px-2 text-sm text-foreground">
              <option value="">All companies</option>
              {graph.companies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
            </select>
          </label>
        </div>
        <p className="text-xs text-muted-foreground">{company ? `${matches} people in ${company}. Other companies stay visible to preserve reporting lines.` : 'Expand a team to follow its reporting line. Company labels show each person’s legal employer.'}</p>
      </div>
      <div className="px-3 pt-2"><FormError error={query.error} />
        {query.data && employeeCode && !graph.people.has(employeeCode) && <p role="alert" className="pb-2 text-sm text-negative-ink">This employee is no longer available in the current chart. Choose someone else or show the whole group.</p>}
        {query.isError && <Button variant="secondary" className="mt-2" onClick={() => void query.refetch()}>Try again</Button>}
        {issueCount > 0 && <p role="status" className="pb-2 text-xs text-warning-ink">{issueCount} reporting records need review. Missing managers and loops are labelled on the affected cards.</p>}
      </div>
      {selected && <div className="relative m-3 max-w-lg self-end" onKeyDown={(e) => { if (e.key === 'Escape') setPicked(null) }}>
        <Button variant="ghost" size="icon-lg" aria-label="Close colleague details" className="absolute top-1 right-1 z-10" onClick={() => setPicked(null)}><X /></Button>
        <ColleagueCard c={selected} onPick={move} />
      </div>}
      <div ref={box} role="region" aria-label="Group reporting chart" tabIndex={0} className={cn('min-w-0 overflow-auto overscroll-contain', full ? 'min-h-0 flex-1' : 'h-[calc(100svh-23rem)] min-h-80')}>
        {query.isPending ? <OrgChartSkeleton className="p-4" label="Loading the group organisation chart" /> : query.data && (
          <div ref={tree} style={{ zoom }} className="w-max min-w-full p-3 sm:p-4">
            {graph.people.size === 0 && <p className="py-6 text-sm text-muted-foreground">No current employees to show.</p>}
            {lines.length > 0 && <ul key={employeeCode ?? 'group'} aria-label="Reporting lines" className="space-y-5">
              {lines.map((p) => <Branch key={p.employeeCode} person={p} graph={graph} path={path} focusCode={employeeCode} company={company} onPick={setPicked} />)}
            </ul>}
            {unassigned.length > 0 && <details key={`unassigned-${employeeCode}`} open={lines.length === 0 || (employeeCode !== null && unassigned.some((p) => p.employeeCode === employeeCode))} className={cn('max-w-3xl', lines.length > 0 && 'mt-5 border-t pt-3')}>
              <summary className="min-h-12 cursor-pointer py-3 text-sm font-medium">No reporting manager · {unassigned.length}</summary>
              <p className="mb-3 max-w-sm text-xs text-muted-foreground">These people have no manager or direct reports recorded. No place in the hierarchy is assumed.</p>
              <ul className="grid gap-2 sm:grid-cols-2">
                {unassigned.map((p) => <li key={p.employeeCode}><PersonCard person={p} focusCode={employeeCode} company={company} onPick={setPicked} /></li>)}
              </ul>
            </details>}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2">
        <p className="text-xs text-muted-foreground">Primary reporting manager · all companies</p>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-lg" aria-label="Zoom out" disabled={zoom <= 0.75} onClick={() => setZoom((z) => Math.max(0.75, z - 0.1))}><Minus /></Button>
          <span className="w-10 text-center text-xs text-muted-foreground tabular-nums">{Math.round(zoom * 100)}%</span>
          <Button variant="ghost" size="icon-lg" aria-label="Zoom in" disabled={zoom >= 1.5} onClick={() => setZoom((z) => Math.min(1.5, z + 0.1))}><Plus /></Button>
          <Button variant="secondary" className="min-h-9" onClick={fit}>Fit width</Button>
        </div>
      </div>
    </div>
  )
}

function Branch({ person, graph, path, focusCode, company, onPick, depth = 0 }: {
  person: ChartPerson; graph: Graph; path: Set<string>; focusCode: string | null; company: string; onPick: (code: string) => void; depth?: number
}) {
  const [open, setOpen] = useState(depth === 0 || path.has(person.employeeCode))
  const [shown, setShown] = useState(30)
  const reports = graph.children.get(person.employeeCode) ?? []
  // Always include the focused descendant even if it falls beyond this team's visible batch.
  const visible = reports.filter((p, index) => index < shown || path.has(p.employeeCode))
  const horizontal = depth === 0 && reports.length > 0 && reports.length <= 4
  return <li className={cn('relative', horizontal && 'sm:flex sm:flex-col sm:items-center')}>
    <PersonCard person={person} focusCode={focusCode} company={company} onPick={onPick} />
    {person.issue && <p className="mt-1 max-w-72 text-xs text-warning-ink">{person.issue === 'REPORTING_LOOP' ? 'Reporting loop — HR review needed' : `Manager unavailable${person.reportingManager ? ` · ${person.reportingManager.name}` : ''}`}</p>}
    {!person.parentCode && !person.issue && <p className="mt-1 text-xs text-muted-foreground">Top of reporting line · no manager recorded</p>}
    {reports.length > 0 && <>
      <button type="button" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${person.name}'s team`} onClick={() => setOpen((value) => !value)} className="mt-1 flex min-h-12 items-center gap-1.5 rounded-lg px-2 text-xs text-muted-foreground hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring">
        {open ? <ChevronDown aria-hidden className="size-4" /> : <ChevronRight aria-hidden className="size-4" />}
        <span>{reports.length} direct · {person.totalReports} in reporting line</span>
      </button>
      {open && horizontal && <span aria-hidden className="hidden h-3 w-px bg-border sm:block" />}
      {open && <ul aria-label={`${person.name}'s direct reports`} className={cn('ml-4 space-y-2 border-l border-border pl-5 sm:ml-5 sm:pl-6', horizontal && 'sm:ml-0 sm:flex sm:items-start sm:space-y-0 sm:border-l-0 sm:pl-0')}>
        {visible.map((p) => <li key={p.employeeCode} className={cn('relative before:absolute before:top-10 before:-left-5 before:w-5 before:border-t before:border-border sm:before:-left-6 sm:before:w-6', horizontal && 'sm:px-3 sm:pt-5 sm:before:top-0 sm:before:left-0 sm:before:w-full sm:first:before:left-1/2 sm:first:before:w-1/2 sm:last:before:w-1/2 sm:only:before:hidden sm:after:absolute sm:after:top-0 sm:after:left-1/2 sm:after:h-5 sm:after:border-l sm:after:border-border')}>
          <ul><Branch person={p} graph={graph} path={path} focusCode={focusCode} company={company} onPick={onPick} depth={depth + 1} /></ul>
        </li>)}
        {visible.length < reports.length && <li><Button variant="secondary" className="min-h-12" onClick={() => setShown((count) => count + 30)}>Show more direct reports · {reports.length - visible.length} remaining</Button></li>}
      </ul>}
    </>}
  </li>
}

function PersonCard({ person: p, focusCode, company, onPick }: { person: ChartPerson; focusCode: string | null; company: string; onPick: (code: string) => void }) {
  return <button type="button" data-code={p.employeeCode} onClick={() => onPick(p.employeeCode)} className={cn(
    'flex min-h-20 w-72 items-center gap-3 rounded-xl bg-surface-2/65 px-3 py-2.5 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring',
    focusCode === p.employeeCode && 'outline-2 outline-offset-2 outline-gold',
    company === p.company.code && 'bg-gold-soft ring-1 ring-border',
  )}>
    <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-card text-xs font-medium">{initialsOf(p.name)}</span>
    <span className="min-w-0 flex-1">
      <span className="block break-words text-sm font-medium">{p.name}</span>
      <span className="block break-words text-xs text-muted-foreground">{p.designation ?? 'Designation not recorded'}</span>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span title={p.company.name} className="rounded-md bg-card px-1.5 py-0.5 font-medium">{p.company.code}</span>
        <span className="text-muted-foreground tabular-nums">{p.employeeCode}</span>
      </span>
    </span>
  </button>
}

function Jump({ people, onPick }: { people: Map<string, ChartPerson>; onPick: (code: string) => void }) {
  const [text, setText] = useState('')
  const search = useDeferredValue(text.trim().toLocaleLowerCase())
  const matches = search.length >= 2 ? [...people.values()].filter((p) => `${p.name} ${p.employeeCode} ${p.company.code}`.toLocaleLowerCase().includes(search)) : []
  return <div className="relative w-full min-w-0 sm:max-w-sm" onKeyDown={(e) => { if (e.key === 'Escape') setText('') }}>
    <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
    <Input aria-label="Find someone in the chart" placeholder="Find someone — name or employee code" className="h-9 pl-9" value={text} onChange={(e) => setText(e.target.value)} />
    {search.length >= 2 && <ul aria-label="People matching search" className="absolute inset-x-0 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-xl bg-popover p-1 shadow-card">
      {matches.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">Nobody found</li>}
      {matches.slice(0, 8).map((p) => <li key={p.employeeCode}><button type="button" onClick={() => { onPick(p.employeeCode); setText('') }} className="min-h-12 w-full rounded-lg px-3 py-2 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring">
        <span className="block text-sm">{p.name}</span>
        <span className="block text-xs text-muted-foreground">{p.company.code} · {p.employeeCode} · {p.designation ?? 'Designation not recorded'}</span>
      </button></li>)}
      {matches.length > 8 && <li className="px-3 py-2 text-xs text-muted-foreground">{matches.length} matches. Keep typing to narrow the search.</li>}
    </ul>}
  </div>
}
