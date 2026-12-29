import './onboarding.css'
import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowUpRight, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Pill } from '@/components/Pill'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { ApprovedPositionsSkeleton } from '@/components/skeletons/onboarding/ApprovedPositionsSkeleton'
import { useAccess } from '@/hooks/useAccess'
import { useCurrentUser } from '@/hooks/useCurrentUser'
import { client, orpc } from '@/lib/orpc'
import { costCentreLabel, formatDate, formatDateTime, formatMoney } from '@/lib/utils'
import { ApprovedPositionForm } from './components/ApprovedPositionForm'

export type ApprovedPosition = Awaited<ReturnType<typeof client.candidates.approvedPositions.get>>

export function ApprovedPositionsPage() {
  const [search, setSearch] = useState('')
  const [includeClosed, setIncludeClosed] = useState(false)
  const [editing, setEditing] = useState<ApprovedPosition | 'new' | null>(null)
  // a vacancy a candidate uses: only a Super Admin or Master Control edits it (2026-12-18), its manager and HOD only Master Control (2026-12-29)
  const me = useCurrentUser().data
  const overrides = Boolean(me?.isSuperAdmin || me?.canMasterControl)
  const { can, covers } = useAccess()
  const queryClient = useQueryClient()
  const positions = useQuery(orpc.candidates.approvedPositions.list.queryOptions({ input: { includeClosed } }))
  const close = useMutation(orpc.candidates.approvedPositions.close.mutationOptions({ onSuccess: () => { void queryClient.invalidateQueries({ queryKey: orpc.candidates.approvedPositions.key() }) } }))
  const shown = (positions.data ?? []).filter(p => [p.title,p.approvalReference,p.company.name,p.department.name,p.costCenter?.name ?? '', p.createdBy?.name ?? ''].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  return <div className="vacancies space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3"><div><Link to="/manage/onboarding" className="mb-2 inline-flex min-h-9 items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" />Onboarding</Link><h1 className="page-title">Approved vacancies</h1><p className="mt-1 max-w-2xl text-sm text-muted-foreground">Record an already-approved vacancy, then start candidate onboarding against its terms.</p></div>{can('ONBOARDING','WRITE') && <Button variant="gold" onClick={() => setEditing('new')}><Plus />Record approved vacancy</Button>}</header>
    <section className="overflow-hidden rounded-2xl border border-border bg-card p-4 sm:px-6 sm:py-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-light tracking-tight">Vacancies{positions.data && <span className="ml-2 text-sm text-muted-foreground">{shown.length}</span>}</h2><div className="flex w-full flex-wrap items-center gap-3 sm:w-auto"><Button size="sm" variant={includeClosed ? 'default' : 'secondary'} aria-pressed={includeClosed} onClick={() => setIncludeClosed(!includeClosed)}>Include closed</Button><div className="relative min-w-0 flex-1 max-sm:basis-full sm:w-64"><Search aria-hidden className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" /><Input aria-label="Find an approved vacancy" value={search} onChange={e => setSearch(e.target.value)} placeholder="Vacancy title, reference or company" className="h-9 rounded-full pl-9" /></div></div></div>
      <FormError error={positions.error ?? close.error} />
      {positions.isPending ? <ApprovedPositionsSkeleton /> : !positions.error && shown.length === 0 ? <EmptyState className="py-8" title={search ? 'No vacancies match' : 'No approved vacancies yet'} hint={search ? 'Clear the search or include closed vacancies.' : 'Record the approval reference, legal placement and annual fixed CTC range.'} /> : <ul className="mt-2 divide-y divide-border/60">{shown.map(p => {
        const writable = covers('ONBOARDING','WRITE',{companyId:p.companyId,plantId:p.plantId,departmentId:p.departmentId})
        return <li key={p.id} className="grid gap-3 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(12rem,17rem)_max-content]">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="text-base font-semibold tracking-tight">{p.title}</h3><Pill tone={p.closedAt ? 'neutral' : p.available ? 'positive' : 'warning'}>{p.closedAt ? 'Closed' : p.available ? 'Open' : 'Fully allocated'}</Pill></div><p className="mt-1 text-xs text-muted-foreground">{p.company.code} · {p.plant.name} · {p.department.name}</p><p className="mt-1 text-xs text-muted-foreground">{p.approvalReference} · approved {formatDate(p.approvedOn)}</p><p className="text-xs text-muted-foreground">Recorded by {p.createdBy?.name ?? '—'} · {formatDateTime(p.createdAt)}</p>{p.grade && <p className="mt-2 text-xs text-muted-foreground">Grade {p.grade.name}</p>}<details className="mt-2 text-xs"><summary className="min-h-9 cursor-pointer content-center text-muted-foreground">Placement and reviewers</summary><dl className="space-y-1 pb-1"><div><dt className="inline text-muted-foreground">Reporting manager: </dt><dd className="inline">{p.manager.name} · {p.manager.employeeCode}</dd></div><div><dt className="inline text-muted-foreground">HOD at approval: </dt><dd className="inline">{p.hod.name} · {p.hod.employeeCode}</dd></div><div><dt className="inline text-muted-foreground">Cost centre: </dt><dd className="inline">{p.costCenter ? costCentreLabel(p.costCenter) : 'Same as legal placement'}</dd></div><div><dt className="inline text-muted-foreground">Work location: </dt><dd className="inline">{p.workLocation?.name ?? 'Set on candidate'}</dd></div></dl></details></div>
          <div><p className="text-sm tabular-nums">{formatMoney(p.annualCtcMin,p.currency)} – {formatMoney(p.annualCtcMax,p.currency)}</p><p className="mt-0.5 text-xs text-muted-foreground">Annual fixed CTC · performance pay separate</p><dl className="mt-2 grid max-w-xs grid-cols-3 gap-2 border-t border-border/60 pt-2 text-xs tabular-nums">
            {[['Available',p.available],['Reserved',p.reserved],['Filled',p.filled]].map(([label,value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="mt-1 text-sm font-medium">{value}</dd></div>)}
          </dl></div>
          {writable && <div className="flex flex-wrap items-start gap-2 lg:justify-end">{!p.closedAt && p.available > 0 && <Button variant="secondary" nativeButton={false} render={<Link to={`/manage/onboarding?approvedPosition=${p.id}`} />}>Start onboarding<ArrowUpRight /></Button>}{(p.editable || overrides) && <Button size="sm" variant="ghost" onClick={() => setEditing(p)}>Edit</Button>}<Button size="sm" variant="ghost" disabled={close.isPending || (!p.closedAt && p.reserved > 0)} title={p.reserved > 0 ? 'Complete or withdraw candidates with issued letters before closing' : undefined} onClick={() => close.mutate({id:p.id,closed:!p.closedAt,expectedUpdatedAt:p.updatedAt})}>{p.closedAt ? 'Reopen' : 'Close'}</Button></div>}
        </li>
      })}</ul>}
    </section>
    {editing && <ApprovedPositionForm position={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />}
  </div>
}
