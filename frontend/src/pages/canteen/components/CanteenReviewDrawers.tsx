import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ExportButton } from '@/components/ExportButton'
import { ReleaseSkeleton, HistorySkeleton } from '@/components/skeletons/canteen/CanteenReviewSkeleton'
import { client, orpc } from '@/lib/orpc'
import { formatDate, formatMoney as formatCurrency } from '@/lib/utils'
import type { CanteenRow } from '../CanteenPage'
import { STATUS } from './canteen-labels'
const formatMoney = (amount: number) => formatCurrency(amount, 'INR')
export function CanteenBookingDrawer({ booking: b, onClose, onSaved }: { booking: CanteenRow; onClose: () => void; onSaved: () => void }) {
  const [price, setPrice] = useState(b.override === null ? '' : String(b.override)), [reason, setReason] = useState(''), [closed, setClosed] = useState(false)
  const done = () => { onSaved(); setClosed(true) }
  const correct = useMutation(orpc.canteen.correctPrice.mutationOptions({ onSuccess: done }))
  const voiding = useMutation(orpc.canteen.voidCharge.mutationOptions({ onSuccess: done }))
  const pending = correct.isPending || voiding.isPending
  return <FormDrawer title="Meal details" description={`${b.employee} · ${b.employeeCode}`} onClose={onClose} closed={closed} dirty={!closed && (!!reason || price !== (b.override === null ? '' : String(b.override)))} footer={<><DrawerCancel />{b.canCorrect && <Button variant="gold" disabled={pending || price === '' || !Number.isFinite(Number(price)) || Number(price) < 0 || reason.trim().length < 10} onClick={() => correct.mutate({ id: b.id, actualUnitPrice: Number(price), reason, expectedUpdatedAt: b.updatedAt })}>{correct.isPending ? 'Saving…' : 'Save verified price'}</Button>}{b.canVoid && <Button variant="destructive" disabled={pending || reason.trim().length < 10} onClick={() => voiding.mutate({ id: b.id, expectedChargeId: b.charge!.id, reason })}>{voiding.isPending ? 'Voiding…' : 'Void charge'}</Button>}</>}>
    <FormError error={correct.error ?? voiding.error} />
    <dl className="space-y-3 text-sm">{[['Legal company', b.company], ['Department at booking', b.department], ['Meal', `${b.foodType} × ${b.quantity}`], ['Consumed', `${formatDate(b.date)} · ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(b.consumedAt)} IST`], ['Device / location', [b.device, b.location].filter(Boolean).join(' · ') || 'Not provided'], ['Source actual total', b.actualTotal === null ? 'Missing' : formatMoney(b.actualTotal)], ['Source item total (reference)', b.itemTotal === null ? 'Missing' : formatMoney(b.itemTotal)], ['Employee charge', b.amount === null ? 'Review required' : formatMoney(b.amount)], ['Progress', STATUS[b.status as keyof typeof STATUS]], ['Policy', b.policy ? `Version ${b.policy.version} · ${formatDate(b.policy.effectiveFrom)}` : 'No applicable rule'], ['Charge revision', b.charge?.revision ?? 'Not released'], ['Payroll month', b.charge?.payMonth ? formatDate(b.charge.payMonth) : 'Not reserved']].map(([k, v]) => <div key={String(k)} className="flex justify-between gap-5 border-b pb-2"><dt className="text-muted-foreground">{k}</dt><dd className="max-w-[60%] text-right tabular-nums">{v}</dd></div>)}</dl>
    {b.issue && <p className="mt-4 rounded-xl bg-warning/10 p-3 text-sm text-warning-ink">{b.issue}</p>}
    {b.correctionReason && <p className="mt-3 text-sm">Verified price note: {b.correctionReason}</p>}
    {b.canCorrect && <label className="mt-5 block space-y-1 text-sm">Verified actual price per portion (₹)<Input type="number" min="0" max="10000000" step="0.01" value={price} onChange={e => setPrice(e.target.value)} /><span className="text-xs text-muted-foreground">The original workbook values stay unchanged. This price × {b.quantity} portions becomes the reviewed actual total.</span></label>}
    {(b.canCorrect || b.canVoid) && <label className="mt-4 block space-y-1 text-sm">Reason / evidence<Textarea maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} placeholder="Explain the verified correction or why this charge should be voided" /><span className="text-xs text-muted-foreground">At least 10 characters. Voiding a draft payroll charge removes its computed pay until recalculation.</span></label>}
  </FormDrawer>
}
export function CanteenReleaseDrawer({ ids, onClose, onSaved }: { ids: number[]; onClose: () => void; onSaved: () => void }) {
  const [closed, setClosed] = useState(false)
  const preview = useQuery({ ...orpc.canteen.previewRelease.queryOptions({ input: { ids } }), enabled: !closed, retry: false })
  const save = useMutation(orpc.canteen.release.mutationOptions({ onSuccess: () => { onSaved(); setClosed(true) } }))
  return <FormDrawer title="Release canteen charges" description="Check the employee amounts before making them available to payroll." width={600} closed={closed} busy={save.isPending} onClose={onClose} footer={<><DrawerCancel /><Button variant="gold" disabled={!preview.data || save.isPending} onClick={() => preview.data && save.mutate({ ids, reviewToken: preview.data.reviewToken })}>{save.isPending ? 'Releasing…' : 'Release reviewed charges'}</Button></>}>
    <FormError error={preview.error ?? save.error} />
    {preview.isPending ? <ReleaseSkeleton /> : preview.data && <><div className="rounded-xl bg-hero p-4 text-hero-foreground"><p className="text-sm">{preview.data.count} bookings · actual known cost {formatMoney(preview.data.basis)}</p><p className="mt-1 text-2xl font-medium tabular-nums">{formatMoney(preview.data.amount)} employee charges</p></div><p className="my-4 text-sm text-muted-foreground">The policy and amount are frozen on release. Free meals are retained with a zero charge. This does not mark payroll paid.</p>{preview.data.items.map(r => <div key={r.id} className="flex justify-between gap-3 border-b py-3 text-sm"><div><p className="font-medium">{r.employee}</p><p className="text-xs text-muted-foreground">{r.employeeCode} · {r.food} × {r.quantity}</p></div><span className="tabular-nums">{formatMoney(r.amount!)}</span></div>)}{preview.data.count > 50 && <p className="mt-3 text-xs text-muted-foreground">First 50 bookings shown; the total covers every selected booking.</p>}</>}
  </FormDrawer>
}
export function CanteenHistoryDrawer({ onClose, onViewPeriod }: { onClose: () => void; onViewPeriod: (period: { from: Date; to: Date }) => void }) {
  const history = useQuery(orpc.canteen.importHistory.queryOptions())
  const setup = useQuery(orpc.canteen.setup.queryOptions())
  return <FormDrawer title="Retained imports" description="Your uploads; group-wide Canteen viewers see all uploads. Original workbooks remain available to group-wide viewers only." onClose={onClose} footer={<DrawerCancel />}>
    <FormError error={history.error} />{history.isPending ? <HistorySkeleton /> : history.data?.map(r => <article key={r.id} className="border-b py-3"><p className="break-words text-sm font-medium">{r.fileName}</p><p className="mt-1 text-xs text-muted-foreground">{formatDate(r.fromDate)} – {formatDate(r.toDate)} · {r.addedCount.toLocaleString('en-IN')} added · {r.duplicateCount} repeats · {r.skippedCount} excluded</p><Button variant="secondary" size="sm" className="mt-2" onClick={() => onViewPeriod({ from: r.fromDate, to: r.toDate })}>View imported bookings</Button>{setup.data?.canDownloadOriginal && <div className="mt-2"><ExportButton title="Download retained original workbook" load={() => client.canteen.downloadOriginal({ id: r.id })} /></div>}</article>)}{history.data?.length === 0 && <p className="py-5 text-sm text-muted-foreground">No retained uploads yet.</p>}
  </FormDrawer>
}
