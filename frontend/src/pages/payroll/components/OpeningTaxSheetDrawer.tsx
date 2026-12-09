import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, Download, FileSpreadsheet } from 'lucide-react'
import { useState } from 'react'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { SegmentedControl } from '@/components/SegmentedControl'
import { SheetColumns } from '@/components/SheetColumns'
import { SheetColumnsSkeleton } from '@/components/skeletons/common/SheetColumnsSkeleton'
import { OpeningTaxSheetSkeleton } from '@/components/skeletons/payroll/OpeningTaxSheetSkeleton'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { client, orpc } from '@/lib/orpc'
import { columnOf, type SheetChoice } from '@/lib/sheet-columns'
import { cn, downloadFile, formatMoney } from '@/lib/utils'
import { REPLACE_HINT, REPLACE_LABEL, TAX_SHEET_ITEM_HEADS, TAX_SHEET_ITEM_WIDTHS, TAX_SHEET_NOTE, TAX_SHEET_OUTCOME, TAX_SHEET_TILES, TAX_SHEET_TITLE, TAX_SHEET_USE, TAX_SHEET_USE_HELP, type TaxSheetUse } from './opening-tax-sheet-labels'
import { MONTHS, taxYearLabel } from './statutory-labels'

type ItemFilter = 'PROBLEM' | 'SKIPPED' | 'ALL'
const formatFileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.ceil(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`
const monthLabel = (date: Date) => `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`

// Opening tax figures at the cut-over, everyone at once (2026-12-09): the old payroll's sheet, as it is. Three steps:
// choose the sheet and the last month its figures cover (the tax year is the one chosen on the tab); say what each
// column is (the employee number, the name, the taxable income, the income tax deducted, not used); check every row -
// loaded, replacing, already there, left out with why, or to correct - and save: all the rows that can be loaded, or
// nothing while any row is to correct. Payroll Edit over each person's whole company, never one's own (the server
// checks every row).
export function OpeningTaxSheetDrawer({ taxYearFrom, onClose }: { taxYearFrom: Date; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [sheet, setSheet] = useState<string | undefined>(undefined)
  const [through, setThrough] = useState('')
  const [note, setNote] = useState('')
  const [replaceExisting, setReplaceExisting] = useState(false)
  const [choices, setChoices] = useState<Record<number, SheetChoice>>({})
  const [filter, setFilter] = useState<ItemFilter>('ALL')
  const [reportError, setReportError] = useState<string | null>(null)
  const read = useMutation(
    orpc.payroll.taxOpenings.sheetRead.mutationOptions({
      // what each column probably is, for HR to confirm or change
      onSuccess: (data) => setChoices(Object.fromEntries(data.columns.map((c) => [c.index, c.suggested ?? '']))),
    }),
  )
  const check = useMutation(orpc.payroll.taxOpenings.sheetCheck.mutationOptions())
  const save = useMutation(
    orpc.payroll.taxOpenings.sheetCheck.mutationOptions({
      // saved = how many people; null = nothing was saved (something is to correct now - the fresh rows show unfiltered)
      onSuccess: (data) => {
        if (data.saved !== null) void queryClient.invalidateQueries({ queryKey: orpc.payroll.taxOpenings.key() })
        else setFilter('ALL')
      },
    }),
  )
  const result = save.data ?? check.data
  const saved = typeof save.data?.saved === 'number'
  // a save that saved nothing: the sheet or the records changed since the check
  const notSaved = !!save.data && save.data.saved === null
  const busy = read.isPending || check.isPending || save.isPending

  // any change of what is sent clears the check - it must be checked again before it can be saved
  const again = () => {
    check.reset()
    save.reset()
    setFilter('ALL')
    setReportError(null)
  }
  const choose = (picked: File | null, sheetName?: string) => {
    setFile(picked)
    setSheet(sheetName)
    setChoices({})
    read.reset()
    again()
    if (picked) read.mutate({ file: picked, ...(sheetName && { sheet: sheetName }) })
  }
  // the months of the tax year: April .. March
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(taxYearFrom.getUTCFullYear(), 3 + i, 1)))
  // the columns with values - an empty one needs no use
  const shown = read.data?.columns.filter((c) => c.filled > 0) ?? []
  const unsaid = shown.filter((c) => !choices[c.index]).length
  const input = () => ({
    file: file!,
    ...(sheet && { sheet }),
    taxYearFrom,
    throughPayMonth: new Date(Number(through)),
    note: note.trim() || null,
    replaceExisting,
    // no salary components here - every choice is a plain use
    columns: shown.map((c) => columnOf<TaxSheetUse>(c.index, choices[c.index]!) as { index: number; use: TaxSheetUse }),
  })
  const ready = !!file && !!read.data && !!through && unsaid === 0 && shown.length > 0
  const toLoad = result ? result.counts.ready + result.counts.replaces : 0
  const canSave = !!result && !saved && result.fileProblems.length === 0 && result.counts.problems === 0 && toLoad > 0
  const items = (result?.items ?? []).filter((i) => filter === 'ALL' || i.outcome === filter)
  const tiles = result ? [result.counts.ready, result.counts.replaces, result.counts.same, result.counts.skipped, result.counts.problems] : []

  return (
    <FormDrawer
      onClose={onClose}
      dirty={!!file && !saved}
      busy={save.isPending}
      width={860}
      title={TAX_SHEET_TITLE}
      description={TAX_SHEET_NOTE}
      footer={
        <>
          <DrawerCancel disabled={save.isPending}>{saved ? 'Close' : 'Cancel'}</DrawerCancel>
          {!saved && !canSave && (
            <Button variant="gold" disabled={!ready || busy} onClick={() => { again(); check.mutate(input()) }}>
              {check.isPending ? 'Checking…' : 'Check the sheet'}
            </Button>
          )}
          {canSave && (
            <Button variant="gold" disabled={busy} onClick={() => save.mutate({ ...input(), save: true })}>
              {save.isPending ? 'Saving…' : `Load ${plural(toLoad, 'person', 'people')}`}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        <ol className="space-y-3">
          <li className="flex items-start gap-3 rounded-2xl bg-surface-2/40 p-3.5 sm:p-4">
            <Step n={1} />
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <p className="text-sm font-medium">Choose the old payroll’s sheet, as it is</p>
                <p className="text-sm font-medium tabular-nums">Tax year {taxYearLabel(taxYearFrom)}</p>
              </div>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-3.5 py-2.5 text-sm transition-colors hover:border-foreground/40">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted-foreground"><FileSpreadsheet className="size-4" aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">{file ? file.name : 'Choose an .xlsx workbook'}</span>
                  <span className="block text-xs text-muted-foreground">{file ? `${formatFileSize(file.size)} · Click to replace` : 'One row per employee with the figures of the tax year so far · up to 5,000 rows · nothing is saved until you say so'}</span>
                </span>
                <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" disabled={busy} onChange={(e) => { choose(e.target.files?.[0] ?? null); e.target.value = '' }} />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ots-through">Figures up to and including</Label>
                  <NativeSelect id="ots-through" className="w-full [&_select]:h-9" value={through} disabled={busy || saved} aria-required onChange={(e) => { setThrough(e.target.value); again() }}>
                    <NativeSelectOption value="">Choose the last month covered</NativeSelectOption>
                    {months.map((m) => <NativeSelectOption key={m.getTime()} value={String(m.getTime())}>{monthLabel(m)}</NativeSelectOption>)}
                  </NativeSelect>
                  <p className="text-xs text-muted-foreground">Pay runs of the months after it in this system are added on top.</p>
                </div>
                {read.data && read.data.sheets.length > 1 && (
                  <div className="space-y-1.5">
                    <Label htmlFor="ots-sheet">Sheet of the workbook</Label>
                    <NativeSelect id="ots-sheet" className="w-full [&_select]:h-9 [&_select]:truncate" value={read.data.sheet} disabled={busy || saved} onChange={(e) => choose(file, e.target.value)}>
                      {read.data.sheets.map((s) => <NativeSelectOption key={s} value={s}>{s}</NativeSelectOption>)}
                    </NativeSelect>
                  </div>
                )}
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="ots-note">Note <span className="font-normal text-muted-foreground">(optional)</span></Label>
                  <Input id="ots-note" className="h-9" maxLength={500} placeholder="e.g. greytHR April - October" value={note} disabled={busy || saved} onChange={(e) => { setNote(e.target.value); again() }} />
                </div>
              </div>
              <label className="flex min-h-9 cursor-pointer items-start gap-2 text-sm">
                <Checkbox className="mt-0.5" checked={replaceExisting} disabled={busy || saved} onCheckedChange={(on) => { setReplaceExisting(on === true); again() }} />
                <span className="min-w-0">
                  <span className="block font-medium">{REPLACE_LABEL}</span>
                  <span className="block text-xs text-muted-foreground">{REPLACE_HINT}</span>
                </span>
              </label>
            </div>
          </li>

          {(read.isPending || read.data) && (
            <li className="flex items-start gap-3 rounded-2xl bg-surface-2/40 p-3.5 sm:p-4">
              <Step n={2} />
              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">Say what each column is</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">{TAX_SHEET_USE_HELP}</p>
                </div>
                {read.isPending ? (
                  <SheetColumnsSkeleton label="Reading the sheet" />
                ) : read.data && (
                  <>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Sheet “{read.data.sheet}” · headings in row {read.data.headingRow} · {plural(read.data.rows, 'row', 'rows')}
                      {unsaid > 0 && <span className="text-warning-ink"> · {plural(unsaid, 'column', 'columns')} still to say</span>}
                    </p>
                    <SheetColumns
                      columns={shown}
                      choices={choices}
                      uses={TAX_SHEET_USE}
                      groups={[]}
                      disabled={busy || saved}
                      onChoose={(index, choice) => { setChoices((old) => ({ ...old, [index]: choice })); again() }}
                    />
                  </>
                )}
              </div>
            </li>
          )}
        </ol>

        <FormError error={read.error ?? check.error ?? save.error} />
        {(check.isPending || save.isPending) && !result && <OpeningTaxSheetSkeleton label="Checking the rows" />}

        {result && !check.isPending && (
          <section aria-label="Result of the check" className="space-y-3">
            {notSaved && <p role="alert" className="rounded-2xl bg-warning/10 px-4 py-2.5 text-xs leading-relaxed text-warning-ink sm:text-sm">Nothing was saved - something changed since the check. This is how the sheet stands now.</p>}
            {result.fileProblems.length > 0 ? (
              <div role="alert" className="space-y-1.5 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-negative-ink">
                <p className="flex items-center gap-2 font-medium"><CircleAlert className="size-4 shrink-0" aria-hidden />The columns are not complete yet - no row was checked</p>
                <ul className="list-disc space-y-0.5 pl-6 text-xs leading-relaxed">{result.fileProblems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
              </div>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-2 border-y border-border/60 py-3 sm:grid-cols-5">
                  {TAX_SHEET_TILES.map((tile, i) => {
                    // the people about to be loaded stand out once the sheet can be saved
                    const lit = canSave && i < 2 && tiles[i]! > 0
                    return (
                      <div key={tile} className={cn('rounded-2xl px-3 py-2 last:col-span-2 sm:last:col-span-1', lit ? 'bg-hero text-hero-foreground' : 'bg-surface-2/60')}>
                        <dt className={cn('text-xs', lit ? 'text-hero-foreground/75' : 'text-muted-foreground')}>{tile}</dt>
                        <dd className={cn('mt-0.5 text-2xl font-light tabular-nums', i === 4 && tiles[i]! > 0 && 'text-negative-ink')}>{tiles[i]!.toLocaleString('en-IN')}</dd>
                      </div>
                    )
                  })}
                </dl>
                <div className={cn('flex flex-wrap items-start gap-2.5 rounded-2xl px-4 py-3 text-sm', result.counts.problems ? 'bg-destructive/10 text-negative-ink' : 'bg-positive/10 text-positive-ink')}>
                  {result.counts.problems ? <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />}
                  <span className="min-w-0 flex-1 basis-56 text-xs leading-relaxed sm:text-sm">
                    {saved
                      ? `Loaded the opening figures of ${plural(save.data!.saved!, 'person', 'people')}.${result.counts.skipped ? ` ${plural(result.counts.skipped, 'row was', 'rows were')} left out - see why below.` : ''}`
                      : result.counts.problems
                        ? `${plural(result.counts.problems, 'row is', 'rows are')} to correct - nothing can be loaded until they are. Correct them in the sheet and choose the file again.`
                        : toLoad
                          ? `${plural(toLoad, 'person', 'people')} can be loaded${result.counts.replaces ? ` (${result.counts.replaces.toLocaleString('en-IN')} replacing the figures there)` : ''}.${result.counts.skipped ? ` ${plural(result.counts.skipped, 'row is', 'rows are')} left out.` : ''}`
                          : `Nothing to load${result.counts.same ? ` - ${plural(result.counts.same, 'person already has', 'people already have')} the same figures` : ''}.`}
                    {toLoad > 0 && !result.counts.problems && ` The rows ${saved ? 'loaded' : 'to load'} add up to ${formatMoney(result.totals.taxableIncome, 'INR')} taxable income and ${formatMoney(result.totals.taxDeducted, 'INR')} income tax deducted.`}
                    {result.rounded > 0 && ` ${plural(result.rounded, 'amount had paise and was', 'amounts had paise and were')} rounded to the rupee.`}
                    {result.matchedByNumber > 0 && ` ${plural(result.matchedByNumber, 'number was found with the leading zeros apart, confirmed by the name.', 'numbers were found with the leading zeros apart, each confirmed by the name.')}`}
                  </span>
                  <Button variant="secondary" size="sm" className="min-h-9 shrink-0 rounded-full" disabled={busy} onClick={() => { setReportError(null); void downloadFile(() => client.payroll.taxOpenings.sheetReport(input()), setReportError) }}>
                    <Download className="size-3.5" aria-hidden /> Every row (Excel)
                  </Button>
                </div>
                {reportError && <p role="alert" className="text-xs text-negative-ink">{reportError}</p>}
                {result.items.length > 0 && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <SegmentedControl
                        label="Filter the rows"
                        value={filter}
                        onChange={setFilter}
                        options={[
                          { value: 'ALL', label: `All listed (${result.items.length})` },
                          ...(result.counts.problems > 0 ? [{ value: 'PROBLEM' as const, label: `To correct (${result.counts.problems})` }] : []),
                          ...(result.counts.skipped > 0 ? [{ value: 'SKIPPED' as const, label: `Left out (${result.counts.skipped})` }] : []),
                        ]}
                      />
                      {result.itemsLeftOut > 0 && <span className="text-xs text-muted-foreground tabular-nums">{result.itemsLeftOut.toLocaleString('en-IN')} more in the Excel list</span>}
                    </div>
                    <div className="max-h-[420px] overflow-auto rounded-2xl border border-border/80 bg-card">
                      <Table aria-label="Rows to look at" className="min-w-[720px] table-fixed text-[13px]">
                        <TableHeader className="sticky top-0 z-10 bg-surface-2">
                          <TableRow>{TAX_SHEET_ITEM_HEADS.map((h, i) => <TableHead key={h} style={{ width: TAX_SHEET_ITEM_WIDTHS[i] }} className="h-8 px-3 text-xs">{h}</TableHead>)}</TableRow>
                        </TableHeader>
                        <TableBody>
                          {items.map((item) => (
                            <TableRow key={item.rowNumber} className="align-top">
                              <TableCell className="px-3 py-1.5 text-muted-foreground tabular-nums">{item.rowNumber}</TableCell>
                              <TableCell className="px-3 py-1.5">
                                <p className="truncate font-medium">{item.employee?.name ?? (item.typed || '—')}</p>
                                <p className="truncate text-xs text-muted-foreground tabular-nums" title={item.employee && item.employee.employeeCode !== item.typed.toUpperCase() ? `Written ${item.typed} in the sheet` : undefined}>{item.employee ? `${item.employee.employeeCode}${item.employee.employeeCode !== item.typed.toUpperCase() ? ` · written ${item.typed}` : ''}` : item.typed ? 'as written in the sheet' : 'no number'}</p>
                              </TableCell>
                              <TableCell className="px-3 py-1.5"><Pill tone={TAX_SHEET_OUTCOME[item.outcome][1]} className="py-0.5">{TAX_SHEET_OUTCOME[item.outcome][0]}</Pill></TableCell>
                              <TableCell className="px-3 py-1.5 text-xs leading-relaxed whitespace-normal break-words text-muted-foreground">{item.notes.map((note) => <p key={note}>{note}</p>)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </FormDrawer>
  )
}

function Step({ n }: { n: number }) {
  return <span className="grid size-7 shrink-0 place-items-center rounded-full bg-gold-soft text-xs font-semibold tabular-nums">{n}</span>
}
