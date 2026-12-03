import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { FileSpreadsheet, Upload } from 'lucide-react'
import { FormDrawer, DrawerCancel } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { ExportButton } from '@/components/ExportButton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CanteenReviewSkeleton } from '@/components/skeletons/canteen/CanteenSkeleton'
import { client, orpc } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
export function CanteenImportDrawer({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [file, setFile] = useState<File | null>(null), [closed, setClosed] = useState(false)
  const [reasons, setReasons] = useState<Record<number, string>>({}), [message, setMessage] = useState(''), [reviewChanged, setReviewChanged] = useState(false)
  const preview = useMutation(orpc.canteen.previewImport.mutationOptions())
  const commit = useMutation(orpc.canteen.importFile.mutationOptions({ onSuccess: r => { onSaved(); setMessage(`${r.added.toLocaleString('en-IN')} bookings imported. Review prices and release charges from the register.`); setFile(null); preview.reset() } }))
  const keepDuplicates = Object.entries(reasons).filter(([, reason]) => reason.trim().length >= 10).map(([row, reason]) => ({ rowNumber: Number(row), reason }))
  const pending = preview.isPending || commit.isPending
  const result = preview.data
  function review() { if (!file) return; setReviewChanged(false); preview.mutate({ file, keepDuplicates }) }
  return <FormDrawer title="Import canteen usage" description="Choose the original Canteen Report workbook. Review first, then retain the eligible bookings." width={680} dirty={!!file && !closed} closed={closed} onClose={onClose} footer={<><DrawerCancel />{message ? <Button variant="gold" onClick={() => setClosed(true)}>Done</Button> : result ? <Button variant="gold" disabled={pending || !result.ready || reviewChanged} onClick={() => file && commit.mutate({ file, keepDuplicates, reviewToken: result.reviewToken })}>{commit.isPending ? 'Importing…' : `Import ${result.ready.toLocaleString('en-IN')} bookings`}</Button> : <Button variant="gold" disabled={!file || pending} onClick={() => file && preview.mutate({ file, keepDuplicates })}>{preview.isPending ? 'Reviewing…' : 'Review file'}</Button>}</>}>
    <FormError error={preview.error ?? commit.error} />
    {message && <p role="status" className="rounded-xl bg-positive/10 p-4 text-sm text-positive-ink">{message}</p>}
    {!message && <><label className="block rounded-2xl border border-dashed bg-surface-2 p-5"><span className="flex items-center gap-2 font-medium"><FileSpreadsheet className="size-5" />Original canteen workbook</span><p className="mt-1 text-xs text-muted-foreground">XLSX · up to 10 MB · 50,000 rows · India time</p><Input aria-label="Canteen workbook" className="mt-4 bg-card" type="file" accept=".xlsx" disabled={pending} onChange={e => { setFile(e.target.files?.[0] ?? null); preview.reset(); commit.reset(); setReasons({}) }} /></label>
    <p className="my-4 text-sm text-muted-foreground">This saves meal evidence. Payroll takes only charges you release after policy and price review.</p>
    {preview.isPending ? <CanteenReviewSkeleton /> : result && <>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">File review</h3><ExportButton disabled={pending} load={() => client.canteen.exportImportReview({ file: file!, keepDuplicates })} /></div>
      <p className="mt-1 text-xs text-muted-foreground">{result.from && formatDate(result.from)} – {result.to && formatDate(result.to)} · {result.rowCount.toLocaleString('en-IN')} source rows</p>
      <div className="my-4 grid grid-cols-2 gap-3">{[['New bookings', result.ready], ['Exact repeats', result.duplicates], ['Excluded for review', result.blocked], ['Missing prices', result.missingPrices]].map(([h, n]) => <div key={h} className="rounded-xl bg-surface-2 p-3"><p className="text-xs text-muted-foreground">{h}</p><p className="mt-1 text-xl tabular-nums">{Number(n).toLocaleString('en-IN')}</p></div>)}</div>
      <p className="text-xs text-muted-foreground">Exact repeats are skipped. Excluded rows are not imported. Missing prices are retained for review and cannot be charged unless the applicable policy makes the meal free.</p>
      <h3 className="mt-5 font-medium">Source issues {result.issueCount > 0 && `(${result.issueCount})`}</h3>
      {!result.issues.length && <p className="mt-2 text-sm text-positive-ink">All new bookings are ready to retain.</p>}
      {result.issues.map(r => <div key={r.rowNumber} className="border-b py-3 text-sm"><p className="font-medium">Row {r.rowNumber}{r.code && ` · ${r.code}`}</p><p className="mt-1 text-xs text-muted-foreground">{r.note}</p>{r.status === 'REVIEW_DUPLICATE' && <label className="mt-2 block text-xs">Only if this is a separate, verified booking<Input aria-label={`Keep row ${r.rowNumber} reason`} className="mt-1" placeholder="Reason to keep this separate booking (10+ characters)" value={reasons[r.rowNumber] ?? ''} onChange={e => { setReasons(v => ({ ...v, [r.rowNumber]: e.target.value })); setReviewChanged(true) }} /></label>}</div>)}
      {result.issueCount > result.issues.length && <p className="mt-2 text-xs text-muted-foreground">First {result.issues.length} issues shown. Export includes every source row.</p>}
      {reviewChanged && <p className="mt-3 text-sm text-warning-ink">Refresh review to apply your duplicate decisions before importing.</p>}
      <Button className="mt-3" variant="secondary" disabled={pending} onClick={() => { review() }}><Upload className="size-4" />Refresh review</Button>
    </>}
    </>}
  </FormDrawer>
}
