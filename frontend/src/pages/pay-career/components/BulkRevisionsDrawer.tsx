import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, Download, FileSpreadsheet, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { SegmentedControl } from '@/components/SegmentedControl'
import { SheetColumns } from '@/components/SheetColumns'
import { SheetColumnsSkeleton } from '@/components/skeletons/common/SheetColumnsSkeleton'
import { BulkRevisionsCheckSkeleton } from '@/components/skeletons/pay-career/BulkRevisionsSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { client, orpc } from '@/lib/orpc'
import { columnOf, componentChoice, type SheetChoice } from '@/lib/sheet-columns'
import { cn, downloadFile, formatDate, formatMoney, fromDateInput } from '@/lib/utils'
import {
  BULK_ITEM_HEADS,
  BULK_ITEM_WIDTHS,
  BULK_OUTCOME,
  BULK_RESULT_TILES,
  BULK_REVISION_NOTE,
  BULK_REVISION_TITLE,
  BULK_USE,
  type BulkUse,
} from './bulk-revisions-labels'

type ItemFilter = 'PROBLEM' | 'LEFT_OUT' | 'ALL'
const formatFileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.ceil(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`

// Bulk annual increments from HR's Excel workbook: dry-run check first, then submit one SALARY_REVISION
// request per ready employee through their company's existing approval chain.
export function BulkRevisionsDrawer({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [sheet, setSheet] = useState<string | undefined>(undefined)
  const [from, setFrom] = useState('')
  const [reason, setReason] = useState('')
  const [choices, setChoices] = useState<Record<number, SheetChoice>>({})
  const [filter, setFilter] = useState<ItemFilter>('ALL')
  const [reportError, setReportError] = useState<string | null>(null)

  const read = useMutation(
    orpc.jobChanges.bulkRevisions.read.mutationOptions({
      onSuccess: (data) =>
        setChoices(
          Object.fromEntries(
            data.columns.map((c) => [
              c.index,
              c.suggested ? (c.suggested.use === 'COMPONENT' ? componentChoice(c.suggested.salaryComponentId!) : c.suggested.use) : '',
            ]),
          ),
        ),
    }),
  )
  const check = useMutation(orpc.jobChanges.bulkRevisions.check.mutationOptions())
  const save = useMutation(
    orpc.jobChanges.bulkRevisions.check.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: orpc.jobChanges.key() })
        void queryClient.invalidateQueries({ queryKey: orpc.approvals.key() })
        void queryClient.invalidateQueries({ queryKey: orpc.employees.key() })
      },
    }),
  )

  const result = save.data ?? check.data
  const saved = typeof save.data?.saved === 'number'
  const busy = read.isPending || check.isPending || save.isPending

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

  const shown = read.data?.columns.filter((c) => c.filled > 0) ?? []
  const unsaid = shown.filter((c) => !choices[c.index]).length
  const defaultDay = fromDateInput(from)
  const trimmedReason = reason.trim()
  const hasEffectiveCol = shown.some((c) => choices[c.index] === 'EFFECTIVE_FROM')
  const hasReasonCol = shown.some((c) => choices[c.index] === 'REASON')

  const input = () => ({
    file: file!,
    ...(sheet && { sheet }),
    ...(defaultDay && { effectiveFrom: defaultDay }),
    ...(trimmedReason && { reason: trimmedReason }),
    columns: shown.map((c) => columnOf<BulkUse | 'COMPONENT'>(c.index, choices[c.index]!)),
  })

  const readyToCheck =
    !!file &&
    !!read.data &&
    unsaid === 0 &&
    shown.length > 0 &&
    (Boolean(defaultDay) || hasEffectiveCol) &&
    (Boolean(trimmedReason) || hasReasonCol)

  const leftOutCount = result ? result.counts.skipped + result.counts.same : 0
  const readyCount = result ? result.counts.ready : 0
  const canSave = !!result && !saved && result.fileProblems.length === 0 && result.counts.problems === 0 && readyCount > 0
  const items = (result?.items ?? []).filter((i) =>
    filter === 'ALL' ? true : filter === 'PROBLEM' ? i.outcome === 'PROBLEM' : i.outcome === 'SKIPPED' || i.outcome === 'SAME',
  )
  const tiles = result ? [result.rows, readyCount, leftOutCount, result.counts.problems] : []
  const deltaMonthly = result && result.comparableCurrentCount > 0 ? result.monthlyTotal - result.currentMonthlyTotal : null

  return (
    <FormDrawer
      onClose={onClose}
      dirty={!!file && !saved}
      busy={save.isPending}
      width={880}
      title={
        <span className="inline-flex items-center gap-1.5">
          {BULK_REVISION_TITLE}
          <InfoTip label="How bulk increments work">
            <p className="font-medium text-foreground">Per-employee approval chains</p>
            <p className="mt-1">
              Each ready row creates a Salary revision change request routed through that employee&apos;s company approval chain. Existing pay only updates after approval and once the effective date arrives.
            </p>
            <p className="mt-2">
              Employees who already have an open change, left the company, are outside your scope, or match their current pay are left out without blocking valid rows. Map Monthly total or Annual fixed CTC so every breakup matches your sheet total.
            </p>
          </InfoTip>
        </span>
      }
      description={BULK_REVISION_NOTE}
      footer={
        <>
          <DrawerCancel disabled={save.isPending}>{saved ? 'Close' : 'Cancel'}</DrawerCancel>
          {!saved && !canSave && (
            <Button variant="gold" disabled={!readyToCheck || busy} onClick={() => { again(); check.mutate(input()) }}>
              {check.isPending ? 'Checking…' : 'Check the sheet'}
            </Button>
          )}
          {canSave && (
            <Button variant="gold" disabled={busy} onClick={() => save.mutate({ ...input(), save: true })}>
              {save.isPending ? 'Submitting…' : `Submit ${plural(readyCount, 'revision', 'revisions')}`}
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
              <p className="text-sm font-medium">Choose HR’s increment sheet &amp; defaults</p>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-3.5 py-2.5 text-sm transition-colors hover:border-foreground/40">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted-foreground"><FileSpreadsheet className="size-4" aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">{file ? file.name : 'Choose an .xlsx workbook'}</span>
                  <span className="block text-xs text-muted-foreground">
                    {file ? `${formatFileSize(file.size)} · Click to replace` : 'One row per employee with revised monthly breakup · up to 2,000 rows · dry-run before submitting'}
                  </span>
                </span>
                <input
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    choose(e.target.files?.[0] ?? null)
                    e.target.value = ''
                  }}
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="br-from">Default effective from</Label>
                  <Input
                    id="br-from"
                    type="date"
                    className="h-9"
                    value={from}
                    disabled={busy || saved}
                    onChange={(e) => {
                      setFrom(e.target.value)
                      again()
                    }}
                  />
                  <p className="text-xs text-muted-foreground">
                    {hasEffectiveCol ? 'Used when a row leaves Effective from blank.' : 'Applies to every row unless you map an Effective from column.'}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="br-reason">Default reason</Label>
                  <Input
                    id="br-reason"
                    type="text"
                    maxLength={500}
                    placeholder="e.g. Annual increment FY 2026-27"
                    className="h-9"
                    value={reason}
                    disabled={busy || saved}
                    onChange={(e) => {
                      setReason(e.target.value)
                      again()
                    }}
                  />
                  <p className="text-xs text-muted-foreground">
                    {hasReasonCol ? 'Used when a row leaves Reason blank.' : 'Shown in approvals and change history unless mapped in Excel.'}
                  </p>
                </div>
                {read.data && read.data.sheets.length > 1 && (
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="br-sheet">Sheet of the workbook</Label>
                    <NativeSelect
                      id="br-sheet"
                      className="w-full [&_select]:h-9 [&_select]:truncate"
                      value={read.data.sheet}
                      disabled={busy || saved}
                      onChange={(e) => choose(file, e.target.value)}
                    >
                      {read.data.sheets.map((s) => (
                        <NativeSelectOption key={s} value={s}>{s}</NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </div>
                )}
              </div>
            </div>
          </li>

          {(read.isPending || read.data) && (
            <li className="flex items-start gap-3 rounded-2xl bg-surface-2/40 p-3.5 sm:p-4">
              <Step n={2} />
              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-medium">Say what each column is</p>
                  <InfoTip label="Required columns for bulk increments">
                    Pick Employee code, each revised monthly salary component, and either Monthly breakup total or Annual fixed CTC. Empty columns are skipped automatically. Leading-zero number matching requires Employee name too.
                  </InfoTip>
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
                      uses={BULK_USE}
                      groups={[{ label: 'Salary component (revised monthly amount)', components: read.data.components }]}
                      disabled={busy || saved}
                      onChoose={(index, choice) => {
                        setChoices((old) => ({ ...old, [index]: choice }))
                        again()
                      }}
                    />
                  </>
                )}
              </div>
            </li>
          )}
        </ol>

        <FormError error={read.error ?? check.error ?? save.error} />
        {(check.isPending || save.isPending) && !result && (
          <BulkRevisionsCheckSkeleton label={save.isPending ? 'Submitting salary revisions' : 'Checking the rows'} />
        )}

        {result && !check.isPending && (
          <section aria-label="Result of the check" className="space-y-3">
            {result.fileProblems.length > 0 ? (
              <div role="alert" className="space-y-1.5 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-negative-ink">
                <p className="flex items-center gap-2 font-medium"><CircleAlert className="size-4 shrink-0" aria-hidden />The setup is incomplete yet - no row was checked</p>
                <ul className="list-disc space-y-0.5 pl-6 text-xs leading-relaxed">
                  {result.fileProblems.map((problem) => <li key={problem}>{problem}</li>)}
                </ul>
              </div>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-2 border-y border-border/60 py-3 sm:grid-cols-4">
                  {BULK_RESULT_TILES.map((tile, i) => (
                    <div key={tile} className={cn('rounded-2xl px-3 py-2', i === 1 && canSave ? 'bg-hero text-hero-foreground' : 'bg-surface-2/60')}>
                      <dt className={cn('text-xs', i === 1 && canSave ? 'text-hero-foreground/75' : 'text-muted-foreground')}>{tile}</dt>
                      <dd className={cn('mt-0.5 text-2xl font-light tabular-nums', i === 3 && tiles[i]! > 0 && 'text-negative-ink')}>
                        {tiles[i]!.toLocaleString('en-IN')}
                      </dd>
                    </div>
                  ))}
                </dl>

                <div className={cn('flex flex-wrap items-start gap-2.5 rounded-2xl px-4 py-3 text-sm', result.counts.problems ? 'bg-destructive/10 text-negative-ink' : 'bg-positive/10 text-positive-ink')}>
                  {result.counts.problems ? <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />}
                  <span className="min-w-0 flex-1 basis-56 text-xs leading-relaxed sm:text-sm">
                    {saved
                      ? `Submitted ${plural(save.data!.saved!, 'salary revision', 'salary revisions')} for approval. Follow decisions in Raise a change or Approvals.${leftOutCount > 0 ? ` (${plural(leftOutCount, 'row was', 'rows were')} left out.)` : ''}`
                      : result.counts.problems
                        ? `${plural(result.counts.problems, 'row is', 'rows are')} to correct - nothing can be submitted until every problem row is fixed in the Excel file.`
                        : readyCount > 0
                          ? `${plural(readyCount, 'salary revision', 'salary revisions')} ready to submit - ${formatMoney(result.monthlyTotal, 'INR')} a month fixed CTC${deltaMonthly !== null ? ` (${deltaMonthly >= 0 ? '+' : '−'}${formatMoney(Math.abs(deltaMonthly), 'INR')} vs current pay)` : ''}.${leftOutCount > 0 ? ` ${plural(leftOutCount, 'row is', 'rows are')} left out.` : ''}`
                          : `Nothing to submit${result.counts.same ? ` - ${plural(result.counts.same, 'row already matches', 'rows already match')} current salary` : ''}.`}
                    {result.matchedByNumber > 0 && ` ${plural(result.matchedByNumber, 'employee number matched', 'employee numbers matched')} with leading zeros ignored.`}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-h-9 shrink-0 rounded-full"
                    disabled={busy}
                    onClick={() => {
                      setReportError(null)
                      void downloadFile(() => client.jobChanges.bulkRevisions.report(input()), setReportError)
                    }}
                  >
                    <Download className="size-3.5" aria-hidden /> Every row (Excel)
                  </Button>
                </div>
                {reportError && <p role="alert" className="text-xs text-negative-ink">{reportError}</p>}

                {result.wageRule && result.wageRule.aboveCount > 0 && (
                  <p role="status" className="flex items-start gap-2 rounded-2xl bg-gold-soft px-4 py-3 text-xs leading-relaxed sm:text-sm">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                      {plural(result.wageRule.aboveCount, 'revision has', 'revisions have')} more pay outside wages than the statutory wage rule allows - the excess counts as wages (a CA warning; it does not block submission):{' '}
                      {result.wageRule.above.slice(0, 6).map((a) => `row ${a.rowNumber}${a.employee ? ` (${a.employee.name})` : ''}`).join(', ')}
                      {result.wageRule.aboveCount > 6 && ` and ${(result.wageRule.aboveCount - 6).toLocaleString('en-IN')} more`}.
                    </span>
                  </p>
                )}
                {result.wageRule && result.wageRule.notEntered > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {plural(result.wageRule.notEntered, 'revision was', 'revisions were')} not checked against the wage rule - statutory share is not entered for its date yet.
                  </p>
                )}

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
                          ...(leftOutCount > 0 ? [{ value: 'LEFT_OUT' as const, label: `Left out (${leftOutCount})` }] : []),
                        ]}
                      />
                      {result.itemsLeftOut > 0 && (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {result.itemsLeftOut.toLocaleString('en-IN')} more rows in the downloadable Excel list
                        </span>
                      )}
                    </div>
                    <div className="max-h-[420px] overflow-auto rounded-2xl border border-border/80 bg-card">
                      <Table aria-label="Rows to look at" className="min-w-[680px] table-fixed text-[13px]">
                        <TableHeader className="sticky top-0 z-10 bg-surface-2">
                          <TableRow>
                            {BULK_ITEM_HEADS.map((h, i) => (
                              <TableHead key={h} style={{ width: BULK_ITEM_WIDTHS[i] }} className="h-8 px-3 text-xs">{h}</TableHead>
                            ))}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {items.map((item) => (
                            <TableRow key={item.rowNumber} className="align-top">
                              <TableCell className="px-3 py-1.5 text-muted-foreground tabular-nums">{item.rowNumber}</TableCell>
                              <TableCell className="px-3 py-1.5">
                                <p className="truncate font-medium">{item.employee?.name ?? (item.typed || '—')}</p>
                                <p
                                  className="truncate text-xs text-muted-foreground tabular-nums"
                                  title={item.employee && item.employee.employeeCode !== item.typed.toUpperCase() ? `Written ${item.typed} in the sheet` : undefined}
                                >
                                  {item.employee
                                    ? `${item.employee.employeeCode}${item.employee.employeeCode !== item.typed.toUpperCase() ? ` · written ${item.typed}` : ''}`
                                    : item.typed
                                      ? 'as written in the sheet'
                                      : 'no number'}
                                </p>
                              </TableCell>
                              <TableCell className="px-3 py-1.5 text-xs text-muted-foreground tabular-nums">
                                {item.effectiveFrom ? formatDate(item.effectiveFrom) : '—'}
                              </TableCell>
                              <TableCell className="px-3 py-1.5">
                                <Pill tone={BULK_OUTCOME[item.outcome][1]} className="py-0.5">{BULK_OUTCOME[item.outcome][0]}</Pill>
                              </TableCell>
                              <TableCell className="px-3 py-1.5 text-xs leading-relaxed whitespace-normal break-words text-muted-foreground">
                                {item.notes.map((note) => <p key={note}>{note}</p>)}
                              </TableCell>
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
