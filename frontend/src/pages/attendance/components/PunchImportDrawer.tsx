import { Fragment, useDeferredValue, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, FileSpreadsheet, LoaderCircle, RefreshCw, Search, ShieldCheck } from 'lucide-react'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { ExportButton } from '@/components/ExportButton'
import { Pill } from '@/components/Pill'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PunchImportSkeleton } from '@/components/skeletons/attendance/PunchImportSkeleton'
import { client, orpc } from '@/lib/orpc'
import { PUNCH_IMPORT_HELP } from './labels'

const number = (value: number) => value.toLocaleString('en-IN')
const dateLabel = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const hours = (value: number | null) => value === null ? '—' : `${Math.floor(value / 60)}h ${String(value % 60).padStart(2, '0')}m`
type DailyRow = Awaited<ReturnType<typeof client.attendance.punches.preview>>['daily']['items'][number]

export function PunchImportDrawer({ file, onClose }: { file: File; onClose: () => void }) {
  const [key] = useState(() => crypto.randomUUID())
  const [view, setView] = useState<'daily' | 'source'>('daily')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [onlyReview, setOnlyReview] = useState(false)
  const searchTerm = useDeferredValue(search)
  const cache = useQueryClient()
  // the background recalculation shows at the top of the page at once (2026-12-15)
  const refresh = () => { void cache.invalidateQueries({ queryKey: orpc.attendance.key(), refetchType: 'none' }); void cache.invalidateQueries({ queryKey: orpc.attendance.recalculations.key() }) }
  const upload = useMutation(orpc.attendance.punches.upload.mutationOptions({ onSuccess: refresh }))
  // A key of its own, outside the attendance queries: the page's other refreshes never read the file again, and nothing
  // is read during the import - a 76,000-row review keeps the server busy for most of a minute (2026-12-15: one asked for
  // during an import starved it past its time limit). Only a page, search or filter change reads it again.
  const preview = useQuery({ ...orpc.attendance.punches.preview.queryOptions({ input: { file, page, search: searchTerm, onlyReview } }), queryKey: ['punch-import-review', key, page, searchTerm, onlyReview], placeholderData: keepPreviousData, retry: false, staleTime: Infinity, enabled: !upload.isPending && !upload.data })
  const retry = useMutation(orpc.attendance.punches.recalculate.mutationOptions({ onSuccess: refresh }))
  const p = preview.data, saved = upload.data
  const queued = saved?.queued || retry.data?.queued
  const calculated = saved?.recalculated || retry.data?.recalculated
  return <FormDrawer title={saved ? 'Import complete' : 'Review daily In & Out'} description={file.name} width={1080} dirty={!saved} busy={upload.isPending} onClose={onClose}
    footer={<><DrawerCancel disabled={upload.isPending}>{saved ? 'Done' : 'Cancel'}</DrawerCancel>{!saved && <Button variant="gold" disabled={!p?.ready || preview.isFetching || upload.isPending} onClick={() => p && upload.mutate({ file, reviewToken: p.reviewToken })}>
      {upload.isPending ? <><LoaderCircle aria-hidden className="size-4 animate-spin" />Importing…</> : preview.isPending || preview.isFetching ? 'Checking file…' : p?.ready ? `Import ${number(p.ready)} punches` : 'No new punches'}<ArrowRight aria-hidden className="size-4" />
    </Button>}</>}>
    <div className="space-y-4">
      <ol aria-label="Import progress" className="flex items-center gap-2 text-xs text-muted-foreground"><li className="flex items-center gap-1.5"><Check aria-hidden className="size-3.5" />Choose file</li><ArrowRight aria-hidden className="size-3.5" /><li aria-current={!saved ? 'step' : undefined} className={!saved ? 'font-medium text-foreground' : ''}>Review days</li><ArrowRight aria-hidden className="size-3.5" /><li aria-current={saved ? 'step' : undefined} className={saved ? 'font-medium text-foreground' : ''}>Import</li></ol>
      <FormError error={preview.error ?? upload.error ?? retry.error} />
      {preview.isPending && <PunchImportSkeleton />}
      {saved && <section role="status" className="space-y-2 rounded-2xl bg-positive/10 p-3 text-sm"><p className="flex items-center gap-2 font-medium"><ShieldCheck aria-hidden className="size-4 text-positive-ink" />{number(saved.added)} punches stored. {number(saved.duplicates)} duplicates skipped.</p><p>{queued ? 'Attendance is being recalculated in the background - its progress shows at the top of Attendance setup; you can close this.' : calculated ? 'Open attendance days recalculated; locked results were preserved.' : 'The raw rows are safe. Retry the attendance calculation; do not import again.'}</p>{!calculated && !queued && <Button variant="secondary" disabled={retry.isPending} onClick={() => retry.mutate({ uploadId: saved.uploadId })}><RefreshCw aria-hidden className="size-4" />{retry.isPending ? 'Recalculating…' : 'Retry attendance calculation'}</Button>}</section>}
      {p && <>
        <section className="rounded-2xl bg-linear-to-br from-hero via-hero to-foreground/90 p-4 text-hero-foreground">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-start gap-3"><FileSpreadsheet aria-hidden className="mt-0.5 size-5 shrink-0 text-hero-muted" /><div><p className="font-medium">{p.from ? `${dateLabel(p.from)} – ${dateLabel(p.to!)}` : 'No readable days within scope'}</p><p className="mt-1 text-xs text-hero-muted">{number(p.daily.all)} work days · {number(p.employees)} employee{p.employees === 1 ? '' : 's'} · {number(p.rowCount)} source rows</p></div></div></div>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-t border-hero-foreground/10 pt-3 text-xs">{([['New', p.ready], ['Duplicates', p.duplicates], ['Blocked', p.skipped]] as const).map(([label, value]) => <div key={label} className="flex items-baseline gap-2"><dd className="text-lg font-medium tabular-nums">{number(value)}</dd><dt className="text-hero-muted">{label}</dt></div>)}</dl>
        </section>
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="inline-flex rounded-full bg-surface-2 p-1" aria-label="Import review views"><Button variant={view === 'daily' ? 'default' : 'ghost'} className="min-h-9 rounded-full text-xs" aria-pressed={view === 'daily'} onClick={() => setView('daily')}>Daily In &amp; Out</Button><Button variant={view === 'source' ? 'default' : 'ghost'} className="min-h-9 rounded-full text-xs" aria-pressed={view === 'source'} onClick={() => setView('source')}>Source issues ({number(p.issueCount)})</Button></div><ExportButton className="[&_button]:min-w-0 [&_button]:px-3" title="Export daily In/Out and every source row" load={() => client.attendance.punches.exportReview({ file })} /></div>
        {view === 'daily' ? <section className="space-y-3" aria-busy={preview.isFetching}>
          <div className="flex flex-wrap items-center justify-between gap-2"><label className="relative min-w-0 flex-1 sm:max-w-72"><Search aria-hidden className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Find employee in daily review" className="h-9 rounded-full pl-9" placeholder="Find employee or code" value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} /></label><Button variant={onlyReview ? 'default' : 'secondary'} className="min-h-9 rounded-full text-xs" aria-pressed={onlyReview} onClick={() => { setOnlyReview(v => !v); setPage(1) }}>Needs review {number(p.daily.needsReview)}</Button></div>
          <p className="text-xs text-muted-foreground">First In and last Out use labelled punches. Unclear days show no worked hours. Overnight Out stays with its shift.</p>
          {!p.daily.items.length && <p className="rounded-xl bg-surface-2 p-4 text-sm text-muted-foreground">{p.daily.all ? 'No days match this filter.' : 'No matched work days to calculate. Open Source issues to correct the file.'}</p>}
          <div className="hidden md:block"><Table><TableHeader><TableRow>{['Employee', 'Work date', 'First In', 'Last Out', 'Worked', 'Check', 'Punches'].map(label => <TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader><TableBody>{p.daily.items.map(row => <DailyTableRow key={`${row.employeeCode}:${row.date}:${row.shift}`} row={row} />)}</TableBody></Table></div>
          <ul className="divide-y divide-border/60 md:hidden">{p.daily.items.map(row => <DailyPhoneRow key={`${row.employeeCode}:${row.date}:${row.shift}`} row={row} />)}</ul>
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><p>{number(p.daily.total)} days · page {p.daily.page} of {p.daily.pages}</p><div className="flex gap-1"><Button size="icon" variant="ghost" aria-label="Previous review page" disabled={p.daily.page <= 1 || preview.isFetching} onClick={() => setPage(p.daily.page - 1)}><ChevronLeft aria-hidden className="size-4" /></Button><Button size="icon" variant="ghost" aria-label="Next review page" disabled={p.daily.page >= p.daily.pages || preview.isFetching} onClick={() => setPage(p.daily.page + 1)}><ChevronRight aria-hidden className="size-4" /></Button></div></div>
        </section> : <section className="space-y-2"><p className="text-xs text-muted-foreground">{number(p.issues.length)} of {number(p.issueCount)} review notes. Export includes every source row.</p>{!p.issues.length && <p className="py-4 text-sm">No source issues found.</p>}<ol className="divide-y divide-border/60">{p.issues.map(row => <li key={row.rowNumber} className="space-y-1.5 py-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><p><span className="text-muted-foreground">Row {row.rowNumber}</span>{row.employeeCode && <span className="ml-2 font-medium">{row.employeeCode}</span>}</p><Pill tone={row.status === 'DUPLICATE' ? 'neutral' : 'warning'}>{row.status === 'READY' ? 'Unknown label' : row.status === 'DUPLICATE' ? 'Duplicate' : row.status === 'UNMATCHED' ? 'Unmatched code' : row.status === 'CONFLICT' ? 'Conflicting evidence' : row.status === 'BLOCKED' ? 'Blocked' : 'Invalid row'}</Pill></div>{row.time && <p className="break-words text-xs tabular-nums">{row.time} · {row.direction === 'IN' ? 'In' : row.direction === 'OUT' ? 'Out' : 'Unknown'}{row.device ? ` · ${row.device}` : ''}</p>}<p className="text-xs text-muted-foreground">{row.message}</p></li>)}</ol></section>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2"><details className="text-xs text-muted-foreground"><summary className="min-h-9 cursor-pointer py-2">How this import works</summary><p className="max-w-prose pb-2">{PUNCH_IMPORT_HELP} Worked hours are a punch preview using the shift break, not a final paid-attendance or payroll result. HR corrections and approved leave still take precedence.</p></details>{!saved && <Button variant="ghost" className="min-h-9 text-xs" disabled={preview.isFetching || upload.isPending} onClick={() => { upload.reset(); void preview.refetch() }}><RefreshCw aria-hidden className="size-3.5" />{preview.isFetching ? 'Checking…' : 'Check again'}</Button>}</div>
      </>}
    </div>
  </FormDrawer>
}

function CheckState({ row }: { row: DailyRow }) {
  return <div className="space-y-1"><Pill tone={row.status === 'READY' ? 'positive' : 'warning'}>{row.status === 'READY' ? 'Complete pair' : 'Needs review'}</Pill>{row.reason && <p className="text-xs text-muted-foreground">{row.reason}</p>}{row.locked && <p className="text-xs text-muted-foreground">Locked · no change</p>}</div>
}
function Evidence({ row }: { row: DailyRow }) {
  return <div className="rounded-xl bg-surface-2 p-3"><p className="mb-2 text-xs text-muted-foreground">{row.shift} · {row.timezone} · {row.punchCount} punches{row.punchCount > row.punches.length ? ` (first ${row.punches.length} shown)` : ''}</p><ol className="grid gap-1.5 text-xs sm:grid-cols-2">{row.punches.map((p, i) => <li key={i} className="flex items-baseline gap-2"><span className="font-medium tabular-nums">{p.time}</span><span>{p.direction === 'IN' ? 'In' : p.direction === 'OUT' ? 'Out' : p.direction === 'UNKNOWN' ? 'Unknown' : 'Historical'}</span><span className="min-w-0 truncate text-muted-foreground">{p.device ?? 'No device supplied'}</span></li>)}</ol></div>
}
function DailyTableRow({ row }: { row: DailyRow }) {
  const [open, setOpen] = useState(false)
  return <Fragment><TableRow><TableCell><p className="font-medium">{row.employee}</p><p className="text-xs text-muted-foreground">{row.employeeCode}</p></TableCell><TableCell className="whitespace-nowrap">{dateLabel(row.date)}</TableCell><TableCell className="tabular-nums">{row.inAt ?? '—'}</TableCell><TableCell className="tabular-nums">{row.outAt ?? '—'}{row.outNextDay && <span className="ml-1 text-xs text-muted-foreground">+1d</span>}</TableCell><TableCell className="whitespace-nowrap tabular-nums">{hours(row.workedMinutes)}</TableCell><TableCell><CheckState row={row} /></TableCell><TableCell><Button variant="ghost" className="min-h-9 text-xs" aria-expanded={open} aria-label={`Show punches for ${row.employeeCode} on ${row.date}`} onClick={() => setOpen(v => !v)}>{row.punchCount}<ChevronDown aria-hidden className="size-3.5" /></Button></TableCell></TableRow>{open && <TableRow><TableCell colSpan={7}><Evidence row={row} /></TableCell></TableRow>}</Fragment>
}
function DailyPhoneRow({ row }: { row: DailyRow }) {
  return <li className="space-y-3 py-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-medium">{row.employee}</p><p className="break-all text-xs text-muted-foreground">{row.employeeCode}</p><p className="mt-1 text-xs">{dateLabel(row.date)}</p></div><CheckState row={row} /></div><dl className="grid grid-cols-3 gap-3 text-sm">{([['First In', row.inAt ?? '—'], ['Last Out', `${row.outAt ?? '—'}${row.outNextDay ? ' +1d' : ''}`], ['Worked', hours(row.workedMinutes)]] as const).map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-medium tabular-nums">{value}</dd></div>)}</dl><details><summary className="min-h-9 cursor-pointer py-2 text-xs text-muted-foreground">{row.punchCount} punches · {row.shift}</summary><Evidence row={row} /></details></li>
}
