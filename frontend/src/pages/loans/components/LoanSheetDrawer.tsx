import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, Download, FileSpreadsheet } from 'lucide-react'
import { useState } from 'react'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { SegmentedControl } from '@/components/SegmentedControl'
import { SheetColumns } from '@/components/SheetColumns'
import { SheetColumnsSkeleton } from '@/components/skeletons/common/SheetColumnsSkeleton'
import { LoanSheetSkeleton } from '@/components/skeletons/loans/LoanSheetSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { client, orpc } from '@/lib/orpc'
import type { SheetChoice } from '@/lib/sheet-columns'
import { cn, downloadFile, formatMoney, toDateInput, todayDay } from '@/lib/utils'
import { FIRST_MONTH_LABEL, ITEM_HEADS, ITEM_WIDTHS, LOAN_SHEET_NOTE, LOAN_SHEET_TITLE, OUTCOME, REASON_LABEL, REPAID_UP_TO_LABEL, RESULT_TILES, TYPE_LABEL, USE, USE_HELP, WHOLE_SHEET_NOTE, WHOLE_SHEET_TITLE, type LoanSheetUse } from './loan-sheet-labels'

type ItemFilter = 'ALL' | 'PROBLEM' | 'SKIPPED' | 'SAME'
const formatFileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.ceil(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`
const inr = (amount: number) => formatMoney(amount, 'INR')
// A date input's "yyyy-mm-dd" as that calendar day, and a month input's "yyyy-mm" as the first day of that month - both
// at UTC midnight, as the API takes them; undefined while it is not a real day / month yet
function dayOf(value: string) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!parts) return undefined
  const [y, m, d] = [Number(parts[1]), Number(parts[2]), Number(parts[3])]
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : undefined
}
function monthOf(value: string) {
  const parts = /^(\d{4})-(\d{2})$/.exec(value)
  if (!parts) return undefined
  const [y, m] = [Number(parts[1]), Number(parts[2])]
  const date = new Date(Date.UTC(y, m - 1, 1))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 ? date : undefined
}

// Loans brought over from a sheet at the cut-over (the user, 2026-12-09): the old system's list of running loans, as it
// is, all at once. Choose the sheet and say why; say what each column is; what the sheet has no column for (the loan
// type, the day repaid up to, the first instalment month) is typed once for the whole sheet; check every row - brought
// over, already brought over, left out with why, or to correct - and bring them over: all the rows that can be, or
// nothing while any row is to correct. Payroll Edit over each borrower's whole company (the server checks every row;
// nobody brings over their own).
export function LoanSheetDrawer({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [sheet, setSheet] = useState<string | undefined>(undefined)
  const [reason, setReason] = useState('')
  const [choices, setChoices] = useState<Record<number, SheetChoice>>({})
  const [loanType, setLoanType] = useState('')
  const [upTo, setUpTo] = useState('')
  const [firstMonth, setFirstMonth] = useState('')
  const [filter, setFilter] = useState<ItemFilter>('ALL')
  const [reportError, setReportError] = useState<string | null>(null)
  const read = useMutation(
    orpc.loans.sheetRead.mutationOptions({
      // what each column probably is, for HR to confirm or change
      onSuccess: (data) => setChoices(Object.fromEntries(data.columns.map((c) => [c.index, c.suggested ?? '']))),
    }),
  )
  const check = useMutation(orpc.loans.sheetCheck.mutationOptions())
  const save = useMutation(orpc.loans.sheetCheck.mutationOptions({ onSuccess: (data) => { if (data.saved !== null) void queryClient.invalidateQueries({ queryKey: orpc.loans.key() }) } }))
  const result = save.data ?? check.data
  const saved = typeof save.data?.saved === 'number'
  const busy = read.isPending || check.isPending || save.isPending
  const locked = busy || saved

  // any change after a check: the result no longer says what would happen - check again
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
  // the columns with values - an empty one needs no use
  const shown = read.data?.columns.filter((c) => c.filled > 0) ?? []
  const unsaid = shown.filter((c) => !choices[c.index]).length
  const hasColumn = (use: LoanSheetUse) => shown.some((c) => choices[c.index] === use)
  // typed once for the whole sheet, each only while no column is chosen for it
  const [askType, askUpTo, askFirst] = [!hasColumn('LOAN_TYPE'), !hasColumn('REPAID_UP_TO'), !hasColumn('FIRST_RECOVERY_MONTH')]
  const today = todayDay()
  const typeId = read.data?.loanTypes.some((t) => String(t.id) === loanType) ? Number(loanType) : undefined
  const upToDay = dayOf(upTo)
  const upToValid = !!upToDay && upToDay <= today
  const firstMonthDay = monthOf(firstMonth)
  const why = reason.trim()
  const whyValid = why.length >= 2 && why.length <= 500
  const input = () => ({
    file: file!,
    ...(sheet && { sheet }),
    reason: why,
    ...(askType && typeId !== undefined && { loanTypeId: typeId }),
    ...(askUpTo && upToDay && { repaidUpTo: upToDay }),
    ...(askFirst && firstMonthDay && { firstRecoveryMonth: firstMonthDay }),
    columns: shown.map((c) => ({ index: c.index, use: choices[c.index] as LoanSheetUse })),
  })
  // what is still needed before the sheet can be checked
  const missing = !read.data
    ? []
    : [
        ...(whyValid ? [] : ['write why these loans are brought over']),
        ...(shown.length === 0 ? ['choose a sheet with values'] : unsaid > 0 ? [`say what ${plural(unsaid, 'more column is', 'more columns are')}`] : []),
        ...(askType && typeId === undefined ? ['choose the loan type'] : []),
        ...(askUpTo && !upToValid ? [upToDay ? 'the day repaid up to cannot be in the future' : 'give the day the loans were repaid up to'] : []),
        ...(askFirst && !firstMonthDay ? ['give the first instalment month'] : []),
      ]
  const ready = !!file && !!read.data && missing.length === 0
  const toLoad = result?.counts.ready ?? 0
  const canSave = !!result && !saved && result.fileProblems.length === 0 && result.counts.problems === 0 && toLoad > 0
  const items = (result?.items ?? []).filter((i) => filter === 'ALL' || i.outcome === filter)
  const tiles = result ? [result.counts.ready, result.counts.same, result.counts.skipped, result.counts.problems] : []

  return (
    <FormDrawer
      onClose={onClose}
      dirty={(!!file || !!why) && !saved}
      busy={save.isPending}
      width={860}
      title={LOAN_SHEET_TITLE}
      description={LOAN_SHEET_NOTE}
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
              {save.isPending ? 'Bringing over…' : `Bring over ${plural(toLoad, 'loan', 'loans')}`}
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
              <p className="text-sm font-medium">Choose the old system’s list of loans, as it is</p>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-3.5 py-2.5 text-sm transition-colors hover:border-foreground/40">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted-foreground"><FileSpreadsheet className="size-4" aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">{file ? file.name : 'Choose an .xlsx workbook'}</span>
                  <span className="block text-xs text-muted-foreground">{file ? `${formatFileSize(file.size)} · Click to replace` : `One row per running loan · up to ${(read.data?.maxRows ?? 5000).toLocaleString('en-IN')} rows · nothing is saved until you say so`}</span>
                </span>
                <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" disabled={busy} onChange={(e) => { choose(e.target.files?.[0] ?? null); e.target.value = '' }} />
              </label>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
                <div className="space-y-1.5">
                  <Label htmlFor="ls-reason">{REASON_LABEL}</Label>
                  <Input id="ls-reason" className="h-9" required maxLength={500} placeholder="Running in the old payroll on 30 Nov 2026" value={reason} disabled={locked} onChange={(e) => { setReason(e.target.value); again() }} />
                  <p className="text-xs text-muted-foreground">Kept on each loan brought over.</p>
                </div>
                {read.data && read.data.sheets.length > 1 && (
                  <div className="space-y-1.5">
                    <Label htmlFor="ls-sheet">Sheet of the workbook</Label>
                    <NativeSelect id="ls-sheet" className="w-full [&_select]:h-9 [&_select]:truncate" value={read.data.sheet} disabled={locked} onChange={(e) => choose(file, e.target.value)}>
                      {read.data.sheets.map((s) => <NativeSelectOption key={s} value={s}>{s}</NativeSelectOption>)}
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
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">Say what each column is</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">{USE_HELP}</p>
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
                      uses={USE}
                      groups={[]}
                      disabled={locked}
                      onChoose={(index, choice) => { setChoices((old) => ({ ...old, [index]: choice })); again() }}
                    />
                  </>
                )}
              </div>
            </li>
          )}

          {read.data && (askType || askUpTo || askFirst) && (
            <li className="flex items-start gap-3 rounded-2xl bg-surface-2/40 p-3.5 sm:p-4">
              <Step n={3} />
              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">{WHOLE_SHEET_TITLE}</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">{WHOLE_SHEET_NOTE}</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  {askType && (
                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor="ls-type">{TYPE_LABEL}</Label>
                      <NativeSelect id="ls-type" className="w-full [&_select]:h-9 [&_select]:truncate" required value={typeId === undefined ? '' : String(typeId)} disabled={locked} onChange={(e) => { setLoanType(e.target.value); again() }}>
                        <NativeSelectOption value="">Choose…</NativeSelectOption>
                        {read.data.loanTypes.map((t) => <NativeSelectOption key={t.id} value={String(t.id)}>{t.name}{t.interestRatePercent ? ` · ${t.interestRatePercent}% a year` : ''}</NativeSelectOption>)}
                      </NativeSelect>
                      {read.data.loanTypes.length === 0 && <p className="text-xs text-warning-ink">No loan type is in use yet - add one on the Loan types tab first.</p>}
                    </div>
                  )}
                  {askUpTo && (
                    <div className="space-y-1.5">
                      <Label htmlFor="ls-upto">{REPAID_UP_TO_LABEL}</Label>
                      <Input id="ls-upto" type="date" className="h-9" required max={toDateInput(today)} value={upTo} disabled={locked} onChange={(e) => { setUpTo(e.target.value); again() }} />
                      <p className={cn('text-xs', upToDay && !upToValid ? 'text-negative-ink' : 'text-muted-foreground')}>{upToDay && !upToValid ? 'This day cannot be in the future.' : 'The last day the old system’s figures count up to.'}</p>
                    </div>
                  )}
                  {askFirst && (
                    <div className="space-y-1.5">
                      <Label htmlFor="ls-first">{FIRST_MONTH_LABEL}</Label>
                      <Input id="ls-first" type="month" className="h-9" required placeholder="yyyy-mm" value={firstMonth} disabled={locked} onChange={(e) => { setFirstMonth(e.target.value); again() }} />
                      <p className="text-xs text-muted-foreground">The first pay month an instalment is taken from pay here.</p>
                    </div>
                  )}
                </div>
              </div>
            </li>
          )}
        </ol>

        {read.data && !result && !busy && missing.length > 0 && (
          <p className="text-xs text-muted-foreground">Before the sheet can be checked: {missing.join(' · ')}.</p>
        )}
        <FormError error={read.error ?? check.error ?? save.error} />
        {(check.isPending || save.isPending) && !result && <LoanSheetSkeleton label="Checking the rows" />}

        {result && !check.isPending && (
          <section aria-label="Result of the check" className="space-y-3">
            {result.fileProblems.length > 0 ? (
              <div role="alert" className="space-y-1.5 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-negative-ink">
                <p className="flex items-center gap-2 font-medium"><CircleAlert className="size-4 shrink-0" aria-hidden />The columns are not complete yet - no row was checked</p>
                <ul className="list-disc space-y-0.5 pl-6 text-xs leading-relaxed">{result.fileProblems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
              </div>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-2 border-y border-border/60 py-3 sm:grid-cols-4">
                  {RESULT_TILES.map((tile, i) => (
                    <div key={tile} className={cn('rounded-2xl px-3 py-2', i === 0 && canSave ? 'bg-hero text-hero-foreground' : 'bg-surface-2/60')}>
                      <dt className={cn('text-xs', i === 0 && canSave ? 'text-hero-foreground/75' : 'text-muted-foreground')}>{tile}</dt>
                      <dd className={cn('mt-0.5 text-2xl font-light tabular-nums', i === 3 && tiles[i]! > 0 && 'text-negative-ink')}>{tiles[i]!.toLocaleString('en-IN')}</dd>
                    </div>
                  ))}
                </dl>
                <div role={saved ? 'status' : undefined} className={cn('flex flex-wrap items-start gap-2.5 rounded-2xl px-4 py-3 text-sm', result.counts.problems ? 'bg-destructive/10 text-negative-ink' : 'bg-positive/10 text-positive-ink')}>
                  {result.counts.problems ? <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />}
                  <span className="min-w-0 flex-1 basis-56 text-xs leading-relaxed sm:text-sm">
                    {saved
                      ? `Brought over ${plural(save.data!.saved!, 'loan', 'loans')} - ${save.data!.saved === 1 ? 'it is' : 'they are'} running now, on the Loans list.${result.counts.skipped ? ` ${plural(result.counts.skipped, 'row was', 'rows were')} left out - see why below.` : ''}`
                      : result.counts.problems
                        ? `${plural(result.counts.problems, 'row is', 'rows are')} to correct - nothing can be brought over until they are. Correct them in the sheet and choose the file again.`
                        : toLoad
                          ? `${plural(toLoad, 'loan', 'loans')} can be brought over.${result.counts.skipped ? ` ${plural(result.counts.skipped, 'row is', 'rows are')} left out.` : ''}`
                          : `Nothing to bring over${result.counts.same ? ` - ${plural(result.counts.same, 'loan is', 'loans are')} already brought over` : ''}.`}
                  </span>
                  <Button variant="secondary" size="sm" className="min-h-9 shrink-0 rounded-full" disabled={busy} onClick={() => { setReportError(null); void downloadFile(() => client.loans.sheetReport(input()), setReportError) }}>
                    <Download className="size-3.5" aria-hidden /> Every row (Excel)
                  </Button>
                </div>
                {reportError && <p role="alert" className="text-xs text-negative-ink">{reportError}</p>}
                <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
                  {toLoad > 0 && (
                    <p>
                      <span className="text-foreground">{saved ? 'The loans brought over' : 'The loans to bring over'}:</span>{' '}
                      <span className="font-medium text-foreground tabular-nums">Lent {inr(result.totals.amount)}, already repaid {inr(result.totals.alreadyRepaid)}, still owed {inr(result.totals.owed)}</span>
                    </p>
                  )}
                  {result.rateFromType && <p>The sheet has no rate column - each loan takes its loan type’s own rate.</p>}
                  {result.matchedByNumber > 0 && <p>{plural(result.matchedByNumber, 'number was', 'numbers were')} found with the leading zeros apart, each confirmed by the name.</p>}
                </div>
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
                          ...(result.counts.same > 0 ? [{ value: 'SAME' as const, label: `Already brought over (${result.counts.same})` }] : []),
                        ]}
                      />
                      {result.itemsLeftOut > 0 && <span className="text-xs text-muted-foreground tabular-nums">{result.itemsLeftOut.toLocaleString('en-IN')} more in the Excel list</span>}
                    </div>
                    <div className="max-h-[420px] overflow-auto rounded-2xl border border-border/80 bg-card">
                      <Table aria-label="Rows to look at" className="min-w-[760px] table-fixed text-[13px]">
                        <TableHeader className="sticky top-0 z-10 bg-surface-2">
                          <TableRow>{ITEM_HEADS.map((h, i) => <TableHead key={h} style={{ width: ITEM_WIDTHS[i] }} className="h-8 px-3 text-xs">{h}</TableHead>)}</TableRow>
                        </TableHeader>
                        <TableBody>
                          {items.map((item) => (
                            <TableRow key={item.rowNumber} className="align-top">
                              <TableCell className="px-3 py-1.5 text-muted-foreground tabular-nums">{item.rowNumber}</TableCell>
                              <TableCell className="px-3 py-1.5">
                                <p className="truncate font-medium">{item.employee?.name ?? (item.typed || '—')}</p>
                                <p className="truncate text-xs text-muted-foreground tabular-nums" title={item.employee && item.employee.employeeCode !== item.typed.toUpperCase() ? `Written ${item.typed} in the sheet` : undefined}>{item.employee ? `${item.employee.employeeCode}${item.employee.employeeCode !== item.typed.toUpperCase() ? ` · written ${item.typed}` : ''}` : item.typed ? 'as written in the sheet' : 'no number'}</p>
                              </TableCell>
                              <TableCell className="px-3 py-1.5"><p className="truncate tabular-nums" title={item.reference || undefined}>{item.reference || '—'}</p></TableCell>
                              <TableCell className="px-3 py-1.5"><Pill tone={OUTCOME[item.outcome][1]} className="py-0.5">{OUTCOME[item.outcome][0]}</Pill></TableCell>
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
