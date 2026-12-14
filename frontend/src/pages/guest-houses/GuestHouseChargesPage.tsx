import { useSearchParams } from 'react-router'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileSpreadsheet, Plus } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { Pager } from '@/components/Pager'
import { Pill } from '@/components/Pill'
import { GuestHouseChargesSkeleton } from '@/components/skeletons/guest-houses/GuestHouseChargesSkeleton'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { formatDate, formatMoney, fromDateInput } from '@/lib/utils'
import { GuestHouseChargeDialog, type GuestHouseCharge } from './components/GuestHouseChargeDialog'
import { GuestHouseImportDrawer } from './components/GuestHouseImportDrawer'

const statuses = { ALL: 'All charges', DRAFT: 'Draft', RELEASED: 'Released', IN_PAYROLL: 'In payroll' } as const
const monthLabel = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })

export function GuestHouseChargesPage() {
  const { can } = useAccess()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [params] = useSearchParams()
  const [status, setStatus] = useState<keyof typeof statuses>(() => params.get('status') === 'DRAFT' ? 'DRAFT' : params.get('status') === 'RELEASED' ? 'RELEASED' : 'ALL')
  const [checkoutMonth, setCheckoutMonth] = useState('')
  const [page, setPage] = useState(1)
  const [importing, setImporting] = useState(() => can('GUEST_HOUSE','WRITE') && params.get('open') === 'import')
  const [selected, setSelected] = useState<number[]>([])
  const [confirmMany, setConfirmMany] = useState(false)
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState<GuestHouseCharge | 'new' | null>(null)
  const [confirm, setConfirm] = useState<{ charge: GuestHouseCharge; action: 'release' | 'withdraw' | 'remove' } | null>(null)
  const charges = useQuery(orpc.guestHouses.list.queryOptions({ input: {
    search: search.trim() || undefined, status, page,
    ...(/^(199\d|20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(checkoutMonth) && { checkoutMonth: fromDateInput(`${checkoutMonth}-01`) }),
  } }))
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: orpc.guestHouses.key() })
  }
  const actionDone = () => { refresh(); setConfirm(null); setSelected([]); setPage(1) }
  const release = useMutation(orpc.guestHouses.setReleased.mutationOptions({ onSuccess: actionDone }))
  const discard = useMutation(orpc.guestHouses.discard.mutationOptions({ onSuccess: actionDone }))
  const releaseMany = useMutation(orpc.guestHouses.releaseMany.mutationOptions({
    onSuccess: ({ released }) => {
      setNotice(`${released} ${released === 1 ? 'charge released' : 'charges released'} to payroll.`)
      setConfirmMany(false)
      actionDone()
    },
  }))
  const pending = release.isPending || discard.isPending
  const selectable = status === 'DRAFT' ? charges.data?.items.filter((charge) => charge.canChange && !charge.releasedAt && !charge.payroll) ?? [] : []
  const selectedCharges = selectable.filter(({ id }) => selected.includes(id))
  const selectedTotal = selectedCharges.reduce((paise, { amount }) => paise + Math.round(amount * 100), 0) / 100
  const allSelected = selectedCharges.length > 0 && selectedCharges.length === selectable.length
  const goToPage = (next: number) => { setSelected([]); setPage(next) }
  const imported = (count: number) => {
    setNotice(`${count} ${count === 1 ? 'draft saved' : 'drafts saved'} for review.`)
    setSearch('')
    setStatus('DRAFT')
    setCheckoutMonth('')
    goToPage(1)
    refresh()
  }

  return (
    <div className="home-dashboard space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title">Guest house</h1>
        {can('GUEST_HOUSE', 'WRITE') && <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setEditing('new')}><Plus /> Record charge</Button>
          <Button variant="gold" onClick={() => setImporting(true)}><FileSpreadsheet /> Import bookings</Button>
        </div>}
      </header>
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Search guest-house charges" placeholder="Employee code, name or booking reference" maxLength={100} value={search} className="h-9 w-full rounded-full bg-card sm:max-w-80" onChange={(event) => { setSearch(event.target.value); goToPage(1) }} />
        <select aria-label="Charge status" className="h-9 rounded-full bg-card px-3 text-sm" value={status} onChange={(event) => { setStatus(event.target.value as keyof typeof statuses); goToPage(1) }}>
          {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Checkout month
          <Input type="month" min="1990-01" max="2100-12" className="h-9 w-auto rounded-full bg-card" value={checkoutMonth} onChange={(event) => { setCheckoutMonth(event.target.value); goToPage(1) }} />
        </label>
      </div>
      {notice && <p role="status" className="text-sm font-medium text-positive-ink">{notice}</p>}
      <FormError error={charges.error} />
      {charges.isPending && <GuestHouseChargesSkeleton />}
      {charges.data && (charges.data.total === 0 ? (
        <EmptyState title="No guest-house charges" hint={search || checkoutMonth || status !== 'ALL' ? 'Try different filters.' : 'Recorded charges will appear here for review.'} />
      ) : (
        <section className="home-panel divide-y">
          {selectable.length > 0 && <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
            <div className="flex min-h-9 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <Checkbox id="guest-house-select-page" checked={allSelected} indeterminate={selectedCharges.length > 0 && !allSelected} onCheckedChange={(checked) => setSelected(checked ? selectable.map(({ id }) => id) : [])} />
              <label htmlFor="guest-house-select-page" className="cursor-pointer pl-1">Select this page</label>
              {selectedCharges.length > 0 && <span className="text-xs text-muted-foreground">{selectedCharges.length} selected · {formatMoney(selectedTotal, 'INR')}</span>}
            </div>
            <Button size="sm" variant="secondary" disabled={!selectedCharges.length} onClick={() => setConfirmMany(true)}>Review & release selected</Button>
          </div>}
          {charges.data.items.map((charge) => (
            <article key={charge.id} className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-2 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.8fr)_15rem] md:items-center">
              <div className="flex min-w-0 items-center gap-3">
                {status === 'DRAFT' && charge.canChange && !charge.releasedAt && !charge.payroll && <Checkbox checked={selected.includes(charge.id)} aria-label={`Select ${charge.name}, booking ${charge.bookingReference}`} onCheckedChange={(checked) => {
                  setSelected((current) => checked ? [...current, charge.id] : current.filter((id) => id !== charge.id))
                }} />}
                <div className="min-w-0">
                  <p className="break-words font-medium">{charge.name}</p>
                  <p className="text-xs text-muted-foreground">{charge.employeeCode} · {charge.company} · {charge.plant} · {charge.department}</p>
                </div>
              </div>
              <div className="min-w-0">
                <p className="break-all">{charge.bookingReference}</p>
                <p className="text-xs text-muted-foreground">{formatDate(charge.checkIn)} – {formatDate(charge.checkOut)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:block">
                <p className="font-medium tabular-nums">{formatMoney(charge.amount, 'INR')}</p>
                <Pill tone={charge.payroll?.status === 'FINALISED' ? 'positive' : charge.releasedAt ? 'info' : 'neutral'}>
                  {charge.payroll ? `${charge.payroll.status === 'FINALISED' ? 'Final payroll' : 'In payroll'} · ${monthLabel.format(charge.payroll.payMonth)}` : charge.releasedAt ? 'Released' : 'Draft'}
                </Pill>
                {charge.releasedBy && <p className="mt-1 text-xs text-muted-foreground">Released by {charge.releasedBy.name}</p>}
              </div>
              {charge.canChange && !charge.payroll && (
                <div className="flex flex-wrap items-center gap-1 md:justify-end">
                  {charge.releasedAt ? <Button size="sm" variant="secondary" onClick={() => setConfirm({ charge, action: 'withdraw' })}>Withdraw release</Button> : <>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(charge)}>Edit</Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirm({ charge, action: 'remove' })}>Remove</Button>
                    <Button size="sm" variant="secondary" onClick={() => setConfirm({ charge, action: 'release' })}>Review & release</Button>
                  </>}
                </div>
              )}
            </article>
          ))}
          <footer className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-muted-foreground">
            <span>{charges.data.total.toLocaleString('en-IN')} matching charges · {formatMoney(charges.data.totalAmount, 'INR')}</span>
            <Pager page={page} pages={Math.ceil(charges.data.total / 50)} onPage={goToPage} />
          </footer>
        </section>
      ))}
      {editing && <GuestHouseChargeDialog charge={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setPage(1); refresh() }} />}
      {importing && <GuestHouseImportDrawer onClose={() => setImporting(false)} onSaved={imported} />}
      {confirmMany && (
        <ConfirmDialog title="Release selected guest-house charges?"
          description={`${selectedCharges.length} selected · ${formatMoney(selectedTotal, 'INR')}. Released charges become available for regular payroll.`}
          confirm="Release selected" pending={releaseMany.isPending || !selectedCharges.length}
          feedback={<FormError error={releaseMany.error} />}
          onClose={() => {
            if (releaseMany.isPending) return
            if (releaseMany.isError) { setSelected([]); refresh() }
            releaseMany.reset()
            setConfirmMany(false)
          }}
          onConfirm={() => releaseMany.mutate({ charges: selectedCharges.map(({ id, updatedAt }) => ({ id, expectedUpdatedAt: updatedAt })) })}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title={confirm.action === 'release' ? 'Release guest-house charge?' : confirm.action === 'withdraw' ? 'Withdraw this release?' : 'Remove draft charge?'}
          description={`${confirm.charge.name} · ${confirm.charge.employeeCode} · ${confirm.charge.bookingReference} · ${formatMoney(confirm.charge.amount, 'INR')}. ${confirm.action === 'release' ? 'The charge becomes available for regular payroll.' : 'The charge will be unavailable to payroll.'}`}
          confirm={confirm.action === 'release' ? 'Release charge' : confirm.action === 'withdraw' ? 'Withdraw release' : 'Remove draft'}
          pending={pending}
          feedback={<FormError error={release.error ?? discard.error} />}
          onClose={() => { if (!pending) { setConfirm(null); release.reset(); discard.reset() } }}
          onConfirm={() => {
            const input = { id: confirm.charge.id, expectedUpdatedAt: confirm.charge.updatedAt }
            if (confirm.action === 'remove') discard.mutate(input)
            else release.mutate({ ...input, release: confirm.action === 'release' })
          }}
        />
      )}
    </div>
  )
}
