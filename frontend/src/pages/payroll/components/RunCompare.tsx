import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, Download, FileSpreadsheet, Save } from 'lucide-react'
import { useState } from 'react'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { SheetColumns } from '@/components/SheetColumns'
import { SheetColumnsSkeleton } from '@/components/skeletons/common/SheetColumnsSkeleton'
import { RunCompareSkeleton } from '@/components/skeletons/payroll/RunCompareSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { client, orpc } from '@/lib/orpc'
import { columnOf, componentChoice, type SheetChoice } from '@/lib/sheet-columns'
import { cn, downloadFile, formatMoney } from '@/lib/utils'
import { COMPARE_HELP, COMPARE_NOTE, COMPARE_STATUS, COMPARE_TITLE, COMPARE_USE, COMPONENT_GROUPS, KEEP_LABEL, KEEP_NOTE, MEASURE_HEADS, MEASURE_WIDTHS, PEOPLE_HEADS, PEOPLE_WIDTHS, type CompareUse, compareTiles } from './compare-labels'
import { RunCompareKept } from './RunCompareKept'
import { FilterChips, RangePager, RunPanel, RunTiles, SearchPill } from './RunPanel'
import { isNamed, usePaged } from './usePaged'

type Result = Awaited<ReturnType<typeof client.payroll.comparison.compare>>
type Filter = 'ALL' | Result['items'][number]['status']
const formatFileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.ceil(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`
// a figure as shown: money in rupees, days as they are; — = not worked out
const figure = (unit: 'MONEY' | 'DAYS', value: number | null) => (value === null ? '—' : unit === 'MONEY' ? formatMoney(value, 'INR') : `${value}d`)
const signed = (unit: 'MONEY' | 'DAYS', value: number | null) => (value === null ? 'not worked out' : value === 0 ? figure(unit, 0) : `${value > 0 ? '+' : '−'}${figure(unit, Math.abs(value))}`)

// The pay run's Compare tab (the cut-over, 2026-12-08): the old payroll's salary register of the month against what this
// run worked out. Choose the register as it is, say what each column is, and compare: how many people are the same or
// differ, each figure's totals on both sides, the people to look at with what differs, and everything as Excel. Comparing
// saves nothing - a practice month stays a draft; "Keep this comparison" (2026-12-09, `canChange`: Payroll Edit over the
// whole company) saves it with the register file, and the kept one shows below (RunCompareKept, loaded at the same
// time as this tab - never one skeleton after another) with its reasons and its sign-off. Salary figures: Payroll and Salary View over the whole company (the server refuses otherwise, and says so).
// `computed`: whether the run's pay is worked out - null while the run itself still loads: the tab then shows its own
// frame with the controls waiting, never an empty space.
export function RunCompare({ runId, computed, canChange }: { runId: number; computed: boolean | null; canChange: boolean }) {
  const queryClient = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [sheet, setSheet] = useState<string | undefined>(undefined)
  const [choices, setChoices] = useState<Record<number, SheetChoice>>({})
  const [tolerance, setTolerance] = useState('0')
  const [filter, setFilter] = useState<Filter>('ALL')
  const [search, setSearch] = useState('')
  const [everyFigure, setEveryFigure] = useState(false)
  const [reportError, setReportError] = useState<string | null>(null)
  const read = useMutation(
    orpc.payroll.comparison.read.mutationOptions({
      // what each column probably is, for HR to confirm or change
      onSuccess: (data) => setChoices(Object.fromEntries(data.columns.map((c) => [c.index, c.suggested ? (c.suggested.use === 'COMPONENT' ? componentChoice(c.suggested.salaryComponentId!) : c.suggested.use) : '']))),
    }),
  )
  const compare = useMutation(orpc.payroll.comparison.compare.mutationOptions())
  // keeping: the kept comparison below shows it (and its reasons) from then on
  const keep = useMutation({ ...orpc.payroll.comparison.save.mutationOptions(), onSuccess: () => void queryClient.invalidateQueries({ queryKey: orpc.payroll.comparison.saved.key() }) })
  const result = compare.data
  const busy = read.isPending || compare.isPending || keep.isPending
  // who to look at, a page at a time; the figures: those that differ, the rest on asking once there are many
  const { rows, pager } = usePaged((result?.items ?? []).filter((i) => (filter === 'ALL' || i.status === filter) && (isNamed(i.employee ?? {}, search) || isNamed({ name: i.typed }, search))), 50, `${filter}:${search}`)
  const measures = result?.measures ?? []
  const differing = measures.filter((m) => m.people > 0 || m.difference !== 0)
  const shortened = measures.length > 10 && differing.length < measures.length

  const again = () => {
    compare.reset()
    keep.reset()
    setFilter('ALL')
    setSearch('')
    setEveryFigure(false)
    setReportError(null)
  }
  const choose = (picked: File | null, sheetName?: string) => {
    setFile(picked)
    setSheet(sheetName)
    setChoices({})
    read.reset()
    again()
    if (picked) read.mutate({ runId, file: picked, ...(sheetName && { sheet: sheetName }) })
  }
  if (computed === false) {
    return (
      <div className="space-y-3">
        <RunPanel title={COMPARE_TITLE} hint={COMPARE_NOTE}>
          <EmptyState className="py-6" title="Work out the pay first" hint="The old payroll’s salary register is compared with what this run worked out - person by person, figure by figure." />
        </RunPanel>
        <RunCompareKept runId={runId} />
      </div>
    )
  }

  // the columns with values - an empty one needs no use
  const shown = read.data?.columns.filter((c) => c.filled > 0) ?? []
  const unsaid = shown.filter((c) => !choices[c.index]).length
  const amount = /^\d+(\.\d{1,2})?$/.test(tolerance.trim()) ? Number(tolerance) : null
  const input = () => ({ runId, file: file!, ...(sheet && { sheet }), columns: shown.map((c) => columnOf<CompareUse | 'COMPONENT'>(c.index, choices[c.index]!)), tolerance: amount ?? 0 })
  const ready = !!file && !!read.data && unsaid === 0 && shown.length > 0 && amount !== null
  const groups = (Object.keys(COMPONENT_GROUPS) as (keyof typeof COMPONENT_GROUPS)[]).map((kind) => ({ label: COMPONENT_GROUPS[kind], components: (read.data?.components ?? []).filter((c) => c.kind === kind) }))
  const tiles = result ? [result.people.compared, result.people.same, result.people.different, result.people.notInRun, result.people.notInRegister, result.people.toCorrect] : []

  return (
    <div className="space-y-3">
    <RunPanel title={COMPARE_TITLE} hint={COMPARE_NOTE} className="space-y-4">

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_12rem_12rem]">
        <label className={cn('flex min-h-12 items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-3.5 py-2.5 text-sm transition-colors', computed === null ? 'opacity-60' : 'cursor-pointer hover:border-foreground/40')}>
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted-foreground"><FileSpreadsheet className="size-4" aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-foreground">{file ? file.name : 'Choose the register (.xlsx)'}</span>
            <span className="block truncate text-xs text-muted-foreground">{file ? `${formatFileSize(file.size)} · Click to replace` : 'As the old system gives it · up to 5,000 rows'}</span>
          </span>
          <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" disabled={busy || computed === null} onChange={(e) => { choose(e.target.files?.[0] ?? null); e.target.value = '' }} />
        </label>
        <div className="space-y-1">
          <Label htmlFor="cmp-sheet" className="text-xs text-muted-foreground">Sheet of the workbook</Label>
          <NativeSelect id="cmp-sheet" className="w-full [&_select]:h-9 [&_select]:truncate" value={read.data?.sheet ?? ''} disabled={busy || !read.data || read.data.sheets.length < 2} onChange={(e) => choose(file, e.target.value)}>
            {!read.data && <NativeSelectOption value="">—</NativeSelectOption>}
            {read.data?.sheets.map((s) => <NativeSelectOption key={s} value={s}>{s}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="cmp-tolerance" className="text-xs text-muted-foreground">Ignore money differences up to ₹</Label>
          <Input id="cmp-tolerance" className={cn('h-9 tabular-nums', amount === null && 'border-negative/60')} inputMode="decimal" value={tolerance} disabled={busy || computed === null} onChange={(e) => { setTolerance(e.target.value); again() }} />
        </div>
      </div>

      {(read.isPending || read.data) && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h3 className="flex items-center gap-1 text-sm font-medium">Say what each column is<InfoTip label="About the columns">{COMPARE_HELP}</InfoTip></h3>
            <Button className="h-9 rounded-full px-4" disabled={!ready || busy} onClick={() => { again(); compare.mutate(input()) }}>{compare.isPending ? 'Comparing…' : 'Compare'}</Button>
          </div>
          {read.isPending ? (
            <SheetColumnsSkeleton label="Reading the register" />
          ) : read.data && (
            <>
              <p className="text-xs text-muted-foreground tabular-nums">
                Sheet “{read.data.sheet}” · headings in row {read.data.headingRow} · {plural(read.data.rows, 'row', 'rows')}
                {unsaid > 0 && <span className="text-warning-ink"> · {plural(unsaid, 'column', 'columns')} still to say</span>}
              </p>
              <SheetColumns columns={shown} choices={choices} uses={COMPARE_USE} groups={groups} disabled={busy} onChoose={(index, choice) => { setChoices((old) => ({ ...old, [index]: choice })); again() }} />
            </>
          )}
        </div>
      )}

      <FormError error={read.error ?? compare.error} />
      {compare.isPending && <RunCompareSkeleton label="Comparing the register with the run" />}

      {result && !compare.isPending && (
        result.fileProblems.length > 0 ? (
          <div role="alert" className="space-y-1.5 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-negative-ink">
            <p className="flex items-center gap-2 font-medium"><CircleAlert className="size-4 shrink-0" aria-hidden />The columns are not complete yet - nothing was compared</p>
            <ul className="list-disc space-y-0.5 pl-6 text-xs leading-relaxed">{result.fileProblems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
          </div>
        ) : (
          <div className="space-y-3">
            <RunTiles tiles={compareTiles(tiles)} />
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="min-w-0 flex-1 basis-64 text-xs leading-relaxed text-muted-foreground">
                {plural(result.rows, 'row', 'rows')} in the register, {plural(result.people.inRun, 'person', 'people')} in this run. Money differs beyond {formatMoney(result.tolerance, 'INR')}; days at all.
                {result.matchedByNumber > 0 && ` ${plural(result.matchedByNumber, 'number was', 'numbers were')} found with the leading zeros apart, each confirmed by the name.`}
                {result.signRead > 0 && ` ${plural(result.signRead, 'deduction is', 'deductions are')} written with a minus sign in the register and read without it.`}
              </p>
              <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                <Button variant="secondary" size="sm" className="h-9 rounded-full px-4" disabled={busy} onClick={() => { setReportError(null); void downloadFile(() => client.payroll.comparison.report(input()), setReportError) }}>
                  <Download className="size-3.5" aria-hidden /> Everything (Excel)
                </Button>
                {canChange && (
                  <Button size="sm" className="h-9 rounded-full px-4" disabled={busy || keep.isSuccess} onClick={() => keep.mutate(input())}>
                    <Save className="size-3.5" aria-hidden /> {keep.isPending ? 'Keeping…' : keep.isSuccess ? 'Kept - see below' : KEEP_LABEL}
                  </Button>
                )}
                {canChange && !keep.isSuccess && <InfoTip label="About keeping it">{KEEP_NOTE}</InfoTip>}
              </div>
            </div>
            {reportError && <p role="alert" className="text-xs text-negative-ink">{reportError}</p>}
            <FormError error={keep.error} />

            {result.measures.length > 0 && (
              <div>
                <Table aria-label="Each figure on both sides" className="run-stack table-fixed text-[13px] sm:min-w-[560px]">
                  <TableHeader>
                    <TableRow>{MEASURE_HEADS.map((h, i) => <TableHead key={h} style={{ width: MEASURE_WIDTHS[i] }} className={cn(i > 0 && 'text-right')}>{h}</TableHead>)}</TableRow>
                  </TableHeader>
                  <TableBody>
                    {(shortened && !everyFigure ? differing : measures).map((m) => (
                      <TableRow key={m.key} className="h-10">
                        <TableCell><p className="truncate font-medium" title={m.label}>{m.label}</p></TableCell>
                        <TableCell data-label={MEASURE_HEADS[1]} className="text-right tabular-nums">{figure(m.unit, m.register)}</TableCell>
                        <TableCell data-label={MEASURE_HEADS[2]} className="text-right tabular-nums">{figure(m.unit, m.run)}</TableCell>
                        <TableCell data-label={MEASURE_HEADS[3]} className={cn('text-right tabular-nums', m.difference !== 0 && 'font-medium text-warning-ink')}>{signed(m.unit, m.difference)}</TableCell>
                        <TableCell data-label={MEASURE_HEADS[4]} className={cn('text-right tabular-nums', m.people > 0 ? 'text-warning-ink' : 'text-muted-foreground')}>{m.people.toLocaleString('en-IN')}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {shortened && (
                  <button type="button" aria-expanded={everyFigure} onClick={() => setEveryFigure((v) => !v)} className="flex min-h-9 w-full items-center border-t border-foreground/8 px-3 text-xs text-muted-foreground underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                    {everyFigure ? `Only the ${differing.length} that differ` : `Show all ${measures.length} figures - the other ${measures.length - differing.length} agree`}
                  </button>
                )}
              </div>
            )}
            {result.runOnly.length > 0 && (
              <p className="rounded-xl bg-surface-2/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground">Paid in this run with no column in the register:</span>{' '}
                {result.runOnly.map((o) => `${o.component} (${o.kind}) ${formatMoney(o.total, 'INR')} for ${plural(o.people, 'person', 'people')}`).join(' · ')}
              </p>
            )}

            {result.items.length > 0 ? (
              <>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
                  {result.items.length > 10 && <SearchPill value={search} onChange={setSearch} />}
                  <FilterChips
                    inline
                    label="Filter the people"
                    value={filter}
                    onChange={setFilter}
                    options={[
                      { value: 'ALL' as Filter, label: 'All listed', n: result.items.length },
                      ...(Object.keys(COMPARE_STATUS) as (keyof typeof COMPARE_STATUS)[]).filter((status) => result.items.some((i) => i.status === status)).map((status) => ({ value: status as Filter, label: COMPARE_STATUS[status][0], n: result.items.filter((i) => i.status === status).length })),
                    ]}
                  />
                  {result.itemsLeftOut > 0 && <span className="text-xs text-muted-foreground tabular-nums">{result.itemsLeftOut.toLocaleString('en-IN')} more in the Excel</span>}
                </div>
                {!rows.length && <EmptyState className="py-5" title="Nobody matches" hint="Try another name or filter." />}
                <div className={cn(!rows.length && 'hidden')}>
                  <Table aria-label="People to look at" className="run-stack table-fixed text-[13px] sm:min-w-[640px]">
                    <TableHeader>
                      <TableRow>{PEOPLE_HEADS.map((h, i) => <TableHead key={h} style={{ width: PEOPLE_WIDTHS[i] }}>{h}</TableHead>)}</TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((item) => (
                        <TableRow key={`${item.rowNumber ?? 'run'}-${item.typed}`} className="align-top">
                          <TableCell data-label={PEOPLE_HEADS[0]} className="text-muted-foreground tabular-nums">{item.rowNumber ?? '—'}</TableCell>
                          <TableCell>
                            <p className="truncate font-medium">{item.employee?.name ?? (item.typed || '—')}</p>
                            <p className="truncate text-xs text-muted-foreground tabular-nums">{item.employee?.employeeCode ?? (item.typed ? 'as written in the register' : 'no number')}</p>
                          </TableCell>
                          <TableCell data-corner><Pill tone={COMPARE_STATUS[item.status][1]} className="py-0.5">{COMPARE_STATUS[item.status][0]}</Pill></TableCell>
                          <TableCell data-wide className="text-xs leading-relaxed whitespace-normal break-words">
                            {item.differences.map((d) => (
                              <p key={d.label} className="tabular-nums"><span className="font-medium">{d.label}:</span> register {figure(d.unit, d.register)} · run {figure(d.unit, d.run)} · <span className="whitespace-nowrap text-warning-ink">{signed(d.unit, d.difference)}</span></p>
                            ))}
                            {item.notes.map((note) => <p key={note} className="text-muted-foreground">{note}</p>)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <RangePager label="People pages" {...pager} />
              </>
            ) : (
              <EmptyState className="py-6" title="The register and the run agree" hint="Every person the register has is in the run with the same figures, and nobody is on one side only." />
            )}
          </div>
        )
      )}
    </RunPanel>
    <RunCompareKept runId={runId} />
    </div>
  )
}
