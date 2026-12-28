import './onboarding.css'
import { ExportButton } from '@/components/ExportButton'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, CalendarClock, FileSignature, PhoneCall, Plus, Search, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { CandidatesTableSkeleton } from '@/components/skeletons/onboarding/CandidatesTableSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn, errorMessage, formatDate, relativeDay } from '@/lib/utils'
import { CandidateAvatar } from './components/CandidatePhoto'
import { type CandidateRow, type CandidateStatus, CLOSED_STATUSES, candidateCode, candidateNextStep, fullName, hiringState, hiringStatus, JOINING_TYPE, progressOf, statusLabel, STATUS_TONE } from './components/labels'
import { OfferDialog } from './components/OfferDialog'
import { EmptyState } from '@/components/EmptyState'
import { Pill } from '@/components/Pill'

// The stages of the strip on top - each one also filters the table (click again for everyone). `tone` draws its bar.
const STAGES: { key: string; label: string; statuses: CandidateStatus[]; tone: string }[] = [
  { key: 'draft', label: 'Draft', statuses: ['DRAFT'], tone: 'border border-foreground/25 text-foreground' },
  // a letter is out - the Letter of Intent or the full offer - and the candidate has not answered it yet
  { key: 'offered', label: 'LOI / offer sent', statuses: ['OFFERED'], tone: 'bg-gold text-gold-foreground' },
  // the candidate accepted the Letter of Intent and HR has not yet sent the offer letter or, skipping it, the joining
  // form (the user, 2026-12-24 - a stage of its own; it was counted in "LOI / offer sent"). Sending either one ends it:
  // the offer makes the candidate OFFERED again, the joining form ACCEPTED
  { key: 'loiaccepted', label: 'LOI accepted', statuses: ['LOI_ACCEPTED'], tone: 'border border-gold bg-gold-soft text-foreground' },
  { key: 'prejoining', label: 'Pre-joining', statuses: ['ACCEPTED'], tone: 'bg-hero text-hero-foreground' },
  { key: 'joined', label: 'Joined', statuses: ['JOINED'], tone: 'bg-positive text-white' },
  { key: 'closed', label: 'Did not join', statuses: CLOSED_STATUSES, tone: 'u-hatch border border-foreground/10 text-foreground' },
]

const DAY = 24 * 60 * 60 * 1000
const OPEN: CandidateStatus[] = ['DRAFT', 'OFFERED', 'LOI_ACCEPTED', 'ACCEPTED']

// Onboarding: offer -> acceptance -> pre-joining. The stage strip (filters the table), the numbers that need action,
// and the candidate table; a candidate opens on its own page (CandidatePage).
export function OnboardingPage() {
  const candidates = useQuery(orpc.candidates.list.queryOptions())
  const pendingLois = useQuery(orpc.candidates.recruitment.pendingLois.queryOptions())
  const [params, setParams] = useSearchParams()
  const filter = params.get('stage')
  const location = useLocation()
  const [search, setSearch] = useState<string>(() => location.state?.candidateSearch ?? '')
  const approval = params.get('approval')
  const approvalFilter = approval === 'attention' || approval === 'review' || approval === 'ready' ? approval : null
  function selectFilter(key: 'stage' | 'approval' | 'joining', value: string | null) {
    const next = new URLSearchParams(params)
    if (key === 'joining') {
      next.delete('stage')
      next.delete('approval')
    } else {
      next.delete('joining')
      // the internal approval is read only on a draft and after an accepted LOI (hiringState) - no other stage has any
      if (key === 'stage' && value && value !== 'draft' && value !== 'loiaccepted') next.delete('approval')
    }
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const initialPositionId = Number(params.get('approvedPosition')) || undefined
  const [creating, setCreating] = useState(!!initialPositionId)
  const navigate = useNavigate()
  const open = (id: number) => void navigate(`/manage/onboarding/${id}`, { state: { candidateList: { filters: params.toString(), search } } })
  const canChange = useAccess().can('ONBOARDING', 'WRITE')

  const rows = candidates.data ?? []
  const stage = STAGES.find((s) => s.key === filter)
  const statuses = stage?.statuses
  const inStage = statuses ? rows.filter((r) => statuses.includes(r.status)) : rows
  const words = search.trim().toLowerCase()
  const [now] = useState(() => Date.parse(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}T00:00:00Z`))
  // null while the list loads (a bar where the number goes)
  const count = (fn: (r: CandidateRow) => boolean) => (candidates.data ? rows.filter(fn).length : null)
  const stageCounts = STAGES.map((s) => count((r) => s.statuses.includes(r.status)))

  const actions = [
    { key: 'soon', label: 'Joining in 7 days', icon: CalendarClock, matches: (r: CandidateRow) => r.proposedJoiningDate.getTime() >= now && r.proposedJoiningDate.getTime() < now + 7 * DAY },
    { key: 'overdue', label: 'Joining overdue', icon: CalendarClock, matches: (r: CandidateRow) => r.proposedJoiningDate.getTime() < now },
    { key: 'forms', label: 'Joining forms pending', icon: FileSignature, matches: (r: CandidateRow) => !r.joiningFormSubmittedAt },
    { key: 'unconfirmed', label: 'Joining not confirmed', icon: PhoneCall, matches: (r: CandidateRow) => !r.joiningConfirmedAt },
  ]
  const prejoining = rows.filter(r => r.status === 'ACCEPTED')
  const joining = !stage && !approvalFilter ? actions.find(a => a.key === params.get('joining')) : undefined
  const filtered = joining ? prejoining.filter(joining.matches)
    : approvalFilter ? inStage.filter(r => hiringState(r) === approvalFilter) : inStage
  const shown = words ? filtered.filter(r => {
    const { owner, action } = candidateNextStep(r)
    return [candidateCode(r.id), String(r.id), fullName(r), r.mobile, r.designation.name, r.company.name, r.company.code, r.plant.name, r.loiNumber,
      r.offerNumber, statusLabel(r), hiringState(r) && hiringStatus(r), owner, action, r.hiringApproval?.heldReason,
      r.createdBy?.name, r.approvedPosition?.createdBy?.name, r.approvedPosition?.title]
      .join(' ').toLowerCase().includes(words)
  }) : filtered

  return (
    <div className="candidate-list space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Onboarding</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" nativeButton={false} render={<Link to="/manage/approved-vacancies" />}>Approved vacancies</Button>
          {/* HR's own sheet of the LOIs waiting with the viewer - the HR Head, then the CEO those reviews name (2026-12-28) */}
          {!!pendingLois.data?.count && (
            <ExportButton
              label={`LOI pending (${pendingLois.data.count})`}
              load={() => client.candidates.recruitment.exportPendingLois()}
              title="Export the LOIs approved by the HOD and pending with the HR Head or CEO"
            />
          )}
          {/* The report follows the selected stage. */}
          <ExportButton
            load={() => client.candidates.export({ statuses: statuses ?? undefined, ids: shown.map(r => r.id) })}
            disabled={!shown.length || shown.length > 10_000 || candidates.isFetching}
            title={shown.length > 10_000 ? 'Narrow the filters to 10,000 candidates or fewer' : 'Export candidates matching the current filters and search'}
          />
          {canChange ? (
            <Button variant="gold" onClick={() => setCreating(true)}>
              <Plus /> New candidate
            </Button>
          ) : (
            <span className="rounded-full bg-card px-4 py-2 text-sm text-muted-foreground shadow-card">View only</span>
          )}
        </div>
      </header>

      {/* Six stages and the four joining figures share a line only where both fit (xl); below it the stages get the full width. */}
      <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:gap-10">
        {/* Equal-width stages keep every label readable, including stages with no candidates - and never narrower than
            its own label (from sm, where a label stays on one line), so six still read on a small laptop. */}
        <div role="group" aria-label="Candidates by stage" className="grid min-w-0 flex-1 grid-cols-3 gap-2 sm:grid-cols-[repeat(6,minmax(max-content,1fr))] sm:gap-1.5">
          {STAGES.map((s, index) => {
            const n = stageCounts[index]
            const selected = filter === s.key
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={selected}
                title={selected ? 'Show every stage' : `Show only: ${s.label}`}
                onClick={() => selectFilter('stage', selected ? null : s.key)}
                // the bar sits at the foot, so a label that wraps on a narrow phone never pushes its bar out of line
                className="group flex min-w-0 flex-col justify-end text-left"
              >
                <span className={cn('block px-1 pb-1.5 text-xs sm:whitespace-nowrap', selected ? 'font-medium text-foreground' : 'text-muted-foreground group-hover:text-foreground')}>
                  {s.label}
                </span>
                <span
                  className={cn(
                    'flex h-10 items-center rounded-full px-3 text-sm font-medium tabular-nums transition sm:px-4',
                    s.tone,
                    stage && !selected && 'opacity-40 group-hover:opacity-70',
                    selected && 'ring-2 ring-foreground ring-offset-2 ring-offset-background',
                  )}
                >
                  {n === null ? <Skeleton className="h-3.5 w-5 rounded-full bg-current/15" /> : n}
                </span>
              </button>
            )
          })}
        </div>

        <div role="group" aria-label="Joining filters" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {actions.map(({ key, label, icon: Icon, matches }) => (
            <button key={key} type="button" aria-pressed={joining?.key === key}
              onClick={() => selectFilter('joining', joining?.key === key ? null : key)}
              className="flex items-center gap-2 rounded-xl bg-card px-3 py-2 text-left text-xs hover:bg-gold-soft aria-pressed:bg-hero aria-pressed:text-hero-foreground xl:max-w-36">
              <Icon className="size-4 shrink-0" aria-hidden />
              <span className="flex-1">{label}</span>
              <span className="text-lg font-medium tabular-nums">{candidates.data ? prejoining.filter(matches).length : <Skeleton className="h-5 w-4" />}</span>
            </button>
          ))}
        </div>
      </div>

      <div role="group" aria-label="Internal hiring approval" className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-medium text-muted-foreground">Internal approval</span>
        {([['attention', 'Needs attention'], ['review', 'In review'], ['ready', 'Approved']] as const).map(([value, label]) => (
          <Button key={value} variant={approvalFilter === value ? 'default' : 'secondary'} size="sm" className="rounded-full" aria-pressed={approvalFilter === value} onClick={() => selectFilter('approval', approvalFilter === value ? null : value)}>
            {label} {candidates.isPending ? <Skeleton className="h-3 w-4" /> : <span className="tabular-nums">{inStage.filter(r => hiringState(r) === value).length}</span>}
          </Button>
        ))}
        {approvalFilter && <Button variant="ghost" size="sm" className="rounded-full" onClick={() => selectFilter('approval', null)}>Clear approval filter <X aria-hidden /></Button>}
      </div>

      <section className="space-y-3 surface-card p-4 shadow-card sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-light tracking-tight">Candidates</h2>
            {candidates.data && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">{shown.length}</span>}
            {joining && <Button size="sm" onClick={() => selectFilter('joining', null)}>{joining.label}<X aria-hidden /><span className="sr-only">Clear joining filter</span></Button>}
            {stage && (
              <button
                type="button"
                onClick={() => selectFilter('stage', null)}
                className="flex items-center gap-1 rounded-full bg-hero py-1 pr-2 pl-3 text-xs font-medium text-hero-foreground"
              >
                {stage.label}
                <X className="size-3.5" />
                <span className="sr-only">- show every stage</span>
              </button>
            )}
          </div>
          <div className="relative w-full sm:w-64">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Find a candidate"
              placeholder="Name, ID, company, phone or task"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 rounded-full pr-9 pl-9"
            />
            {search && <button type="button" aria-label="Clear search" className="absolute inset-y-0 right-0 grid w-9 place-items-center" onClick={() => setSearch('')}><X className="size-4" /></button>}
          </div>
        </div>

        {candidates.isPending ? (
          <CandidatesTableSkeleton label="Loading candidates" />
        ) : candidates.error ? (
          <p className="py-10 text-center text-sm text-negative-ink">{errorMessage(candidates.error)}</p>
        ) : shown.length === 0 ? (
          <EmptyState
            className="py-8"
            title={words ? 'No candidate matches' : 'No candidates here yet'}
            hint={words ? 'Check the spelling, or clear the search.' : joining ? 'Clear the joining filter to see all candidates.' : approvalFilter ? 'Clear the approval filter or choose another lifecycle stage.' : stage ? 'No candidate is at this stage - click it again to see everyone.' : canChange ? 'Start with “New candidate”.' : 'No candidates are available in your view.'}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="hidden w-24 sm:table-cell">ID</TableHead>
                <TableHead>Candidate<span className="sm:hidden"> &amp; next step</span></TableHead>
                <TableHead className="hidden md:table-cell">Position</TableHead>
                <TableHead className="hidden sm:table-cell">Joining date</TableHead>
                <TableHead className="hidden lg:table-cell">Progress</TableHead>
                <TableHead className="hidden sm:table-cell">Status &amp; next step</TableHead>
                <TableHead className="hidden w-12 sm:table-cell">
                  <span className="sr-only">Open</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => {
                const name = fullName(r)
                const progress = progressOf(r)
                const closed = CLOSED_STATUSES.includes(r.status)
                const state = hiringState(r)
                const { owner, action } = candidateNextStep(r)
                return (
                  <TableRow key={r.id} className="group cursor-pointer max-sm:grid" onClick={() => open(r.id)}>
                    <TableCell className="hidden font-mono text-xs whitespace-nowrap text-muted-foreground sm:table-cell">
                      {candidateCode(r.id)}
                    </TableCell>
                    <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                      <div className="flex items-center gap-3">
                        <CandidateAvatar candidateId={r.id} visible={r.seesPhoto && !!r.photo} name={name} className="size-9 rounded-full text-xs"
                          fallbackClassName={r.status === 'ACCEPTED' ? 'bg-hero text-hero-foreground' : 'bg-gold-soft text-foreground'} />
                        <div className="min-w-0">
                          <button type="button" className="min-h-9 text-left font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring" onClick={e => { e.stopPropagation(); open(r.id) }}>{name}</button>
                          <p className="text-xs text-muted-foreground"><span className="sm:hidden">{candidateCode(r.id)} · </span>{r.mobile}</p>
                          <p className="text-xs text-muted-foreground">Details by {r.createdBy?.name ?? '—'} · {r.approvedPosition ? `Vacancy by ${r.approvedPosition.createdBy?.name ?? '—'}` : 'No approved vacancy'}</p>
                          {/* narrow screens: the columns that are hidden */}
                          <p className="text-xs text-muted-foreground md:hidden">
                            {r.designation.name}
                            <span className="sm:hidden"> · {r.company.code}</span>
                            <span className="block sm:hidden">Joining {formatDate(r.proposedJoiningDate)}</span>
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden whitespace-normal [overflow-wrap:anywhere] md:table-cell">
                      <p>{r.designation.name}</p>
                      <p className="text-xs text-muted-foreground">{[r.company.code, r.workLocation?.name, JOINING_TYPE[r.joiningType]].filter(Boolean).join(' · ')}</p>
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap sm:table-cell">
                      <p>{formatDate(r.proposedJoiningDate)}</p>
                      {OPEN.includes(r.status) && <p className="text-xs text-muted-foreground">{relativeDay(r.proposedJoiningDate.getTime(), now)}</p>}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <div className="w-40" title={`${progress.done} of ${progress.steps.length} steps done`}>
                        <div className="flex gap-1">
                          {progress.steps.map((step, i) => (
                            <span
                              key={step}
                              className={cn(
                                'h-1.5 flex-1 rounded-full',
                                i < progress.done ? (closed ? 'bg-muted-foreground/40' : 'bg-hero') : i === progress.done && !closed ? 'bg-gold' : 'bg-surface-2',
                              )}
                            />
                          ))}
                        </div>
                        <p className="mt-1.5 text-xs text-muted-foreground">{progress.done} of {progress.steps.length} steps done</p>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-normal [overflow-wrap:anywhere] max-sm:pt-0 sm:w-1/3">
                      <Pill tone={state === 'attention' ? 'warning' : state === 'ready' ? 'positive' : STATUS_TONE[r.status]}>
                        {state === 'review' ? 'In review' : state ? hiringStatus(r) : statusLabel(r)}
                      </Pill>
                      <p className="mt-1 text-xs">{owner && <strong className="font-semibold">{owner} · </strong>}{action}</p>
                      {state === 'attention' && r.hiringApproval?.heldReason && <p className="mt-1 text-xs text-muted-foreground">{r.hiringApproval.heldReason}</p>}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <span
                        aria-hidden
                        className="grid size-8 place-items-center rounded-full border border-border text-muted-foreground transition-colors group-hover:border-hero group-hover:bg-hero group-hover:text-hero-foreground"
                      >
                        <ArrowUpRight className="size-4" />
                      </span>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </section>

      <OfferDialog open={creating} onOpenChange={value=>{setCreating(value);if(!value&&initialPositionId)setParams({}, {replace:true})}} initialPositionId={initialPositionId} onCreated={open} />
    </div>
  )
}
