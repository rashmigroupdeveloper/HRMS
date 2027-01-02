import { useDeferredValue, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCheck } from 'lucide-react'
import { EmptyState } from '@/components/EmptyState'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { SegmentedControl } from '@/components/SegmentedControl'
import { RunChecksSkeleton } from '@/components/skeletons/payroll/RunChecksSkeleton'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { type client, orpc } from '@/lib/orpc'
import { cn, formatDateTime } from '@/lib/utils'
import { CHECKS_HINT, CHECK_COLUMNS, CHECK_WIDTHS, CHECK_WIDTHS_OPEN, WARNING } from './payroll-labels'
import { count, plural } from './payroll-month'
import { FilterChips, PickAction, PickBar, RangePager, RunPanel, SearchPill } from './RunPanel'
import { isNamed, usePaged } from './usePaged'

type Item = Awaited<ReturnType<typeof client.payroll.checks.list>>['items'][number]
type Warning = Item['warning']
const PAGE = 50
const keyOf = (i: { personId: number; warning: Warning }) => `${i.personId}:${i.warning}`

// A run's checks (payroll stage 5): every warning about its people must be acknowledged with a comment before the run is
// sent - several at once with one comment (e.g. every "No PAN" of the month). Once sent, the list is the acknowledgements
// made before (nothing is worked out again). Acknowledging: Payroll Edit over the whole company, never one's own pay
// (checked on the server too). Some thousands of warnings are possible: a page at a time, found by name, and "pick every
// warning shown" takes them on every page. What is picked stays picked while another name or warning is looked for - the
// bar at the foot says how many, and how many of them are not on the page.
export function RunChecks({ runId, mayChange }: { runId: number; mayChange: boolean }) {
  const [kind, setKind] = useState<Warning | ''>('')
  const [openOnly, setOpenOnly] = useState(true)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [acknowledging, setAcknowledging] = useState(false)
  const [search, setSearch] = useState('')
  const named = useDeferredValue(search.trim())
  const query = useQuery(orpc.payroll.checks.list.queryOptions({ input: { runId } }))
  const data = query.data
  const listed = (data?.items ?? []).filter((i) => !openOnly || data?.frozen || !i.acknowledgement)
  // (a chosen warning stays, with nothing left, once all of it is acknowledged)
  const kinds = [...new Set([...listed.map((i) => i.warning), ...(kind ? [kind] : [])])]
  const shown = listed.filter((i) => (!kind || i.warning === kind) && isNamed(i, named))
  const { rows, pager } = usePaged(shown, PAGE, `${kind}:${openOnly}:${named}`)
  // who acknowledged what is a column only where some are; one warning chosen says what it means once, above its people
  const answered = !!data && (data.frozen || !openOnly)
  const columns = answered ? CHECK_COLUMNS : CHECK_COLUMNS.slice(0, 3)
  const widths = answered ? CHECK_WIDTHS : CHECK_WIDTHS_OPEN
  const about = (item: Item) => !kind && <p className="text-xs text-muted-foreground">{WARNING[item.warning][1]}</p>
  const standing = (item: Item) => (answered ? <Acknowledgement item={item} canAcknowledge={!!data?.canAcknowledge} /> : item.own && data?.canAcknowledge && <p className="text-xs text-warning-ink">{OWN_NOTE}</p>)
  // never one's own pay - a colleague acknowledges it (the server refuses it too)
  const pickable = data?.canAcknowledge ? shown.filter((i) => !i.own && (!i.acknowledgement || openOnly === false)) : []
  const mayPick = new Set(pickable.map(keyOf))
  const allPicked = pickable.length > 0 && pickable.every((i) => picked.has(keyOf(i)))
  const pickAll = (on: boolean) => setPicked((old) => { const next = new Set(old); for (const key of mayPick) { if (on) next.add(key); else next.delete(key) } return next })
  const elsewhere = picked.size - rows.filter((i) => picked.has(keyOf(i))).length
  const pickLabel = pickable.length > rows.length ? `Pick all ${count(pickable.length)} warnings, on every page` : 'Pick every warning shown'
  const toggle = (key: string, on: boolean) => setPicked((old) => { const next = new Set(old); if (on) next.add(key); else next.delete(key); return next })
  return (
    <RunPanel label="Checks of the run">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {data && !data.frozen && data.total > 0 && (
            <SegmentedControl
              label="Warnings shown"
              value={openOnly ? 'open' : 'all'}
              options={[{ value: 'open', label: `To acknowledge ${count(data.open)}` }, { value: 'all', label: `All ${count(data.total)}` }]}
              onChange={(value) => { setOpenOnly(value === 'open'); setPicked(new Set()) }}
            />
          )}
          {data?.frozen && <p className="text-sm text-muted-foreground">Acknowledged before the run was sent</p>}
          {query.isPending && <Skeleton className="h-9 w-52 rounded-full" />}
          <InfoTip label="About the checks">{CHECKS_HINT}</InfoTip>
        </div>
        {(data ? data.canAcknowledge && data.total > 0 : mayChange) && (
          // (once something is picked, the bar at the foot has the button)
          <Button className={cn('h-9 gap-1.5 rounded-full px-4', picked.size > 0 && 'invisible')} disabled title="Pick warnings first">
            <CheckCheck className="size-4" aria-hidden />Acknowledge
          </Button>
        )}
      </div>
      {(!data || listed.length > 10 || search || kinds.length > 1) && <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
        {(!data || listed.length > 10 || search) && <SearchPill value={search} onChange={setSearch} />}
        {query.isPending && ['w-28', 'w-36', 'w-24'].map((w) => <Skeleton key={w} className={cn('hidden h-9 rounded-full sm:block', w)} />)}
        {kinds.length > 1 && <FilterChips inline label="Warning" value={kind} options={[{ value: '' as const, label: 'Every warning', n: listed.length }, ...kinds.map((k) => ({ value: k, label: WARNING[k][0], n: listed.filter((i) => i.warning === k).length }))]} onChange={setKind} />}
      </div>}
      <FormError error={query.error} />
      {query.isPending ? <RunChecksSkeleton /> : data && (shown.length === 0 ? (
        <EmptyState className="py-6" title={named ? 'Nobody matches' : data.total ? 'Nothing left to acknowledge' : 'No warnings'} hint={named ? 'Try another name or code.' : data.total ? 'Choose “All” to see what was acknowledged.' : 'Nothing about this run’s people needs a look.'} />
      ) : (
        <>
        {kind && <p className="text-sm text-muted-foreground">{WARNING[kind][1]}</p>}
        <div className="space-y-2 sm:hidden">
          {pickable.length > 0 && <label className="flex min-h-11 items-center gap-3 text-sm"><Checkbox checked={allPicked} onCheckedChange={(on) => pickAll(on === true)} />{pickLabel}</label>}
          <ul aria-label="Warnings">
            {rows.map((item, i) => (
              <li key={keyOf(item)} className={cn('pb-2', rows[i - 1]?.employeeCode !== item.employeeCode && 'border-t border-foreground/8 pt-3')}>
                {rows[i - 1]?.employeeCode !== item.employeeCode && <p className="text-sm font-medium break-words">{item.name || item.employeeCode} <span className="text-xs font-normal text-muted-foreground">{item.employeeCode}</span></p>}
                <div className="flex items-start gap-1">
                  {mayPick.has(keyOf(item)) && <label className="-ml-2.5 flex size-11 shrink-0 items-center justify-center"><Checkbox aria-label={`Pick ${WARNING[item.warning][0]} - ${item.name}`} checked={picked.has(keyOf(item))} onCheckedChange={(on) => toggle(keyOf(item), on === true)} /></label>}
                  <div className="min-w-0 pt-2.5 text-xs">
                    <p className="text-sm">{WARNING[item.warning][0]}</p>
                    {about(item)}
                    {standing(item)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="hidden sm:block">
          <Table aria-label="Warnings" className="min-w-[720px] table-fixed text-[13px]">
            <TableHeader>
              <TableRow>
                {columns.map((h, i) => (
                  <TableHead key={`${h}-${i}`} style={{ width: widths[i] }}>
                    {i === 0 && pickable.length > 0 ? <Checkbox aria-label={pickLabel} title={pickLabel} checked={allPicked} onCheckedChange={(on) => pickAll(on === true)} /> : h}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((item, i) => (
                // one person's warnings read as one: the name on the first, the line under the last
                <TableRow key={keyOf(item)} className={cn(rows[i + 1]?.employeeCode === item.employeeCode && 'border-b-0')}>
                  <TableCell className="align-top">
                    {mayPick.has(keyOf(item)) && <Checkbox aria-label={`Pick ${WARNING[item.warning][0]} - ${item.name}`} checked={picked.has(keyOf(item))} onCheckedChange={(on) => toggle(keyOf(item), on === true)} />}
                  </TableCell>
                  <TableCell className="align-top">
                    <div className={cn(rows[i - 1]?.employeeCode === item.employeeCode && 'sr-only')}>
                      <p className="truncate text-sm font-medium">{item.name || item.employeeCode}</p>
                      <p className="text-xs text-muted-foreground">{item.employeeCode}</p>
                    </div>
                  </TableCell>
                  <TableCell className="align-top whitespace-normal"><p className="font-medium">{WARNING[item.warning][0]}</p>{about(item)}{!answered && standing(item)}</TableCell>
                  {answered && <TableCell className="align-top text-xs whitespace-normal">{standing(item)}</TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        </>
      ))}
      <RangePager label="Warning pages" {...pager} />
      <PickBar n={picked.size} note={elsewhere > 0 ? `${count(elsewhere)} not on this page` : undefined} onClear={() => setPicked(new Set())}>
        <PickAction onClick={() => setAcknowledging(true)}><CheckCheck className="size-4" aria-hidden />Acknowledge</PickAction>
      </PickBar>
      {acknowledging && <AcknowledgeDialog runId={runId} items={(data?.items ?? []).filter((i) => picked.has(keyOf(i)))} close={(done) => { setAcknowledging(false); if (done) setPicked(new Set()) }} />}
    </RunPanel>
  )
}

const OWN_NOTE = 'Your own pay - a colleague acknowledges it'

function Acknowledgement({ item, canAcknowledge }: { item: Item; canAcknowledge: boolean }) {
  return item.acknowledgement ? <>
    <p className="break-words">{item.acknowledgement.comment}</p>
    <p className="break-words text-muted-foreground">{item.acknowledgement.by?.name ?? ''} · {formatDateTime(item.acknowledgement.at)}</p>
  </> : <span className="text-warning-ink">Not yet{item.own && canAcknowledge && ` · ${OWN_NOTE}`}</span>
}

function AcknowledgeDialog({ runId, items, close }: { runId: number; items: Item[]; close: (done: boolean) => void }) {
  const [comment, setComment] = useState('')
  const queryClient = useQueryClient()
  const save = useMutation({
    ...orpc.payroll.checks.acknowledge.mutationOptions(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })
      close(true)
    },
  })
  const kinds = [...new Set(items.map((i) => i.warning))]
  return (
    <FormDialog onOpenChange={() => close(false)} dirty={comment.trim() !== '' && !save.isSuccess} className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Acknowledge {plural(items.length, 'warning', 'warnings')}</DialogTitle>
        <DialogDescription>{kinds.map((k) => WARNING[k][0]).join(', ')}. Say why it is fine, or what was done - the approvers see it.</DialogDescription>
      </DialogHeader>
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (comment.trim().length >= 3) save.mutate({ runId, items: items.map((i) => ({ personId: i.personId, warning: i.warning })), comment: comment.trim() }) }}>
        <Label htmlFor="ack-comment">Comment</Label>
        <Textarea id="ack-comment" rows={3} maxLength={500} placeholder="e.g. Bank details collected, to be entered this week" value={comment} onChange={(e) => setComment(e.target.value)} disabled={save.isPending} />
        <FormError error={save.error} />
        <DialogFooter>
          <DialogCancel />
          <Button type="submit" disabled={comment.trim().length < 3 || save.isPending}>{save.isPending ? 'Saving…' : 'Acknowledge'}</Button>
        </DialogFooter>
      </form>
    </FormDialog>
  )
}
