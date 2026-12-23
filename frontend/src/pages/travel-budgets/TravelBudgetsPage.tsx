import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, CalendarRange, Plus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { ReasonDialog } from '@/components/ReasonDialog'
import { TravelBudgetFactsSkeleton, TravelBudgetSkeleton } from '@/components/skeletons/travel-budgets/TravelBudgetSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { errorMessage, formatMoney } from '@/lib/utils'
import { BudgetEditor } from './components/BudgetEditor'
import { BudgetFacts } from './components/BudgetFacts'
import { STATUS, type BudgetRow } from './travel-budget-labels'

export function MyTravelBudgetsPage() { return <TravelBudgetsPage own /> }
export function ManageTravelBudgetsPage() { return <TravelBudgetsPage own={false} /> }

function TravelBudgetsPage({ own }: { own: boolean }) {
  const [params, setParams] = useSearchParams()
  const [before, setBefore] = useState<number[]>([])
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<BudgetRow>()
  const [setting, setSetting] = useState(false)
  const [seeingSea, setSeeingSea] = useState(false)
  const { can } = useAccess()
  const input = { beforeId: before.at(-1) }
  const budgets = useQuery(own ? orpc.travelBudgets.mine.queryOptions({ input }) : orpc.travelBudgets.list.queryOptions({ input }))
  const options = useQuery({ ...orpc.travelBudgets.options.queryOptions(), enabled: own || !!editing })
  const id = Number(params.get('budget'))
  const open = (next?: number) => setParams(next ? { budget: String(next) } : {})
  const rows = budgets.data?.rows ?? []
  const waiting = rows.filter(row => row.status === 'PENDING').length
  const returned = rows.filter(row => row.status === 'SENT_BACK').length
  return <div className="crextio-page space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="page-title text-3xl!">{own ? 'My travel budgets' : 'Travel budgets'}</h1>
      <div className="flex flex-wrap gap-2">
        {own ? <>{options.data?.seaReviewer && <Button variant="secondary" onClick={() => setSeeingSea(true)}>SEA monthly budgets</Button>}<Button variant="secondary" nativeButton={false} render={<Link to="/ess/budget-approvals" />}>Budget approvals</Button><Button variant="gold" className="min-h-10 rounded-full" disabled={!options.data} onClick={() => setAdding(true)}><Plus /> New budget</Button></> : <>
          {can('TRAVEL_BUDGETS', 'WRITE') && <Button variant="secondary" onClick={() => setSetting(true)}>Policy levels</Button>}
          <Button variant="gold" nativeButton={false} render={<Link to="/manage/budget-approvals" />}><ArrowUpRight /> Budget approvals</Button>
        </>}
      </div>
    </header>
    {own && <FormError error={options.error} />}
    <FormError error={budgets.error} />
    <section className="surface-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-medium"><CalendarRange className="size-4" /> {own ? 'Budget register' : 'Scoped budget register'}</h2>
        {rows.length > 0 && <p className="text-xs text-muted-foreground">{waiting} in approval · {returned} returned shown</p>}
      </div>
      {budgets.isPending ? <TravelBudgetSkeleton /> : budgets.data && (rows.length ? <div className="divide-y border-t">
        {rows.map(row => <button type="button" key={row.id} onClick={() => open(row.id)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:grid-cols-[2fr_1fr_1fr_auto]">
          <span className="min-w-0"><span className="block truncate text-sm font-medium">{row.budget.fromLocation && row.budget.toLocation ? `${row.budget.fromLocation} → ${row.budget.toLocation}` : 'Untitled itinerary'}</span><span className="block truncate text-xs text-muted-foreground">{row.reference} · {own ? row.budget.travelType : row.requester.name}</span></span>
          <span className="hidden text-xs text-muted-foreground sm:block">{row.budget.travelStart || row.budget.travelMonth}</span>
          <span className="hidden text-right text-sm tabular-nums sm:block">{formatMoney(row.totals.total, row.budget.currency)}</span>
          <Pill tone={STATUS[row.status][1]}>{STATUS[row.status][0]}</Pill>
          <span className="col-span-2 text-xs text-muted-foreground sm:hidden">{row.budget.travelStart || row.budget.travelMonth} · {formatMoney(row.totals.total, row.budget.currency)}</span>
        </button>)}
      </div> : <EmptyState title="No travel budgets" />)}
      {(before.length > 0 || budgets.data?.next) && <div className="flex justify-between border-t p-3">
        <Button variant="ghost" disabled={!before.length} onClick={() => setBefore(previous => previous.slice(0, -1))}>Previous</Button>
        <Button variant="ghost" disabled={!budgets.data?.next} onClick={() => { const next = budgets.data?.next; if (next) setBefore(previous => [...previous, next]) }}>Next</Button>
      </div>}
    </section>
    {id > 0 && <BudgetDetails id={id} own={own} close={() => open()} edit={row => { open(); setEditing(row) }} />}
    {(adding || editing) && options.data && <BudgetEditor options={options.data} row={editing} close={() => { setAdding(false); setEditing(undefined) }} />}
    {seeingSea && <SeaMonthly close={() => setSeeingSea(false)} />}
    {setting && <PolicyLevels close={() => setSetting(false)} />}
  </div>
}

function BudgetDetails({ id, own, close, edit }: { id: number; own: boolean; close: () => void; edit: (row: BudgetRow) => void }) {
  const cache = useQueryClient()
  const query = useQuery(orpc.travelBudgets.get.queryOptions({ input: { id } }))
  const row = query.data
  const [confirmation, setConfirmation] = useState<'discard' | 'withdraw'>()
  const [revisionAction, setRevisionAction] = useState<'sendBack' | 'reject'>()
  const [closed, setClosed] = useState(false)
  const success = () => {
    void cache.invalidateQueries({ queryKey: orpc.travelBudgets.key() })
    void cache.invalidateQueries({ queryKey: orpc.approvals.key() })
    setClosed(true)
  }
  const discard = useMutation(orpc.travelBudgets.discard.mutationOptions({ onSuccess: success }))
  const withdraw = useMutation(orpc.travelBudgets.withdraw.mutationOptions({ onSuccess: success }))
  const revise = useMutation(orpc.travelBudgets.reviseApproved.mutationOptions({ onSuccess: () => { setRevisionAction(undefined); success() } }))
  const action = confirmation === 'discard' ? discard : withdraw
  return <>
    <FormDrawer width={580} title={row?.reference ?? 'Travel budget'} onClose={close} closed={closed} description={row && <Pill tone={STATUS[row.status][1]}>{STATUS[row.status][0]}</Pill>} footer={row && <div className="flex flex-wrap justify-end gap-2">
      {row.approvalRequestId && <Button variant="secondary" nativeButton={false} render={<Link to={`/${own ? 'ess' : 'manage'}/approvals?request=${row.approvalRequestId}`} />}>Approval trail</Button>}
      {own && row.status === 'DRAFT' && <Button variant="ghost" onClick={() => setConfirmation('discard')}>Delete draft</Button>}
      {own && ['PENDING', 'SENT_BACK', 'APPROVED'].includes(row.status) && <Button variant="ghost" onClick={() => setConfirmation('withdraw')}>Withdraw</Button>}
      {row.canAmendApproved && <><Button variant="secondary" onClick={() => setRevisionAction('sendBack')}>Send back</Button>
        <Button variant="destructive" onClick={() => setRevisionAction('reject')}>Reject</Button></>}
      {((own && ['DRAFT', 'SENT_BACK', 'PENDING'].includes(row.status)) || row.canAmendApproved) && <Button variant="gold" onClick={() => edit(row)}>Edit budget</Button>}
    </div>}>
      <FormError error={query.error} />
      {query.isPending && <TravelBudgetFactsSkeleton />}
      {row && <BudgetFacts row={row} />}
    </FormDrawer>
    {revisionAction && row && <ReasonDialog title={revisionAction === 'reject' ? 'Reject approved budget?' : 'Send approved budget back?'}
      label="Reason" confirm={revisionAction === 'reject' ? 'Reject' : 'Send back'} required pending={revise.isPending} error={revise.error ? errorMessage(revise.error) : null}
      onConfirm={reason => revise.mutate({ id: row.id, revision: row.revision, action: revisionAction, reason: reason ?? '' })} onClose={() => setRevisionAction(undefined)} />}
    {confirmation && row && <ReasonDialog title={confirmation === 'discard' ? 'Delete this draft?' : 'Withdraw this budget?'} description={confirmation === 'discard' ? 'This draft will be removed.' : 'The budget and its approval history will remain visible.'} label="Reason" confirm={confirmation === 'discard' ? 'Delete draft' : 'Withdraw budget'} pending={action.isPending} error={action.error ? errorMessage(action.error) : null} onConfirm={() => action.mutate({ id: row.id, revision: row.revision })} onClose={() => setConfirmation(undefined)} />}
  </>
}

function SeaMonthly({ close }: { close: () => void }) {
  const query = useQuery(orpc.travelBudgets.seaRollup.queryOptions())
  return <FormDrawer title="SEA monthly budgets" description="SEATD airfare, hotels and visa · INR" width={640} onClose={close}>
    <FormError error={query.error} />
    {query.isPending && <TravelBudgetSkeleton label="Loading monthly SEA budgets" />}
    {query.data?.length === 0 && <EmptyState title="No eligible SEA budgets" />}
    {query.data?.map(row => <section key={row.month} className="rounded-2xl border p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">{row.month}</h3>
        <Pill tone="positive">Auto Approved</Pill>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
        {([['Airfare', row.air], ['Hotels', row.hotel], ['Visa', row.visa], ['Admin approved', row.adminApproved]] as const).map(([label, amount]) =>
          <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="tabular-nums">{formatMoney(amount, row.currency)}</dd></div>)}
      </dl>
      <p className="mt-2 text-sm tabular-nums">{row.count} contributing budgets · {formatMoney(row.total, row.currency)}</p>
    </section>)}
  </FormDrawer>
}

function PolicyLevels({ close }: { close: () => void }) {
  const [code, setCode] = useState('')
  const [loadedCode, setLoadedCode] = useState('')
  const [levels, setLevels] = useState<{ domestic: string; international: string }>()
  const [closed, setClosed] = useState(false)
  const lookup = useQuery({ ...orpc.travelBudgets.getLevels.queryOptions({ input: { employeeCode: loadedCode } }), enabled: !!loadedCode })
  const save = useMutation(orpc.travelBudgets.setLevels.mutationOptions({ onSuccess: () => setClosed(true) }))
  const domestic = levels?.domestic ?? lookup.data?.domesticLevel ?? ''
  const international = levels?.international ?? lookup.data?.internationalLevel ?? ''
  const dirty = !!levels && (domestic !== (lookup.data?.domesticLevel ?? '') || international !== (lookup.data?.internationalLevel ?? ''))
  return <FormDrawer title="Assign travel policy levels" onClose={close} closed={closed} dirty={!closed && dirty} busy={save.isPending}
    footer={<div className="flex justify-end gap-2"><DrawerCancel /><Button variant="gold" disabled={!lookup.data || !dirty || save.isPending} onClick={() => save.mutate({ employeeCode: loadedCode, domesticLevel: (domestic || null) as NonNullable<typeof save.variables>['domesticLevel'], internationalLevel: (international || null) as NonNullable<typeof save.variables>['internationalLevel'] })}>Save levels</Button></div>}>
    <FormError error={lookup.error ?? save.error} />
    <form className="flex items-end gap-2" onSubmit={event => { event.preventDefault(); setLevels(undefined); if (code.trim() === loadedCode) void lookup.refetch(); else setLoadedCode(code.trim()) }}>
      <label className="grid min-w-0 grow gap-1 text-sm">Employee code<Input value={code} onChange={event => setCode(event.target.value)} /></label>
      <Button type="submit" variant="secondary" disabled={!code.trim() || lookup.isFetching || dirty}>Find employee</Button>
    </form>
    {lookup.isFetching && <TravelBudgetFactsSkeleton />}
    {lookup.data && !lookup.isFetching && <>
      <p className="text-sm font-medium">{lookup.data.employeeCode}</p>
      <label className="grid gap-1 text-sm">Domestic policy level<select className="h-9 rounded-md border bg-background px-2" value={domestic} onChange={event => setLevels({ domestic: event.target.value, international })}><option value="">Unassigned</option>{['A', 'B', 'C', 'D', 'E', 'F'].map(level => <option key={level}>Dom-{level}</option>)}</select></label>
      <label className="grid gap-1 text-sm">International policy level<select className="h-9 rounded-md border bg-background px-2" value={international} onChange={event => setLevels({ domestic, international: event.target.value })}><option value="">Unassigned</option>{['A', 'B', 'C'].map(level => <option key={level}>Int-{level}</option>)}</select></label>
    </>}
  </FormDrawer>
}
