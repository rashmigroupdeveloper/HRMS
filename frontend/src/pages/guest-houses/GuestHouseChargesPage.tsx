import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { Pager } from '@/components/Pager'
import { Pill } from '@/components/Pill'
import { GuestHouseChargesSkeleton } from '@/components/skeletons/guest-houses/GuestHouseChargesSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { formatDate, formatMoney } from '@/lib/utils'
import { GuestHouseChargeDialog, type GuestHouseCharge } from './components/GuestHouseChargeDialog'

const statuses = { ALL: 'All charges', DRAFT: 'Draft', RELEASED: 'Released', IN_PAYROLL: 'In payroll' } as const
const monthLabel = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })

export function GuestHouseChargesPage() {
  const { can } = useAccess()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<keyof typeof statuses>('ALL')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<GuestHouseCharge | 'new' | null>(null)
  const [confirm, setConfirm] = useState<{ charge: GuestHouseCharge; action: 'release' | 'withdraw' | 'remove' } | null>(null)
  const charges = useQuery(orpc.guestHouses.list.queryOptions({ input: { search: search.trim() || undefined, status, page } }))
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: orpc.guestHouses.key() })
  }
  const actionDone = () => { refresh(); setConfirm(null); setPage(1) }
  const release = useMutation(orpc.guestHouses.setReleased.mutationOptions({ onSuccess: actionDone }))
  const discard = useMutation(orpc.guestHouses.discard.mutationOptions({ onSuccess: actionDone }))
  const pending = release.isPending || discard.isPending

  return (
    <div className="home-dashboard space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title">Guest house</h1>
        {can('GUEST_HOUSE', 'WRITE') && <Button variant="gold" onClick={() => setEditing('new')}><Plus /> Record charge</Button>}
      </header>
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Search guest-house charges" placeholder="Employee code, name or booking reference" maxLength={100} value={search} className="w-full rounded-full bg-card sm:max-w-80" onChange={(event) => { setSearch(event.target.value); setPage(1) }} />
        <select aria-label="Charge status" className="h-9 rounded-full bg-card px-3 text-sm" value={status} onChange={(event) => { setStatus(event.target.value as keyof typeof statuses); setPage(1) }}>
          {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <FormError error={charges.error} />
      {charges.isPending && <GuestHouseChargesSkeleton />}
      {charges.data && (charges.data.total === 0 ? (
        <EmptyState title="No guest-house charges" hint={search || status !== 'ALL' ? 'Try another search or status.' : 'Recorded charges will appear here for review.'} />
      ) : (
        <section className="home-panel divide-y">
          {charges.data.items.map((charge) => (
            <article key={charge.id} className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-2 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.8fr)_15rem] md:items-center">
              <div className="min-w-0">
                <p className="break-words font-medium">{charge.name}</p>
                <p className="text-xs text-muted-foreground">{charge.employeeCode} · {charge.company} · {charge.plant} · {charge.department}</p>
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
            <span>{charges.data.total.toLocaleString('en-IN')} matching charges</span>
            <Pager page={page} pages={Math.ceil(charges.data.total / 50)} onPage={setPage} />
          </footer>
        </section>
      ))}
      {editing && <GuestHouseChargeDialog charge={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setPage(1); refresh() }} />}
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
