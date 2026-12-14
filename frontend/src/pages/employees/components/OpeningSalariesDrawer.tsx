import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, Download, FileSpreadsheet, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { SegmentedControl } from '@/components/SegmentedControl'
import { SheetColumns } from '@/components/SheetColumns'
import { SheetColumnsSkeleton } from '@/components/skeletons/common/SheetColumnsSkeleton'
import { OpeningCheckSkeleton } from '@/components/skeletons/employees/OpeningSalariesSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { client, orpc } from '@/lib/orpc'
import { columnOf, componentChoice, type SheetChoice } from '@/lib/sheet-columns'
import { cn, downloadFile, formatMoney, fromDateInput } from '@/lib/utils'
import { ITEM_HEADS, ITEM_WIDTHS, OPENING_NOTE, OPENING_TITLE, OUTCOME, RESULT_TILES, USE, USE_HELP, type PlainUse } from './opening-salaries-labels'

type ItemFilter = 'PROBLEM' | 'SKIPPED' | 'ALL'
const formatFileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.ceil(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`

// Opening salaries at the cut-over (decided by the user 2026-12-08): HR's own salary sheet, as it is, loaded once as each
// person's opening salary - no approval per person. Three steps: choose the sheet and the day the salaries count from;
// say what each column is (the employee number, a salary component, the sheet's own total, not used); check every row -
// loaded, left out with why, or to correct - and save: all the rows that can be loaded, or nothing while any row is to
// correct. Salary Edit with Employee View (the server checks both for each row's person; nobody loads their own).
export function OpeningSalariesDrawer({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [sheet, setSheet] = useState<string | undefined>(undefined)
  const [country, setCountry] = useState('IN')
  const [currency, setCurrency] = useState('')
  const regions = new Intl.DisplayNames(['en'], { type: 'region' })
  const [from, setFrom] = useState('')
  const [choices, setChoices] = useState<Record<number, SheetChoice>>({})
  const [filter, setFilter] = useState<ItemFilter>('ALL')
  const [reportError, setReportError] = useState<string | null>(null)
  const read = useMutation(
    orpc.employees.openingSalaries.read.mutationOptions({
      // what each column probably is, for HR to confirm or change
      onSuccess: (data) => setChoices(Object.fromEntries(data.columns.map((c) => [c.index, c.suggested ? (c.suggested.use === 'COMPONENT' ? componentChoice(c.suggested.salaryComponentId!) : c.suggested.use) : '']))),
    }),
  )
  const check = useMutation(orpc.employees.openingSalaries.check.mutationOptions())
  const save = useMutation(orpc.employees.openingSalaries.check.mutationOptions({ onSuccess: () => void queryClient.invalidateQueries({ queryKey: orpc.employees.key() }) }))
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
    setCountry('IN')
    setCurrency('')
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
  const day = fromDateInput(from)
  const input = () => ({
    file: file!,
    ...(sheet && { sheet }),
    ...(country !== 'IN' && { posting: { country, currency } }),
    effectiveFrom: day!,
    columns: shown.map((c) => columnOf<PlainUse | 'COMPONENT'>(c.index, choices[c.index]!)),
  })
  const ready = (country === 'IN' || !!currency) && !!file && !!read.data && !!day && unsaid === 0 && shown.length > 0
  const toLoad = result ? result.counts.ready + result.counts.replaces : 0
  const canSave = !!result && !saved && result.fileProblems.length === 0 && result.counts.problems === 0 && toLoad > 0
  const items = (result?.items ?? []).filter((i) => filter === 'ALL' || i.outcome === filter)
  const tiles = result ? [result.rows, toLoad, result.counts.skipped, result.counts.problems] : []

  return (
    <FormDrawer
      onClose={onClose}
      dirty={!!file && !saved}
      busy={save.isPending}
      width={860}
      title={OPENING_TITLE}
      description={OPENING_NOTE}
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
              {save.isPending ? 'Saving…' : `Save ${plural(toLoad, 'salary', 'salaries')}`}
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
              <p className="text-sm font-medium">Choose HR’s salary sheet, as it is</p>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-3.5 py-2.5 text-sm transition-colors hover:border-foreground/40">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted-foreground"><FileSpreadsheet className="size-4" aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">{file ? file.name : 'Choose an .xlsx workbook'}</span>
                  <span className="block text-xs text-muted-foreground">{file ? `${formatFileSize(file.size)} · Click to replace` : 'One row per employee with the monthly breakup · up to 5,000 rows · nothing is saved until you say so'}</span>
                </span>
                <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" disabled={busy} onChange={(e) => { choose(e.target.files?.[0] ?? null); e.target.value = '' }} />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="os-from">Salaries count from</Label>
                  <Input id="os-from" type="date" className="h-9" value={from} disabled={busy || saved} onChange={(e) => { setFrom(e.target.value); again() }} />
                  <p className="text-xs text-muted-foreground">Someone who joined later gets their day of joining.</p>
                </div>
                {read.data && <>
                  <div className="space-y-1.5">
                    <Label htmlFor="os-country">Work country</Label>
                    <NativeSelect id="os-country" className="w-full" disabled={busy || saved} value={country}
                      onChange={e => { setCountry(e.target.value); setCurrency(''); again() }}>
                      <NativeSelectOption value="IN">India · INR</NativeSelectOption>
                      {read.data.countries.map(c => <NativeSelectOption key={c} value={c}>{regions.of(c)}</NativeSelectOption>)}
                    </NativeSelect>
                    <p className="text-xs text-muted-foreground">Use one country and currency per sheet. Other countries are skipped.</p>
                  </div>
                  {country !== 'IN' && <div className="space-y-1.5">
                    <Label htmlFor="os-currency">Contract currency</Label>
                    <NativeSelect id="os-currency" className="w-full" value={currency} disabled={busy || saved}
                      onChange={e => { setCurrency(e.target.value); again() }}>
                      <NativeSelectOption value="">Choose currency</NativeSelectOption>
                      {read.data.currencies.map(c => <NativeSelectOption key={c} value={c}>{c}</NativeSelectOption>)}
                    </NativeSelect>
                  </div>}
                </>}
                {read.data && read.data.sheets.length > 1 && (
                  <div className="space-y-1.5">
                    <Label htmlFor="os-sheet">Sheet of the workbook</Label>
                    <NativeSelect id="os-sheet" className="w-full [&_select]:h-9 [&_select]:truncate" value={read.data.sheet} disabled={busy || saved} onChange={(e) => choose(file, e.target.value)}>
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
                      groups={[{ label: 'Salary component (monthly amount)', components: read.data.components }]}
                      disabled={busy || saved}
                      onChoose={(index, choice) => { setChoices((old) => ({ ...old, [index]: choice })); again() }}
                    />
                    <p className="text-xs text-muted-foreground">A column with no salary component yet? Add the component on Organization › Salary components, then choose the file again.</p>
                  </>
                )}
              </div>
            </li>
          )}
        </ol>

        <FormError error={read.error ?? check.error ?? save.error} />
        {(check.isPending || save.isPending) && !result && <OpeningCheckSkeleton label="Checking the rows" />}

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
                    <div key={tile} className={cn('rounded-2xl px-3 py-2', i === 1 && canSave ? 'bg-hero text-hero-foreground' : 'bg-surface-2/60')}>
                      <dt className={cn('text-xs', i === 1 && canSave ? 'text-hero-foreground/75' : 'text-muted-foreground')}>{tile}</dt>
                      <dd className={cn('mt-0.5 text-2xl font-light tabular-nums', i === 3 && tiles[i]! > 0 && 'text-negative-ink')}>{tiles[i]!.toLocaleString('en-IN')}</dd>
                    </div>
                  ))}
                </dl>
                <div className={cn('flex flex-wrap items-start gap-2.5 rounded-2xl px-4 py-3 text-sm', result.counts.problems ? 'bg-destructive/10 text-negative-ink' : 'bg-positive/10 text-positive-ink')}>
                  {result.counts.problems ? <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />}
                  <span className="min-w-0 flex-1 basis-56 text-xs leading-relaxed sm:text-sm">
                    {saved
                      ? `Saved ${plural(save.data!.saved!, 'opening salary', 'opening salaries')}. ${plural(result.counts.skipped, 'row was', 'rows were')} left out - see why below.`
                      : result.counts.problems
                        ? `${plural(result.counts.problems, 'row is', 'rows are')} to correct - nothing can be saved until they are. Correct them in the sheet and choose the file again.`
                        : toLoad
                          ? `${plural(toLoad, 'salary', 'salaries')} can be loaded - together ${formatMoney(result.monthlyTotal, result.currency)} a month${result.counts.replaces ? ` (${result.counts.replaces} replacing one loaded earlier)` : ''}. ${plural(result.counts.skipped, 'row is', 'rows are')} left out.`
                          : `Nothing to load${result.counts.same ? ` - ${plural(result.counts.same, 'salary is', 'salaries are')} already loaded with the same figures` : ''}.`}
                    {result.matchedByNumber > 0 && ` ${plural(result.matchedByNumber, 'employee number was', 'employee numbers were')} found with the leading zeros apart.`}
                  </span>
                  <Button variant="secondary" size="sm" className="min-h-9 shrink-0 rounded-full" disabled={busy} onClick={() => { setReportError(null); void downloadFile(() => client.employees.openingSalaries.report(input()), setReportError) }}>
                    <Download className="size-3.5" aria-hidden /> Every row (Excel)
                  </Button>
                </div>
                {reportError && <p role="alert" className="text-xs text-negative-ink">{reportError}</p>}
                {/* B1, the Labour Codes' wage rule: a warning - these salaries load all the same */}
                {result.wageRule && result.wageRule.aboveCount > 0 && (
                  <p role="status" className="flex items-start gap-2 rounded-2xl bg-gold-soft px-4 py-3 text-xs leading-relaxed sm:text-sm">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                      {plural(result.wageRule.aboveCount, 'salary has', 'salaries have')} more pay outside wages than the wage rule allows - the excess counts as wages. They load all the same; a warning for the CA:{' '}
                      {result.wageRule.above.slice(0, 6).map((a) => `row ${a.rowNumber}${a.employee ? ` (${a.employee.name})` : ''}`).join(', ')}
                      {result.wageRule.aboveCount > 6 && ` and ${(result.wageRule.aboveCount - 6).toLocaleString('en-IN')} more`}.
                    </span>
                  </p>
                )}
                {result.wageRule && result.wageRule.notEntered > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {plural(result.wageRule.notEntered, 'salary is', 'salaries are')} not checked against the wage rule - its share is not entered for their day (Payroll › Statutory settings).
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
                          ...(result.counts.skipped > 0 ? [{ value: 'SKIPPED' as const, label: `Left out (${result.counts.skipped})` }] : []),
                        ]}
                      />
                      {result.itemsLeftOut > 0 && <span className="text-xs text-muted-foreground tabular-nums">{result.itemsLeftOut.toLocaleString('en-IN')} more in the Excel list</span>}
                    </div>
                    <div className="max-h-[420px] overflow-auto rounded-2xl border border-border/80 bg-card">
                      <Table aria-label="Rows to look at" className="min-w-[640px] table-fixed text-[13px]">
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
