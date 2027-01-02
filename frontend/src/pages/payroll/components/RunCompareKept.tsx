import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, MessageSquareText, Send } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { ReasonDialog } from '@/components/ReasonDialog'
import { SegmentedControl } from '@/components/SegmentedControl'
import { RunCompareKeptSkeleton } from '@/components/skeletons/payroll/RunCompareKeptSkeleton'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { client, orpc } from '@/lib/orpc'
import { cn, downloadFile, formatDateTime, formatDoneBy, formatMoney } from '@/lib/utils'
import { COMPARE_STATUS, GIVE_REASON, KEPT_FACT_LABELS, KEPT_FILTERS, KEPT_HEADS, KEPT_OUTDATED, KEPT_STATE, KEPT_TITLE, KEPT_WIDTHS, SEND_SIGN_OFF, compareTiles, isKeptAmount } from './compare-labels'
import { PickAction, PickBar, PillSelect, RangePager, RunPanel, RunTiles } from './RunPanel'

type Kept = Awaited<ReturnType<typeof client.payroll.comparison.saved>>
type Row = Kept['items'][number]
const PAGE_SIZE = 50
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`
const figure = (unit: Row['unit'], value: number | null) => (value === null ? '—' : unit === 'DAYS' ? `${value}d` : formatMoney(value, 'INR'))
const signed = (unit: Row['unit'], value: number | null) => (value === null ? 'not worked out' : value === 0 ? figure(unit, 0) : `${value > 0 ? '+' : '−'}${figure(unit, Math.abs(value))}`)
// which figure the list is narrowed to: a salary component ("c:12") or one of the register's own figures ("GROSS")
const figureKey = (f: { salaryComponentId: number | null; figure: string | null }) => (f.salaryComponentId !== null ? `c:${f.salaryComponentId}` : (f.figure ?? ''))

// The pay run's kept register comparison (the cut-over, approved by the user 2026-12-09): what HR saved of a comparison -
// the register file, the counts and every difference - where each difference gets its reason (one, the ticked ones, or
// every one shown) and the whole is sent for sign-off through the approval service. It shows where it stands (kept,
// waiting, signed off) and when it is outdated - the pay was worked out again since. Nothing is shown while the run has
// no kept comparison (it sits under the comparing card, so nothing above it moves). Payroll and Salary View over the whole company; changing it needs Payroll Edit over it.
export function RunCompareKept({ runId }: { runId: number }) {
  const queryClient = useQueryClient()
  const [comparisonId, setComparisonId] = useState<number | undefined>(undefined)
  const [only, setOnly] = useState<keyof typeof KEPT_FILTERS>('ALL')
  const [narrowed, setNarrowed] = useState('')
  const [page, setPage] = useState(1)
  const [ticked, setTicked] = useState<Set<number>>(new Set())
  const [explaining, setExplaining] = useState<'TICKED' | 'SHOWN' | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const which = {
    ...(only === 'NO_REASON' && { withoutReason: true }),
    ...(narrowed.startsWith('c:') ? { salaryComponentId: Number(narrowed.slice(2)) } : narrowed ? { figure: narrowed as NonNullable<NonNullable<Kept['counts']>['figures'][number]['figure']> } : {}),
  }
  const kept = useQuery({ ...orpc.payroll.comparison.saved.queryOptions({ input: { runId, ...(comparisonId && { comparisonId }), ...which, page, pageSize: PAGE_SIZE } }), placeholderData: keepPreviousData })
  const reload = () => {
    setTicked(new Set())
    void queryClient.invalidateQueries({ queryKey: orpc.payroll.comparison.key() })
  }
  const explain = useMutation({ ...orpc.payroll.comparison.explain.mutationOptions(), onSuccess: () => { setExplaining(null); reload() } })
  const send = useMutation({ ...orpc.payroll.comparison.send.mutationOptions(), onSettled: () => { reload(); void queryClient.invalidateQueries({ queryKey: orpc.approvals.key() }) } })
  const narrow = (change: () => void) => {
    change()
    setPage(1)
    setTicked(new Set())
  }

  if (kept.isPending) return <RunCompareKeptSkeleton label="Loading the kept comparison" />
  // (without Salary View the Compare tab itself says so below - nothing is added here)
  const data = kept.data
  const c = data?.comparison
  if (!data || !c || !data.counts) return null

  const open = data.canChange && c.isCurrent && c.state === 'SAVED'
  const tiles = [c.people.compared, c.people.same, c.people.different, c.people.notInRun, c.people.notInRegister, c.people.toCorrect]
  const facts = [`${c.fileName} · sheet “${c.sheetName}”`, formatDoneBy(c.comparedAt, c.comparedBy), formatMoney(c.tolerance, 'INR')]
  const toExplain = data.counts.withoutReason
  const tickedHere = data.items.filter((i) => ticked.has(i.id))
  const allTicked = data.items.length > 0 && tickedHere.length === data.items.length
  const others = data.others.filter((o) => o.state === 'SIGNED_OFF' || o.isCurrent)
  const blocked = c.outdated ? 'The pay was worked out again - compare and keep it again first' : toExplain > 0 ? `${plural(toExplain, 'difference has', 'differences have')} no reason yet` : null

  return (
    <RunPanel
      title={KEPT_TITLE}
      state={
        <span className="ml-1 flex flex-wrap items-center gap-1.5">
          <Pill tone={KEPT_STATE[c.state][1]}>{KEPT_STATE[c.state][0]}</Pill>
          {c.outdated && <Pill tone="warning">{KEPT_OUTDATED}</Pill>}
          {!c.isCurrent && <Pill tone="neutral">An earlier one - a record</Pill>}
        </span>
      }
      actions={
        <>
          <Button variant="secondary" size="sm" className="h-9 rounded-full px-4" onClick={() => { setFileError(null); void downloadFile(() => client.payroll.comparison.file({ comparisonId: c.id }), setFileError) }}>
            <Download className="size-3.5" aria-hidden /> The register
          </Button>
          {open && (
            <Button size="sm" className="h-9 rounded-full px-4" disabled={!!blocked || send.isPending} title={blocked ?? undefined} onClick={() => send.mutate({ comparisonId: c.id })}>
              <Send className="size-3.5" aria-hidden /> {send.isPending ? 'Sending…' : SEND_SIGN_OFF}
            </Button>
          )}
          {c.approvalRequestId && c.state !== 'SAVED' && (
            <Link to={`/manage/approvals?request=${c.approvalRequestId}`} className="inline-flex min-h-9 items-center text-sm underline underline-offset-4">Open the approval</Link>
          )}
        </>
      }
    >
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
        {KEPT_FACT_LABELS.map((fact, i) => (
          <div key={fact} className="flex min-w-0 items-center gap-1.5">
            <dt className="text-muted-foreground">{fact}</dt>
            <dd className="min-w-0 truncate font-medium tabular-nums" title={facts[i]}>{facts[i]}</dd>
          </div>
        ))}
      </dl>
      {fileError && <p role="alert" className="text-xs text-negative-ink">{fileError}</p>}
      <FormError error={kept.error ?? send.error} />

      {(c.signedOffAt || c.outdated || (c.state === 'SAVED' && c.lastRequest && c.lastRequest !== 'PENDING')) && (
        <div className="space-y-1 rounded-xl bg-surface-2/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          {c.signedOffAt && <p>Signed off {formatDateTime(c.signedOffAt)}{c.signedOffBy ? ` - last by ${c.signedOffBy.name}` : ''}. It does not change any more.</p>}
          {c.outdated && <p className="text-warning-ink">The pay of this run was worked out again after this comparison ({formatDateTime(c.runComputedAt)}). {c.state === 'SIGNED_OFF' ? 'It stays as the record; compare and keep a fresh one to sign off what the run says now.' : 'Compare with the register again and keep it - the reasons stay on the differences that are still the same.'}</p>}
          {c.state === 'SAVED' && c.lastRequest && c.lastRequest !== 'PENDING' && <p>It was sent for sign-off before and {c.lastRequest === 'REJECTED' ? 'rejected' : c.lastRequest === 'CANCELLED' ? 'withdrawn' : 'not approved'} - it can be explained, compared and sent again.</p>}
        </div>
      )}
      {open && !c.outdated && toExplain > 0 && <p className="text-xs text-warning-ink">{plural(toExplain, 'difference still needs', 'differences still need')} a reason before it can be sent for sign-off.</p>}

      <RunTiles tiles={compareTiles(tiles)} />

      {data.counts.all === 0 ? (
        <EmptyState className="py-6" title="The register and the run agreed" hint="Nothing differs, so there is nothing to explain." />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl
                label="Which differences"
                value={only}
                onChange={(value) => narrow(() => setOnly(value))}
                options={[
                  { value: 'ALL' as const, label: `${KEPT_FILTERS.ALL} ${data.counts.all.toLocaleString('en-IN')}` },
                  { value: 'NO_REASON' as const, label: `${KEPT_FILTERS.NO_REASON} ${toExplain.toLocaleString('en-IN')}` },
                ]}
              />
              <PillSelect label="Only one figure" className="[&_select]:max-w-52" value={narrowed} onChange={(value) => narrow(() => setNarrowed(value))}>
                <NativeSelectOption value="">Every figure</NativeSelectOption>
                {data.counts.figures.map((f) => <NativeSelectOption key={figureKey(f)} value={figureKey(f)}>{f.label} ({f.rows})</NativeSelectOption>)}
              </PillSelect>
            </div>
            {open && (
              <Button variant="secondary" size="sm" className="h-9 rounded-full px-4" disabled={data.total === 0} onClick={() => setExplaining('SHOWN')}>
                <MessageSquareText className="size-3.5" aria-hidden /> {GIVE_REASON} to all {data.total.toLocaleString('en-IN')} shown
              </Button>
            )}
          </div>

          <div>
            <Table aria-label="The kept differences" className="run-stack table-fixed text-[13px] sm:min-w-[760px]">
              <TableHeader>
                <TableRow>
                  <TableHead style={{ width: 36 }} className="px-2">
                    {open && <Checkbox aria-label="Tick every row of this page" checked={allTicked} onCheckedChange={(on) => setTicked(new Set(on ? data.items.map((i) => i.id) : []))} />}
                  </TableHead>
                  {KEPT_HEADS.map((h, i) => <TableHead key={h} style={{ width: KEPT_WIDTHS[i] }} className={cn(isKeptAmount(i) && 'text-right')}>{h}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((item) => (
                  <TableRow key={item.id} className="h-11 align-top">
                    <TableCell data-corner>
                      {open && <Checkbox aria-label={`Tick row ${item.rowNumber ?? ''} ${item.employee?.name ?? item.typed ?? ''}`} checked={ticked.has(item.id)} onCheckedChange={(on) => setTicked((old) => { const next = new Set(old); if (on) next.add(item.id); else next.delete(item.id); return next })} />}
                    </TableCell>
                    <TableCell>
                      <p className="truncate font-medium">{item.employee?.name ?? (item.typed || '—')}</p>
                      <p className="truncate text-xs text-muted-foreground tabular-nums">{[item.employee?.employeeCode ?? (item.typed ? 'as written' : 'no number'), item.rowNumber ? `row ${item.rowNumber}` : ''].filter(Boolean).join(' · ')}</p>
                    </TableCell>
                    <TableCell data-label={KEPT_HEADS[1]} className="whitespace-normal break-words">
                      {item.status === 'DIFFERENT' ? <p className="font-medium">{item.label}</p> : <Pill tone={COMPARE_STATUS[item.status][1]} className="py-0.5">{COMPARE_STATUS[item.status][0]}</Pill>}
                      {item.note && <p className="text-xs leading-snug text-muted-foreground">{item.note}</p>}
                    </TableCell>
                    <TableCell data-label={KEPT_HEADS[2]} className="text-right tabular-nums">{item.unit ? figure(item.unit, item.register) : ''}</TableCell>
                    <TableCell data-label={KEPT_HEADS[3]} className="text-right tabular-nums">{item.unit ? figure(item.unit, item.run) : ''}</TableCell>
                    <TableCell data-label={KEPT_HEADS[4]} className="text-right font-medium text-warning-ink tabular-nums">{item.unit ? signed(item.unit, item.difference) : ''}</TableCell>
                    <TableCell data-label={KEPT_HEADS[5]} className="text-xs leading-snug whitespace-normal break-words">
                      {item.reason ? (
                        <>
                          <p>{item.reason}</p>
                          <p className="text-muted-foreground">{formatDoneBy(item.reasonAt, item.reasonBy)}</p>
                        </>
                      ) : (
                        <span className="text-warning-ink">No reason yet</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {data.items.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={KEPT_HEADS.length + 1} className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing matches this filter.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <RangePager label="Difference pages" page={page} size={PAGE_SIZE} total={data.total} onPage={(next) => { setPage(next); setTicked(new Set()) }} />
          <PickBar n={tickedHere.length} onClear={() => setTicked(new Set())}>
            <PickAction onClick={() => setExplaining('TICKED')}><MessageSquareText className="size-4" aria-hidden />{GIVE_REASON}</PickAction>
          </PickBar>
        </>
      )}

      {others.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <label htmlFor="kept-other">Other kept comparisons of this run</label>
          <NativeSelect id="kept-other" className="[&_select]:h-9 [&_select]:max-w-80 [&_select]:truncate" value={String(c.id)} onChange={(e) => narrow(() => { const id = Number(e.target.value); setComparisonId(data.others.some((o) => o.id === id && o.isCurrent) ? undefined : id) })}>
            {[c, ...others].sort((a, b) => b.id - a.id).map((o) => (
              <NativeSelectOption key={o.id} value={String(o.id)}>
                {o.isCurrent ? 'The current one' : 'Earlier'} · {KEPT_STATE[o.state][0]} · {formatDateTime(o.signedOffAt ?? o.comparedAt)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      )}

      {explaining && (
        <ReasonDialog
          title={explaining === 'TICKED' ? `${GIVE_REASON} to ${plural(tickedHere.length, 'difference', 'differences')}` : `${GIVE_REASON} to all ${plural(data.total, 'difference', 'differences')} shown`}
          description={explaining === 'SHOWN' ? 'Every difference the filter above covers gets this reason - also those on the other pages, and those that already have one.' : 'A reason a difference already has is replaced.'}
          label="Why the register and the run differ here"
          confirm="Save the reason"
          required
          destructive={false}
          pending={explain.isPending}
          error={explain.error?.message ?? null}
          onConfirm={(reason) => reason && explain.mutate({ comparisonId: c.id, reason, ...(explaining === 'TICKED' ? { itemIds: tickedHere.map((i) => i.id) } : { all: which }) })}
          onClose={() => { setExplaining(null); explain.reset() }}
        />
      )}
    </RunPanel>
  )
}
