import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDeferredValue, useState } from 'react'
import { ChevronLeft, ChevronRight, FileSpreadsheet, Lock, Pencil, Plus, Search, Trash2, Undo2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { ReasonDialog } from '@/components/ReasonDialog'
import { RunInputsSkeleton } from '@/components/skeletons/payroll/RunInputsSkeleton'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { client, orpc } from '@/lib/orpc'
import { cn, errorMessage, formatDoneBy, formatMoney } from '@/lib/utils'
import { InputDrawer } from './InputDrawer'
import { InputsSheetDrawer } from './InputsSheetDrawer'
import { INPUT_COLUMNS, INPUT_WIDTHS } from './payroll-labels'

const PAGE = 50
type Row = Awaited<ReturnType<typeof client.payroll.inputs.list>>['items'][number]

// The month's inputs of a run - added, changed and removed only while it is a draft, by someone with Payroll Edit over
// the whole company, never for oneself (checked on the server too). Closed (2026-12-09), nothing typed changes until they
// are reopened with the reason, and the run can be sent for approval only with them closed.
// `inputsClosedAt`: when they were closed (null = open, undefined = the run is still loading); `reopenReason`: why they
// were last reopened (kept after a later close)
export function RunInputs({ runId, canChange, inputsClosedAt, inputsClosedBy, reopenReason }: { runId: number; canChange: boolean; inputsClosedAt?: Date | null; inputsClosedBy?: { name: string } | null; reopenReason?: string | null }) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [removing, setRemoving] = useState<Row | null>(null)
  const [fromSheet, setFromSheet] = useState(false)
  const [closing, setClosing] = useState(false)
  const [reopening, setReopening] = useState(false)
  const deferred = useDeferredValue(search.trim())
  const queryClient = useQueryClient()
  const query = useQuery({ ...orpc.payroll.inputs.list.queryOptions({ input: { runId, search: deferred || undefined, page, pageSize: PAGE } }), placeholderData: keepPreviousData })
  const remove = useMutation({
    ...orpc.payroll.inputs.delete.mutationOptions(),
    onSuccess: () => { setRemoving(null); void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() }) },
  })
  const reload = () => void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })
  const close = useMutation({ ...orpc.payroll.inputs.close.mutationOptions(), onSuccess: () => setClosing(false), onSettled: reload })
  const reopen = useMutation({ ...orpc.payroll.inputs.reopen.mutationOptions(), onSuccess: () => setReopening(false), onSettled: reload })
  // the inputs can be changed only while open (not while the run loads - the buttons stay, disabled, so nothing jumps)
  const open = canChange && inputsClosedAt === null
  const data = query.data
  const stale = query.isFetching || search.trim() !== deferred
  return (
    <section className="min-w-0 space-y-3 surface-card p-3 shadow-card sm:p-4">
      {canChange && inputsClosedAt !== undefined && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
              {inputsClosedAt ? <><Pill tone="positive">Inputs closed</Pill><span className="text-muted-foreground tabular-nums">{formatDoneBy(inputsClosedAt, inputsClosedBy)}</span></> : <><Pill tone="neutral">Inputs open</Pill><span className="text-muted-foreground">Close them once every amount is in - sending for approval needs it.</span></>}
            </p>
            {inputsClosedAt
              ? <Button variant="secondary" className="min-h-9 gap-1.5 rounded-full" onClick={() => setReopening(true)}><Undo2 className="size-4" aria-hidden />Reopen</Button>
              : <Button variant="gold" className="min-h-9 gap-1.5 rounded-full" onClick={() => setClosing(true)}><Lock className="size-4" aria-hidden />Close inputs</Button>}
          </div>
          {inputsClosedAt && <p className="text-xs text-muted-foreground">The inputs are closed - reopen them to change anything.</p>}
          {reopenReason && <p className="break-words text-xs text-muted-foreground">Last reopened: {reopenReason}</p>}
        </div>
      )}
      <FormError error={close.error} />
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-40 flex-1 space-y-1 sm:max-w-64">
          <Label htmlFor="pi-search" className="text-xs text-muted-foreground">Employee</Label>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
            <Input id="pi-search" className="h-9 pl-8 sm:h-8" placeholder="Code or name" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
          </div>
        </div>
        {canChange && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className="min-h-9 gap-1.5 rounded-full" disabled={!open} onClick={() => setFromSheet(true)}><FileSpreadsheet className="size-4" aria-hidden />Load from a sheet</Button>
            <Button className="min-h-9 gap-1.5 rounded-full" disabled={!open} onClick={() => setEditing('new')}><Plus className="size-4" aria-hidden />Add input</Button>
          </div>
        )}
      </div>
      <FormError error={query.error ?? remove.error} />
      {query.isPending ? <RunInputsSkeleton /> : data && (data.total === 0 ? (
        <EmptyState className="py-6" title={deferred ? 'Nothing matches' : 'No inputs yet'} hint={deferred ? 'Try another name or code.' : 'Incentives, canteen and other amounts for this month only are entered here.'} />
      ) : (
        <div className={cn('overflow-x-auto transition-opacity', stale && 'opacity-50')}>
          <Table aria-label="Inputs of the run" className="min-w-[760px] table-fixed text-[13px]">
            <TableHeader>
              <TableRow>{INPUT_COLUMNS.map((h, i) => <TableHead key={`${h}-${i}`} style={{ width: INPUT_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((r) => (
                <TableRow key={r.id} className="[&>td]:align-top">
                  <TableCell className="px-2 py-1.5"><p className="font-medium">{r.person.name || r.person.employeeCode}</p><p className="text-xs text-muted-foreground">{r.person.employeeCode}</p></TableCell>
                  <TableCell className="px-2 py-1.5"><p>{r.salaryComponent.name}</p><p className="text-xs text-muted-foreground">{r.salaryComponent.kind === 'DEDUCTION' ? 'Deduction' : 'Earning'}</p></TableCell>
                  <TableCell className={cn('px-2 py-1.5 tabular-nums', r.salaryComponent.kind === 'DEDUCTION' && 'text-negative-ink')}>{r.salaryComponent.kind === 'DEDUCTION' ? '−' : ''}{formatMoney(r.amount, 'INR')}</TableCell>
                  <TableCell className="whitespace-normal break-words px-2 py-1.5">{r.note}</TableCell>
                  <TableCell className="whitespace-normal px-2 py-1.5 text-xs text-muted-foreground">{formatDoneBy(r.updatedAt, r.updatedBy)}</TableCell>
                  <TableCell className="px-1 py-1 text-right">
                    {open && (
                      <div className="flex justify-end">
                        <Button variant="ghost" size="icon" className="size-8" aria-label={`Change input for ${r.person.employeeCode}`} onClick={() => setEditing(r)}><Pencil className="size-3.5" /></Button>
                        <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove input for ${r.person.employeeCode}`} onClick={() => setRemoving(r)}><Trash2 className="size-3.5" /></Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ))}
      {data && data.total > PAGE && (
        <nav aria-label="Input pages" className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground tabular-nums">{(page - 1) * PAGE + 1}–{Math.min(page * PAGE, data.total)} of {data.total}</span>
          <div className="flex gap-1">
            <Button size="sm" variant="secondary" className="min-h-9 rounded-full" disabled={page <= 1 || stale} onClick={() => setPage(page - 1)}><ChevronLeft aria-hidden />Previous</Button>
            <Button size="sm" variant="secondary" className="min-h-9 rounded-full" disabled={page * PAGE >= data.total || stale} onClick={() => setPage(page + 1)}>Next<ChevronRight aria-hidden /></Button>
          </div>
        </nav>
      )}
      {editing && (
        <InputDrawer
          runId={runId}
          existing={editing === 'new' ? undefined : { id: editing.id, person: editing.person, salaryComponentId: editing.salaryComponent.id, amount: editing.amount, note: editing.note }}
          close={() => setEditing(null)}
        />
      )}
      {fromSheet && <InputsSheetDrawer runId={runId} onClose={() => setFromSheet(false)} />}
      {closing && (
        <Dialog open onOpenChange={(next) => { if (!next && !close.isPending) setClosing(false) }}>
          <DialogContent className="rounded-3xl sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Close the inputs?</DialogTitle>
              <DialogDescription>Nothing can be added, changed, removed or loaded from a sheet until they are reopened (with the reason). The pay can still be worked out, and the run can be sent for approval.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose disabled={close.isPending} render={<Button type="button" variant="secondary" />}>Cancel</DialogClose>
              <Button variant="gold" disabled={close.isPending} onClick={() => close.mutate({ runId }, { onError: () => setClosing(false) })}>{close.isPending ? 'Closing…' : 'Close inputs'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {reopening && (
        <ReasonDialog
          title="Reopen the inputs?"
          label="Why they are reopened"
          confirm="Reopen"
          required
          destructive={false}
          pending={reopen.isPending}
          error={reopen.error ? errorMessage(reopen.error) : null}
          onConfirm={(reason) => reopen.mutate({ runId, reason: reason ?? '' })}
          onClose={() => { if (!reopen.isPending) { setReopening(false); reopen.reset() } }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Remove this input?"
          description={`${removing.salaryComponent.name} of ${formatMoney(removing.amount, 'INR')} for ${removing.person.name || removing.person.employeeCode}. The removal is kept in the change history.`}
          confirm={remove.isPending ? 'Removing…' : 'Remove'}
          pending={remove.isPending}
          onConfirm={() => remove.mutate({ runId, id: removing.id })}
          onClose={() => { if (!remove.isPending) setRemoving(null) }}
        />
      )}
    </section>
  )
}
