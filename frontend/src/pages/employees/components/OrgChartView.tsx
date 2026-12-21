import { useAccess } from '@/hooks/useAccess'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Expand, Minimize2, Minus, Plus, ScanSearch, Search, TriangleAlert, X } from 'lucide-react'
import { Fragment, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FormError } from '@/components/FormError'
import { OrgChartSkeleton } from '@/components/skeletons/employees/OrgChartSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { orpc, type client } from '@/lib/orpc'
import { cn, initialsOf } from '@/lib/utils'
import { ColleagueCard } from '@/components/ColleagueCard'

type ChartPerson = Awaited<ReturnType<typeof client.employees.orgChart>>['items'][number]
type Graph = { people: Map<string, ChartPerson>; children: Map<string, ChartPerson[]> }
// The baseline every branch starts from: the default (top of each line + the focused person's path), all open, or all closed.
// A branch the user opened or closed themselves keeps that choice until the baseline changes.
type Baseline = 'default' | 'all' | 'none'
type Shared = {
  graph: Graph; path: Set<string>; focusCode: string | null; company: string; picked: string | null
  rowCapacity: number; expandAll: boolean
  isOpen: (person: ChartPerson, depth: number) => boolean; toggle: (code: string, open: boolean) => void; onPick: (code: string) => void
  keep: (selector: string) => void
}

const INITIAL_REPORTS = 5
const BATCH = 30
// At least this many team members without a team of their own hang in two columns instead of one long row.
const LEAF_COLUMNS_FROM = 3
// A big flat team is split into blocks of this many (five rows of two), side by side, instead of one very tall column.
const LEAF_BLOCK = 10
// Round avatars below 55%. At overview scale, the same nodes become markers so labels cannot collide.
const ZOOM_MIN = 0.01
const FAR = 0.55
const OVERVIEW = 0.4
const ZOOM_MAX = 1.5
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z))
const hasDesktopChart = () => window.matchMedia('(min-width: 640px)').matches
// The design's motion: 300ms on cubic-bezier(0.4, 0, 0.2, 1) (`--crextio` tokens); none when the viewer asks for less motion.
const MOTION_MS = 300
const ease = cubicBezier(0.4, 0, 0.2, 1)
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// Each reporting line is top-down, with independent lines side by side on desktop. Team members with no team hang in
// two columns; on a phone the same forest is indented and stacked. The saved reporting manager alone determines
// placement; titles, legal companies and OUMIS never determine a level. Styles: `.org-*` in index.css.
export function OrgChartView({ title, tabs, employeeCode, onMove }: {
  title: React.ReactNode; tabs: React.ReactNode; employeeCode: string | null; onMove: (employeeCode: string | null) => void
}) {
  const { me } = useAccess()
  const [branchOnly, setBranchOnly] = useState(true)
  const query = useQuery(orpc.employees.orgChart.queryOptions({ input: undefined }))
  const [company, setCompany] = useState('')
  const [zoom, setZoom] = useState(1)
  const [full, setFull] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [baseline, setBaseline] = useState<Baseline>('default')
  const [choices, setChoices] = useState<Map<string, boolean>>(() => new Map())
  const [focusRequest, setFocusRequest] = useState(0)
  const frame = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const tree = useRef<HTMLDivElement | null>(null)
  // The zoom on screen, changed frame by frame while it animates; `zoom` (state) follows once it settles.
  const zoomNow = useRef(1)
  const frameId = useRef(0)
  // Where a clicked control was on screen, so it stays under the pointer when its team opens or closes.
  const anchor = useRef<{ selector: string; x: number; y: number } | null>(null)
  // Where every node was on screen before a team opened or closed, so the others glide to their new places.
  const before = useRef<Map<Element, DOMRect> | null>(null)
  const revealed = useRef(false)
  // The chart fills the window below its own top edge (no box of a fixed height); measured as the tools above it change.
  const [rowCapacity, setRowCapacity] = useState(0)
  const [top, setTop] = useState(0)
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
    const companyCounts = new Map<string, number>()
    for (const p of people.values()) companyCounts.set(p.company.code, (companyCounts.get(p.company.code) ?? 0) + 1)
    return { people, children, roots, companies, companyCounts }
  }, [query.data])
  // The focused person and their managers up to the top of the line (a loop is cut where it repeats).
  const chain = useMemo(() => {
    const codes: string[] = []
    let code = employeeCode
    while (code && !codes.includes(code) && graph.people.has(code)) {
      codes.push(code)
      code = graph.people.get(code)?.parentCode ?? null
    }
    return codes.reverse()
  }, [employeeCode, graph])
  const path = useMemo(() => new Set(chain), [chain])
  const self = me && graph.people.get(me.employeeCode)
  const focusPerson = employeeCode && graph.people.get(employeeCode)
  // Include peers when focusing on someone without direct reports.
  const branch = branchOnly && focusPerson
    ? (!focusPerson.directReports && focusPerson.parentCode ? graph.people.get(focusPerson.parentCode) : focusPerson)
    : undefined
  const lines = branch ? [branch] : graph.roots.filter((p) => p.directReports > 0 || p.issue)
  const unassigned = branch ? [] : graph.roots.filter((p) => !p.directReports && !p.issue)
  const selected = picked ? graph.people.get(picked) : undefined
  const issueCount = [...graph.people.values()].filter((p) => p.issue).length

  useEffect(() => {
    const change = () => setFull(document.fullscreenElement === frame.current)
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])
  // Frame the reporting lines or the focused person once drawn: at once on arrival, gliding after that.
  useLayoutEffect(() => {
    const view = box.current
    if (!view || graph.people.size === 0) return
    // an unknown or gone focus (the page says so) falls back to the top of the first line, never the empty margin
    const focus = employeeCode && graph.people.has(employeeCode) ? employeeCode : null
    const code = focus ?? graph.roots.find((p) => p.directReports > 0 || p.issue)?.employeeCode
    const card = code ? frame.current?.querySelector<HTMLElement>(`[data-code="${CSS.escape(code)}"]`) : null
    if (!card) return
    const behavior: ScrollBehavior = revealed.current && !reducedMotion() ? 'smooth' : 'instant'
    revealed.current = true
    if (!view.contains(card)) { card.scrollIntoView({ block: 'center', behavior }); return }
    revealCard(view, card, Boolean(focus && focus !== branch?.employeeCode), behavior)
  }, [employeeCode, graph, focusRequest, branchOnly, branch, rowCapacity])
  // Keep the clicked control where it was after its team opened, closed or showed more (runs after every render).
  useLayoutEffect(() => {
    const view = box.current
    const was = anchor.current
    if (!view || !was) return
    anchor.current = null
    const element = view.querySelector(was.selector)
    if (element) {
      const now = element.getBoundingClientRect()
      view.scrollLeft += now.left - was.x
      view.scrollTop += now.top - was.y
    }
    const old = before.current
    before.current = null
    if (old && !reducedMotion()) glide(old, zoomNow.current)
  })
  useEffect(() => () => cancelAnimationFrame(frameId.current), [])
  useEffect(() => {
    const view = box.current
    const page = frame.current
    if (!view || !page) return
    const update = () => {
      setTop(Math.round(view.getBoundingClientRect().top + window.scrollY))
      // A card and both branch gutters occupy 248px at full detail.
      setRowCapacity(Math.floor((view.clientWidth - 24) / 248))
    }
    const observer = new ResizeObserver(update)
    for (const part of page.children) observer.observe(part)
    update()
    window.addEventListener('resize', update)
    return () => { observer.disconnect(); window.removeEventListener('resize', update) }
  }, [])

  // Zoom around a point of the chart's window (px, py), so what is under it stays put (a blank margin of a window on every
  // side, outside the zoomed tree - leaves room to place the chart anywhere at any zoom): the person's card under the
  // pointer (or else the drawn lines), held by where in it the pointer is - so it holds even when the far view reshapes
  // the cards. Never measured on the empty margin, which is a share of the window and does not grow with the zoom.
  const applyZoom = (z: number, px: number, py: number) => {
    const view = box.current
    const content = tree.current
    if (!view || !content) return
    const v = view.getBoundingClientRect()
    const [cx, cy] = [v.left + px, v.top + py]
    const under = document.elementFromPoint(cx, cy)?.closest('[data-code]')
    const held = under && content.contains(under) ? under : content.querySelector('.org-forest') ?? content
    const was = held.getBoundingClientRect()
    const fx = was.width ? (cx - was.left) / was.width : 0
    const fy = was.height ? (cy - was.top) / was.height : 0
    showZoom(content, z)
    zoomNow.current = z
    const now = held.getBoundingClientRect()
    view.scrollLeft += now.left + fx * now.width - cx
    view.scrollTop += now.top + fy * now.height - cy
  }
  // Glide to a zoom around a point (default: the middle of the window); `target` remembers where a run of wheel
  // notches is heading, so quick notches add up instead of restarting from wherever the glide had got to.
  const zoomTarget = useRef(1)
  const animateZoom = (target: number, options: { at?: [number, number]; ms?: number; after?: () => void } = {}) => {
    const view = box.current
    if (!view) return
    const to = clampZoom(target)
    zoomTarget.current = to
    const from = zoomNow.current
    const [px, py] = options.at ?? [view.clientWidth / 2, view.clientHeight / 2]
    cancelAnimationFrame(frameId.current)
    const start = performance.now()
    const step = (time: number) => {
      const t = reducedMotion() ? 1 : Math.min(1, (time - start) / (options.ms ?? MOTION_MS))
      applyZoom(from + (to - from) * ease(t), px, py)
      if (t < 1) frameId.current = requestAnimationFrame(step)
      else { frameId.current = 0; setZoom(to); options.after?.() }
    }
    frameId.current = requestAnimationFrame(step)
  }
  // The wheel over the chart (the user, 2026-12-10: zoom with the mouse or touchpad, at the pointer):
  // - a mouse wheel notch zooms in or out at the pointer with a short glide;
  // - a touchpad pinch (the browser sends it as Ctrl + wheel) zooms at the pointer, following the fingers;
  // - a touchpad two-finger scroll (small, smooth deltas) and Shift + wheel still move the chart.
  useEffect(() => {
    const view = box.current
    if (!view) return
    const wheel = (e: WheelEvent) => {
      if (!hasDesktopChart()) return
      const rect = view.getBoundingClientRect()
      const at: [number, number] = [e.clientX - rect.left, e.clientY - rect.top]
      if (e.ctrlKey) {
        e.preventDefault()
        cancelAnimationFrame(frameId.current)
        // not rounded: a pinch moves in steps far smaller than 1%
        const z = clampZoom(zoomNow.current * Math.exp(-e.deltaY * 0.01))
        zoomTarget.current = z
        applyZoom(z, at[0], at[1])
        setZoom(z)
        return
      }
      if (e.shiftKey || !isMouseWheel(e)) return
      e.preventDefault()
      const from = frameId.current ? zoomTarget.current : zoomNow.current
      animateZoom(from * (e.deltaY < 0 ? 1.15 : 1 / 1.15), { at, ms: 150 })
    }
    view.addEventListener('wheel', wheel, { passive: false })
    return () => view.removeEventListener('wheel', wheel)
  })

  // Measure each detail level that could fit, then animate once to the result.
  const fit = () => {
    const view = box.current
    const content = tree.current
    const forest = content?.querySelector('.org-forest')
    if (!view || !content || !forest) return
    const { scrollLeft, scrollTop } = view
    const width = view.clientWidth - 48
    const measure = (scale: number) => {
      showZoom(content, scale)
      return Math.min(scale, (width * scale) / forest.getBoundingClientRect().width)
    }
    let target = measure(1)
    if (target < FAR) target = measure(FAR - 0.01)
    if (target < OVERVIEW) target = measure(OVERVIEW - 0.01)
    showZoom(content, zoomNow.current)
    view.scrollTo({ left: scrollLeft, top: scrollTop, behavior: 'instant' })
    animateZoom(target, { after: () => centreChart(view, forest.getBoundingClientRect(), 24, reducedMotion() ? 'instant' : 'smooth') })
  }
  const keep = (selector: string) => {
    const element = box.current?.querySelector(selector)
    if (!element) return
    const rect = element.getBoundingClientRect()
    anchor.current = { selector, x: rect.left, y: rect.top }
    before.current = new Map([...(box.current?.querySelectorAll(NODES) ?? [])].map((node) => [node, placeOf(node)]))
  }
  const everyTeam = (next: Baseline) => {
    if (lines[0]) keep(`[data-code="${CSS.escape(lines[0].employeeCode)}"]`)
    setBaseline(next)
    setChoices(new Map())
  }
  const resetZoom = () => {
    cancelAnimationFrame(frameId.current)
    frameId.current = 0
    zoomNow.current = 1
    zoomTarget.current = 1
    if (tree.current) showZoom(tree.current, 1)
    setZoom(1)
  }
  const move = (code: string | null) => {
    resetZoom()
    setBranchOnly(true)
    setPicked(null)
    setBaseline('default')
    setChoices(new Map())
    // Search can select the person already in the URL, which does not retrigger the focus effect.
    if (code === employeeCode) setFocusRequest((request) => request + 1)
    else onMove(code)
  }
  const shared: Shared = {
    graph, path, focusCode: employeeCode, company, picked, onPick: setPicked, keep,
    rowCapacity: branch ? rowCapacity : 0,
    expandAll: baseline === 'all',
    isOpen: (person, depth) => choices.get(person.employeeCode) ?? (baseline === 'all' || (baseline === 'default' && (depth === 0 || path.has(person.employeeCode)))),
    toggle: (code, open) => {
      keep(`[data-toggle="${CSS.escape(code)}"]`)
      setChoices((current) => new Map(current).set(code, open))
    },
  }
  const pan = usePan()

  return (
    <div ref={frame} className={cn('flex min-w-0 flex-col gap-3', full && 'h-full overflow-auto bg-background p-3')}>
      {/* one row (the user, 2026-12-10): the page title and counts, the review note, the company highlight, search, tabs */}
      <section aria-label="Organisation chart tools" className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-1 items-baseline gap-3">
            {title}
          </div>
          {/* on a phone the title and tabs share the first line, the tools go under them */}
          <div className="flex w-full flex-wrap items-center gap-2 max-sm:order-1 sm:contents">
          {issueCount > 0 && <span role="status" title="Missing managers and reporting loops are labelled on the cards for HR review"
            className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-warning/15 px-3 text-xs text-warning-ink">
            <TriangleAlert aria-hidden className="size-3.5" />{issueCount} {issueCount === 1 ? 'needs' : 'need'} review
          </span>}
          {(query.isPending || graph.companies.length > 1) && <NativeSelect aria-label="Highlight a company (other companies fade but stay, to keep reporting lines)"
            title="Other companies fade but stay, to keep reporting lines" disabled={query.isPending} value={company} onChange={(e) => setCompany(e.target.value)}
            className="min-w-0 flex-1 basis-36 sm:w-48 sm:flex-none [&_select]:h-9 [&_select]:truncate [&_select]:rounded-full [&_select]:bg-card [&_select]:pl-3.5">
            <NativeSelectOption value="">{query.isPending ? 'Loading…' : 'All companies'}</NativeSelectOption>
            {graph.companies.map((c) => <NativeSelectOption key={c.code} value={c.code}>{c.code} · {c.name} ({graph.companyCounts.get(c.code) ?? 0})</NativeSelectOption>)}
          </NativeSelect>}
          <Jump people={graph.people} onPick={move} />
          {employeeCode && <Button variant="secondary" className="min-h-9" onClick={() => move(null)}>Clear focus</Button>}
          </div>
          {tabs}
        </div>
        <FormError error={query.error} />
        {query.isError && <Button variant="secondary" onClick={() => void query.refetch()}>Try again</Button>}
        {query.data && employeeCode && !graph.people.has(employeeCode) && <p role="alert" className="text-sm text-negative-ink">This employee is no longer available in the current chart. Choose someone else or show the whole group.</p>}
        {query.data && graph.people.size > 0 && (
          <div className="org-compass">
            <div className="min-w-0">
              <h2>{branch ? branch.name : 'Whole group'}</h2>
              <p>{branch ? `${branch.directReports} direct · ${branch.totalReports} in reporting line` : `${graph.people.size.toLocaleString('en-IN')} people · ${graph.companies.length} ${graph.companies.length === 1 ? 'company' : 'companies'} · ${lines.length} reporting ${lines.length === 1 ? 'line' : 'lines'}`}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {self && <button type="button" onClick={() => { setCompany(''); move(self.employeeCode) }}>Find me</button>}
              {branch?.parentCode && graph.people.has(branch.parentCode) && (
                <button type="button" onClick={() => move(branch.parentCode)}>Go to manager</button>
              )}
              {focusPerson && <button type="button" onClick={() => {
                resetZoom()
                setChoices(new Map())
                setBaseline('default')
                setPicked(null)
                setBranchOnly(!branchOnly)
              }}>{branchOnly ? 'See in whole group' : 'Focus on team'}</button>}
            </div>
          </div>
        )}
      </section>

      <div className={cn('relative flex min-w-0 flex-col', full && 'min-h-0 flex-1')}>
        {chain.length > 1 && <nav ref={(element) => { if (element) element.scrollLeft = element.scrollWidth }} aria-label="Reporting path" className="flex items-center gap-1 overflow-x-auto px-1 pb-2 text-xs">
          {chain.map((code, index) => {
            const person = graph.people.get(code)!
            const last = index === chain.length - 1
            return <Fragment key={code}>
              {index > 0 && <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
              {last
                ? <span aria-current="true" className="shrink-0 rounded-full bg-gold-soft px-2.5 py-1 font-medium">{person.name}</span>
                : <button type="button" onClick={() => move(code)} className="min-h-8 shrink-0 rounded-full px-2.5 text-muted-foreground hover:bg-surface-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">{person.name}</button>}
            </Fragment>
          })}
        </nav>}
        <div ref={box} role="region" aria-label="Group reporting chart" tabIndex={0} data-panning={pan.active}
          onPointerDown={pan.down} onPointerMove={pan.move} onPointerUp={pan.up} onPointerCancel={pan.up}
          style={full ? undefined : { height: `max(28rem, calc(100svh - ${top}px - 12px))` }}
          className={cn('org-canvas min-w-0 overflow-auto select-none rounded-3xl', full && 'min-h-0 flex-1',
            query.data && graph.people.size > 0 && lines.length === 0 && 'hidden')}>
          {query.isPending ? <OrgChartSkeleton className="p-4 sm:px-6 sm:pt-7" label="Loading the group organisation chart" /> : query.data && (
            // the blank margin (a window wide on each side, a window tall above and below) sits OUTSIDE the zoomed tree, so
            // it never shrinks with the zoom: there is always room to keep the point under the pointer where it was
            <div className={cn('w-max min-w-full', lines.length > 0 && 'sm:px-[100%] sm:py-[100svh]')}>
            <div ref={(element) => { tree.current = element; if (element) showZoom(element, zoomNow.current) }}
              className="org-tree w-max min-w-full p-4 pb-20 sm:p-0">
              {graph.people.size === 0 && <p className="py-6 text-sm text-muted-foreground">No current employees to show.</p>}
              {lines.length > 0 && <ul key={employeeCode ?? 'group'} aria-label="Reporting lines" className="org-forest">
                {lines.map((p) => <li key={p.employeeCode} className="org-root">
                  <span className="org-root-label">{p.issue ? 'Needs HR review' : branch ? 'Team view' : 'Top of reporting line'}</span>
                  <Node person={p} depth={0} s={shared} />
                </li>)}
              </ul>}
            </div>
            </div>
          )}
        </div>
        {lines.length > 0 && <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
          <div role="toolbar" aria-label="Chart view" className="org-tools pointer-events-auto flex items-center gap-0.5 rounded-full p-1 text-xs">
            {/* zoom and fit are for the drawn tree; a phone's indented list keeps only expand, collapse and full screen */}
            <div className="hidden items-center gap-0.5 sm:flex">
            <ToolButton label="Zoom out" disabled={zoom <= ZOOM_MIN} onClick={() => animateZoom(zoom / 1.2)}><Minus /></ToolButton>
            <button type="button" aria-label={`${zoom < OVERVIEW ? 'Overview, ' : ''}${Math.round(zoom * 100)}% zoom. Reset zoom to 100%`}
              title="Reset zoom and centre the chart" onClick={() => animateZoom(1, { after: () => {
              const view = box.current
              const code = chain.at(-1) ?? lines[0]?.employeeCode
              const card = code ? view?.querySelector(`[data-code="${CSS.escape(code)}"]`) : null
              if (view && card) revealCard(view, card, chain.length > 0)
            } })} className="min-h-9 w-12 rounded-full text-center tabular-nums hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring">{Math.round(zoom * 100)}%</button>
            <ToolButton label="Zoom in" disabled={zoom >= ZOOM_MAX} onClick={() => animateZoom(zoom * 1.2)}><Plus /></ToolButton>
            <ToolButton label="Fit width" onClick={fit}><ScanSearch /></ToolButton>
            <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />
            </div>
            <ToolButton label="Expand every team" onClick={() => everyTeam('all')}><ChevronsUpDown /></ToolButton>
            <ToolButton label="Collapse to the top of each line" onClick={() => everyTeam('none')}><ChevronsDownUp /></ToolButton>
            {document.fullscreenEnabled && <ToolButton label={full ? 'Leave full screen' : 'Full screen'} onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen()
              else void frame.current?.requestFullscreen?.()
            }}>{full ? <Minimize2 /> : <Expand />}</ToolButton>}
          </div>
        </div>}
        {selected && <div key={selected.employeeCode} className="org-panel absolute inset-x-2 bottom-2 z-20 max-h-[min(75%,32rem)] overflow-y-auto overscroll-contain rounded-[24px] bg-card shadow-float sm:inset-x-auto sm:top-3 sm:right-3 sm:bottom-auto sm:max-h-[calc(100%-1.5rem)] sm:w-[clamp(18rem,36%,26rem)] [&_header]:pr-10"
          onKeyDown={(e) => { if (e.key === 'Escape') setPicked(null) }}>
          <Button variant="ghost" size="icon-lg" aria-label="Close colleague details" className="absolute top-3 right-3 z-10 bg-card" onClick={() => setPicked(null)}><X /></Button>
          <ColleagueCard c={selected} onPick={move} onChart={selected.directReports ? (code) => { move(code); setChoices(new Map([[code, true]])) } : undefined} />
        </div>}
      </div>

      {unassigned.length > 0 && <details key={`unassigned-${employeeCode}`} open={lines.length === 0 || (employeeCode !== null && unassigned.some((p) => p.employeeCode === employeeCode))} className="surface-card px-3 sm:px-4">
        <summary className="min-h-12 cursor-pointer py-3 text-sm font-medium">No reporting manager · {unassigned.length}</summary>
        <p className="mb-3 max-w-xl text-xs text-muted-foreground">These people have no manager or direct reports recorded. No place in the hierarchy is assumed.</p>
        <ul className="grid gap-2 pb-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,16rem),1fr))]">
          {unassigned.map((p) => <li key={p.employeeCode}><PersonCard person={p} s={shared} wide /></li>)}
        </ul>
      </details>}
    </div>
  )
}

// One person and, when open, their team: those with a team of their own in a row, the others hanging in two columns.
function Node({ person, depth, s }: { person: ChartPerson; depth: number; s: Shared }) {
  const [shown, setShown] = useState(INITIAL_REPORTS)
  const reports = s.graph.children.get(person.employeeCode) ?? []
  const open = reports.length > 0 && s.isOpen(person, depth)
  // Always include the focused descendant even if it falls beyond this team's visible batch.
  const limit = s.expandAll ? Math.max(shown, BATCH) : shown
  const visible = reports.filter((p, index) => index < limit || s.path.has(p.employeeCode))
  const managers = visible.filter((p) => s.graph.children.has(p.employeeCode))
  const leaves = visible.filter((p) => !s.graph.children.has(p.employeeCode))
  const hang = leaves.length >= LEAF_COLUMNS_FROM && (depth !== 0 || visible.length > s.rowCapacity)
  const blocks: ChartPerson[][] = []
  for (let i = 0; i < leaves.length; i += LEAF_BLOCK) blocks.push(leaves.slice(i, i + LEAF_BLOCK))
  const label = `${person.name}'s direct reports`
  const remaining = reports.length - visible.length
  return <>
    <PersonCard person={person} s={s} />
    {reports.length > 0 && <>
      <span aria-hidden className="org-stem" />
      <button type="button" data-toggle={person.employeeCode} aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${person.name}'s team`} onClick={() => s.toggle(person.employeeCode, !open)}
        className={cn('org-toggle relative z-[1] mt-1 flex h-7 items-center gap-1 rounded-full px-2.5 text-xs tabular-nums before:absolute before:-inset-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:mt-0',
          open ? 'bg-card text-foreground shadow-card hover:bg-surface-2' : 'crextio-dark-pill hover:opacity-90')}>
        <ChevronRight aria-hidden className={cn('size-3.5 transition-transform duration-150 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none', open && 'rotate-90')} />
        <span className="org-toggle-text">{reports.length} direct{person.totalReports > reports.length && <span className="org-toggle-line"> · {person.totalReports} in line</span>}</span>
      </button>
      {open && (hang && managers.length === 0 && blocks.length === 1
        ? <ul aria-label={label} className="org-leaves">{leaves.map((p) => <Leaf key={p.employeeCode} person={p} s={s} />)}</ul>
        : <ul aria-label={label} className="org-children">
          {(hang ? managers : visible).map((p) => <li key={p.employeeCode} className="org-branch"><Node person={p} depth={depth + 1} s={s} /></li>)}
          {hang && blocks.map((block, i) => <li key={block[0]!.employeeCode} className="org-branch org-group">
            <ul aria-label={`${person.name}'s team members without a team${blocks.length > 1 ? `, part ${i + 1} of ${blocks.length}` : ''}`} className="org-leaves">
              {block.map((p) => <Leaf key={p.employeeCode} person={p} s={s} />)}
            </ul>
          </li>)}
        </ul>)}
      {open && remaining > 0 && <Button variant="secondary" className="org-more min-h-9 rounded-full" aria-label={`Show more direct reports for ${person.name} (${remaining} remaining)`} onClick={() => { s.keep(`[data-toggle="${CSS.escape(person.employeeCode)}"]`); setShown(limit + BATCH) }}>
        <Plus aria-hidden className="size-3.5" /><span className="org-more-text">Show more · {remaining} left</span>
      </Button>}
    </>}
  </>
}

function Leaf({ person, s }: { person: ChartPerson; s: Shared }) {
  return <li className="org-leaf"><PersonCard person={person} s={s} /></li>
}

function PersonCard({ person: p, s, wide = false }: { person: ChartPerson; s: Shared; wide?: boolean }) {
  const focus = s.focusCode === p.employeeCode
  // a company highlight only fades the others; gold stays the focused person's, and the focused or opened card never fades
  const faded = s.company !== '' && s.company !== p.company.code && !focus && s.picked !== p.employeeCode
  const team = s.graph.children.has(p.employeeCode)
  const issue = p.issue === 'REPORTING_LOOP' ? 'Loop' : p.issue === 'MANAGER_UNAVAILABLE' ? 'Manager missing' : null
  const issueText = p.issue === 'REPORTING_LOOP' ? 'Reporting loop — HR review needed'
    : p.issue === 'MANAGER_UNAVAILABLE' ? `Manager unavailable${p.reportingManager ? ` · ${p.reportingManager.name}` : ''} — HR review needed` : undefined
  return <button type="button" data-code={p.employeeCode} data-interactive="true" data-in-path={s.path.has(p.employeeCode)} data-active={focus} data-issue={p.issue !== null}
    aria-label={`${p.name}, ${p.designation ?? 'designation not recorded'}, ${p.company.code}${issueText ? `, ${issueText}` : ''}`}
    aria-current={focus ? 'true' : undefined} onClick={() => s.onPick(p.employeeCode)}
    title={p.name}
    className={cn('org-card crextio-glass-card relative flex items-center gap-2.5 px-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
      wide && 'w-full', faded && 'opacity-55', s.picked === p.employeeCode && 'outline-2 outline-offset-2 outline-ring')}>
    <span aria-hidden className={cn('org-card-avatar grid size-11 shrink-0 place-items-center rounded-full text-sm font-semibold',
      focus ? 'bg-gold text-gold-foreground' : team ? 'crextio-dark-pill' : 'bg-surface-2 text-foreground')}>{initialsOf(p.name)}</span>
    <span className="org-card-copy min-w-0 flex-1">
      <span title={p.name} className="org-card-name block truncate text-[15px] leading-5 font-medium">{p.name}</span>
      <span title={p.designation ?? undefined} className="org-card-detail block truncate text-[13px] leading-[18px] text-muted-foreground">{p.designation ?? 'Designation not recorded'}</span>
      <span className="org-card-detail mt-1 flex items-center gap-1.5 text-xs leading-4">
        <span title={p.company.name} className="shrink-0 rounded-full bg-surface-2 px-2 py-px font-medium">{p.company.code}</span>
        {issue
          ? <span title={issueText} className="flex min-w-0 items-center gap-1 text-warning-ink"><TriangleAlert aria-hidden className="size-3 shrink-0" /><span className="truncate">{issue}</span></span>
          : <span className="truncate text-muted-foreground tabular-nums">{p.employeeCode}</span>}
      </span>
    </span>
  </button>
}

function ToolButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
    className="grid size-9 place-items-center rounded-full hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 [&_svg]:size-4">{children}</button>
}

// Drag the empty canvas with a mouse to move around a wide chart; touch keeps the browser's own scrolling.
function usePan() {
  const start = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const [active, setActive] = useState(false)
  return {
    active,
    down: (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || (e.target as HTMLElement).closest('button, a, input, select, summary')) return
      e.preventDefault() // a drag moves the chart; it never selects the names under it
      const view = e.currentTarget
      start.current = { x: e.clientX, y: e.clientY, left: view.scrollLeft, top: view.scrollTop }
      view.setPointerCapture(e.pointerId)
      setActive(true)
    },
    move: (e: React.PointerEvent<HTMLDivElement>) => {
      const view = e.currentTarget
      if (!start.current) return
      view.scrollLeft = start.current.left - (e.clientX - start.current.x)
      view.scrollTop = start.current.top - (e.clientY - start.current.y)
    },
    up: () => { start.current = null; setActive(false) },
  }
}

function Jump({ people, onPick }: { people: Map<string, ChartPerson>; onPick: (code: string) => void }) {
  const [text, setText] = useState('')
  const search = useDeferredValue(text.trim().toLocaleLowerCase())
  const matches = search.length >= 2 ? [...people.values()].filter((p) => `${p.name} ${p.employeeCode} ${p.company.code}`.toLocaleLowerCase().includes(search)) : []
  return <div className="relative min-w-0 flex-1 basis-36 sm:w-56 sm:flex-none" onKeyDown={(e) => { if (e.key === 'Escape') setText('') }}>
    <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
    <Input aria-label="Find someone in the chart by name or employee code" placeholder="Name or code" className="h-9 rounded-full pl-9" value={text} onChange={(e) => setText(e.target.value)} />
    {search.length >= 2 && <ul aria-label="People matching search" className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-xl bg-popover p-1 shadow-card">
      {matches.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">Nobody found</li>}
      {matches.slice(0, 8).map((p) => <li key={p.employeeCode}><button type="button" onClick={() => { onPick(p.employeeCode); setText('') }} className="min-h-12 w-full rounded-lg px-3 py-2 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring">
        <span className="block text-sm">{p.name}</span>
        <span className="block text-xs text-muted-foreground">{p.company.code} · {p.employeeCode} · {p.designation ?? 'Designation not recorded'}</span>
      </button></li>)}
      {matches.length > 8 && <li className="px-3 py-2 text-xs text-muted-foreground">{matches.length} matches. Keep typing to narrow the search.</li>}
    </ul>}
  </div>
}

// The CSS timing function cubic-bezier(x1, y1, x2, y2) as a function of progress 0..1, for animations driven by script.
function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (t: number, p1: number, p2: number) => ((1 - 3 * p2 + 3 * p1) * t + (3 * p2 - 6 * p1)) * t * t + 3 * p1 * t
  const slope = (t: number, p1: number, p2: number) => 3 * (1 - 3 * p2 + 3 * p1) * t * t + 2 * (3 * p2 - 6 * p1) * t + 3 * p1
  return (x: number) => {
    if (x <= 0 || x >= 1) return Math.min(1, Math.max(0, x))
    let t = x
    for (let i = 0; i < 8; i++) {
      const d = slope(t, x1, x2)
      if (Math.abs(d) < 1e-6) break
      t -= (at(t, x1, x2) - x) / d
    }
    return at(t, y1, y2)
  }
}

function revealCard(view: HTMLElement, card: Element, focused: boolean, behavior: ScrollBehavior = 'instant') {
  const forest = !focused && hasDesktopChart() ? card.closest('.org-forest')?.getBoundingClientRect() : undefined
  if (forest && forest.width <= view.clientWidth) {
    centreChart(view, forest, 24, behavior)
    return
  }
  const c = card.getBoundingClientRect()
  const offset = focused ? (view.clientHeight / 3 - c.height / 2) : 54
  centreChart(view, c, offset, behavior)
}

function centreChart(view: HTMLElement, bounds: DOMRect, topOffset: number, behavior: ScrollBehavior) {
  const v = view.getBoundingClientRect()
  view.scrollTo({
    left: view.scrollLeft + bounds.left + (bounds.width - v.width) / 2 - v.left,
    top: view.scrollTop + bounds.top - v.top - topOffset,
    behavior,
  })
}

// CSS applies zoom and reduced detail levels on the desktop tree only.
function showZoom(element: HTMLElement, z: number) {
  element.style.setProperty('--org-zoom', String(z))
  element.dataset.detail = z < OVERVIEW ? 'overview' : z < FAR ? 'compact' : 'full'
}

const NODES = '.org-root, .org-branch, .org-leaf'

// Where a node is: its own card (the team block around it changes size as the team opens), or a group's own box.
function placeOf(node: Element) {
  return (node.querySelector(':scope > [data-code]') ?? node).getBoundingClientRect()
}

// Slide each node (with the lines it draws) from where it was on screen to where the new layout put it: the 300ms of the
// design's motion. A node moves only by its own change; its parent's move already carries it (the transforms nest).
function glide(old: Map<Element, DOMRect>, zoom: number) {
  const moved = new Map<Element, { x: number; y: number }>()
  for (const [node, was] of old) {
    if (!node.isConnected || was.width === 0) continue // gone, or a phone's flattened group (display: contents)
    const now = placeOf(node)
    moved.set(node, { x: (was.left - now.left) / zoom, y: (was.top - now.top) / zoom })
  }
  for (const [node, by] of moved) {
    let parent = node.parentElement?.closest(NODES) ?? null
    while (parent && !moved.has(parent)) parent = parent.parentElement?.closest(NODES) ?? null
    const carried = parent ? moved.get(parent)! : { x: 0, y: 0 }
    const x = by.x - carried.x
    const y = by.y - carried.y
    if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) continue
    node.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: MOTION_MS, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' })
  }
}

// A mouse wheel turns in whole notches: lines (Firefox) or steps of 120 in the browser's legacy wheelDelta (Chrome, Edge,
// whatever the display scaling). A touchpad scrolls in small smooth steps - that keeps moving the chart.
function isMouseWheel(e: WheelEvent) {
  if (e.deltaMode !== 0) return true
  const legacy = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY
  return e.deltaX === 0 && !!legacy && legacy % 120 === 0
}
