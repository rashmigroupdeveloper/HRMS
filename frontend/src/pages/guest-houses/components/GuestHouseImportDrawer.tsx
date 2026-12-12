import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pager } from '@/components/Pager'
import { Pill } from '@/components/Pill'
import { SheetColumns } from '@/components/SheetColumns'
import { RowsSkeleton } from '@/components/skeletons/common/RowsSkeleton'
import { SheetColumnsSkeleton } from '@/components/skeletons/common/SheetColumnsSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { type client, orpc } from '@/lib/orpc'
import { formatMoney } from '@/lib/utils'

type Column = Parameters<typeof client.guestHouses.checkImport>[0]['columns'][number]
const uses: Record<Column['use'], string> = {
  EMPLOYEE_CODE: 'Employee code', BOOKING_REFERENCE: 'Booking reference', CHECK_IN: 'Check-in date',
  CHECK_OUT: 'Checkout date', AMOUNT: 'Approved employee amount', IGNORE: 'Not used',
}
const outcomes = { READY: 'Ready', DUPLICATE: 'Duplicate', ERROR: 'Fix row' } as const
const PER_PAGE = 15
const draftCount = (count: number) => `${count} ${count === 1 ? 'draft' : 'drafts'}`

export function GuestHouseImportDrawer({ onClose, onSaved }: { onClose: () => void; onSaved: (count: number) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [choices, setChoices] = useState<Record<number, string>>({})
  const [issuesOnly, setIssuesOnly] = useState(false)
  const [page, setPage] = useState(1)
  const inspect = useMutation(orpc.guestHouses.readImport.mutationOptions({
    onSuccess: ({ columns }) => setChoices(Object.fromEntries(columns.map(({ index, suggested }) => [index, suggested ?? '']))),
  }))
  const review = useMutation(orpc.guestHouses.checkImport.mutationOptions({
    onSuccess: (result) => {
      if (result.saved !== null) onSaved(result.saved)
      setPage(1)
    },
  }))
  const result = review.data
  const savedCount = result?.saved ?? null
  const saved = savedCount !== null
  const busy = inspect.isPending || review.isPending
  const choose = (picked: File | null, sheet?: string) => {
    setFile(picked)
    setChoices({})
    setIssuesOnly(false)
    inspect.reset()
    review.reset()
    if (picked) inspect.mutate({ file: picked, sheet })
  }
  const columns = inspect.data?.columns ?? []
  const mapped = columns.every(({ index }) => choices[index])
  const invalid = result?.items.filter(({ outcome }) => outcome === 'ERROR').length ?? 0
  const duplicate = result?.items.filter(({ outcome }) => outcome === 'DUPLICATE').length ?? 0
  const canSave = !!result?.ready && !invalid && !result.fileProblems.length && !saved
  const rows = result?.items.filter(({ outcome }) => !issuesOnly || outcome === 'ERROR') ?? []
  const mapColumn = (index: number, use: string) => {
    setChoices((current) => ({ ...current, [index]: use }))
    review.reset()
    setIssuesOnly(false)
  }
  const check = (save: boolean) => {
    if (!file || !inspect.data) return
    review.mutate({
      file, sheet: inspect.data.sheet,
      columns: columns.map(({ index }) => ({ index, use: choices[index] as Column['use'] })),
      save,
    })
  }

  return (
    <FormDrawer title="Import guest-house bookings" width={760} onClose={onClose} dirty={!!file && !saved}
      busy={review.isPending && review.variables?.save}
      footer={<>
        <DrawerCancel disabled={review.isPending && review.variables?.save}>{saved ? 'Close' : 'Cancel'}</DrawerCancel>
        {!saved && <Button variant="gold" disabled={busy || !columns.length || !mapped} onClick={() => check(canSave)}>
          {review.isPending ? 'Working…' : canSave ? `Save ${draftCount(result.ready)}` : 'Check workbook'}
        </Button>}
      </>}
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Label htmlFor="guest-house-workbook">Excel workbook</Label>
            <InfoTip label="Workbook requirements">Map employee code, booking reference, check-in, checkout and the approved employee-payable amount. Use Excel dates or an unambiguous date such as 30-Nov-2026. Up to 500 rows and 5 MB per workbook.</InfoTip>
          </div>
          <Input id="guest-house-workbook" type="file" accept=".xlsx" disabled={busy || saved} onChange={(event) => choose(event.target.files?.[0] ?? null)} />
        </div>
        <FormError error={inspect.error ?? review.error} />
        {inspect.isPending && <>
          <RowsSkeleton className="sm:hidden" rows={4} rowClassName="h-16 rounded-xl" label="Reading workbook columns" />
          <div className="hidden sm:block"><SheetColumnsSkeleton label="Reading workbook columns" /></div>
        </>}
        {inspect.data && !saved && <>
          {inspect.data.sheets.length > 1 && (
            <div className="space-y-2">
              <Label htmlFor="guest-house-sheet">Worksheet</Label>
              <select id="guest-house-sheet" className="block h-9 w-full rounded-xl border bg-background px-3 text-sm" value={inspect.data.sheet} disabled={busy} onChange={(event) => choose(file, event.target.value)}>
                {inspect.data.sheets.map((sheet) => <option key={sheet}>{sheet}</option>)}
              </select>
            </div>
          )}
          <p className="text-xs text-muted-foreground">{inspect.data.rows} rows · Headers on row {inspect.data.headingRow}</p>
          <div className="hidden sm:block">
            <SheetColumns columns={columns} choices={choices} uses={uses} groups={[]} disabled={busy} onChoose={mapColumn} />
          </div>
          <div className="divide-y rounded-2xl border px-3 sm:hidden">
            {columns.map(({ index, heading }) => (
              <label key={index} className="block min-w-0 space-y-1 py-2">
                <span className="block break-words text-xs font-medium">{heading}</span>
                <select className="h-9 w-full rounded-lg border bg-background px-2 text-sm" value={choices[index] ?? ''} disabled={busy} onChange={(event) => mapColumn(index, event.target.value)}>
                  <option value="">Choose a field…</option>
                  {Object.entries(uses).map(([use, label]) => <option key={use} value={use}>{label}</option>)}
                </select>
              </label>
            ))}
          </div>
        </>}
        {review.isPending && !result && <RowsSkeleton rows={3} rowClassName="h-12 rounded-xl" label="Checking booking rows" />}
        {result && (
          <section className="space-y-3 rounded-2xl border p-4" aria-label="Import results">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" role="status">
              <strong>{saved ? `${draftCount(savedCount)} saved` : `${result.ready} ready`}</strong>
              <span>{formatMoney(result.totalAmount, 'INR')}</span>
              {duplicate > 0 && <Pill tone="neutral">{duplicate} {duplicate === 1 ? 'duplicate' : 'duplicates'}</Pill>}
              {invalid > 0 && <Pill tone="negative">{invalid} to correct</Pill>}
            </div>
            {result.fileProblems.map((problem) => <p key={problem} role="alert" className="text-sm text-negative-ink">{problem}</p>)}
            {invalid > 0 && <Button variant="secondary" size="sm" aria-pressed={issuesOnly} onClick={() => { setIssuesOnly(!issuesOnly); setPage(1) }}>{issuesOnly ? 'Show all rows' : 'Show errors only'}</Button>}
            {rows.length > 0 && <ul className="divide-y">
              {rows.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((row) => (
                <li key={row.rowNumber} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 py-2 text-sm">
                  <span className="break-words font-medium">Row {row.rowNumber} · {row.employeeCode || 'No employee code'}{row.bookingReference && ` · ${row.bookingReference}`}</span>
                  <Pill tone={row.outcome === 'ERROR' ? 'negative' : row.outcome === 'READY' ? 'positive' : 'neutral'}>{saved && row.outcome === 'READY' ? 'Saved' : outcomes[row.outcome]}</Pill>
                  <span className="break-words text-xs text-muted-foreground">{saved && row.outcome === 'READY' ? 'Saved as draft' : row.note}</span>
                  {row.amount !== null && <span className="text-right text-xs tabular-nums">{formatMoney(row.amount, 'INR')}</span>}
                </li>
              ))}
            </ul>}
            <Pager page={page} pages={Math.ceil(rows.length / PER_PAGE)} onPage={setPage} />
          </section>
        )}
      </div>
    </FormDrawer>
  )
}
