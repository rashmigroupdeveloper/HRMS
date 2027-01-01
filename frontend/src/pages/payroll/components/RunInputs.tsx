import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDeferredValue, useState } from 'react'
import { FileSpreadsheet, Lock, Pencil, Plus, Trash2, Undo2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { ReasonDialog } from '@/components/ReasonDialog'
import { RunInputsSkeleton } from '@/components/skeletons/payroll/RunInputsSkeleton'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { type client, orpc } from '@/lib/orpc'
import { cn, errorMessage, formatDoneBy, formatMoney } from '@/lib/utils'
import { CloseInputsDialog } from './CloseInputsDialog'
import { InputDrawer } from './InputDrawer'
import { InputsSheetDrawer } from './InputsSheetDrawer'
import { INPUTS_HINT, INPUT_COLUMNS, INPUT_WIDTHS, INPUT_WIDTHS_CLOSED } from './payroll-labels'
import { RangePager, RunPanel, SearchPill } from './RunPanel'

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
  const reopen = useMutation({ ...orpc.payroll.inputs.reopen.mutationOptions(), onSuccess: () => setReopening(false), onSettled: reload })
  // the inputs can be changed only while open (not while the run loads - the buttons stay, disabled, so nothing jumps)
  const open = canChange && inputsClosedAt === null
  const data = query.data
  const stale = query.isFetching || search.trim() !== deferred
  return (
    <RunPanel label="Inputs of the run">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-x-3 gap-y-2 sm:basis-96">
          <SearchPill value={search} onChange={(text) => { setSearch(text); setPage(1) }} />
          {inputsClosedAt !== undefined && (
            <span className="flex w-full min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground tabular-nums sm:w-auto">
              <Pill tone={inputsClosedAt ? 'positive' : 'neutral'}>{inputsClosedAt ? 'Inputs closed' : 'Inputs open'}</Pill>
              <InfoTip label="About the inputs">{INPUTS_HINT}</InfoTip>
              {inputsClosedAt && formatDoneBy(inputsClosedAt, inputsClosedBy)}
            </span>
          )}
        </div>
        {canChange && (
          <div className="flex flex-wrap gap-2">
            {inputsClosedAt ? (
              <Button variant="secondary" className="h-9 gap-1.5 rounded-full px-4" onClick={() => setReopening(true)}><Undo2 className="size-4" aria-hidden />Reopen to change them</Button>
            ) : (
              <>
                <Button variant="secondary" className="h-9 gap-1.5 rounded-full px-4" disabled={!open} onClick={() => setClosing(true)}><Lock className="size-4" aria-hidden />Close inputs</Button>
                <Button variant="secondary" className="h-9 gap-1.5 rounded-full px-4" disabled={!open} onClick={() => setFromSheet(true)}><FileSpreadsheet className="size-4" aria-hidden />Load from a sheet</Button>
                <Button className="h-9 gap-1.5 rounded-full px-4" disabled={!open} onClick={() => setEditing('new')}><Plus className="size-4" aria-hidden />Add input</Button>
              </>
            )}
          </div>
        )}
      </div>
      {reopenReason && <p className="break-words text-xs text-muted-foreground">Last reopened: {reopenReason}</p>}
      <FormError error={query.error ?? remove.error} />
      {query.isPending ? <RunInputsSkeleton open={canChange && !inputsClosedAt} /> : data && (data.total === 0 ? (
        <EmptyState className="py-6" title={deferred ? 'Nothing matches' : 'No inputs yet'} hint={deferred ? 'Try another name or code.' : 'Incentives, canteen and other amounts for this month only are entered here.'} />
      ) : (
        <div className={cn('transition-opacity', stale && 'opacity-50')}>
          <ul aria-label="Inputs of the run" className="divide-y divide-foreground/8 md:hidden">
            {data.items.map((r) => (
              <li key={r.id} className="space-y-1 py-3 text-sm">
                <p className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate font-medium">{r.person.name || r.person.employeeCode}</span><Amount row={r} /></p>
                <p className="text-xs text-muted-foreground">{r.person.employeeCode} · {r.salaryComponent.name} ({r.salaryComponent.kind === 'DEDUCTION' ? 'deduction' : 'earning'})</p>
                <p className="break-words">{r.note}</p>
                <p className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">{formatDoneBy(r.updatedAt, r.updatedBy)}{open && <RowButtons row={r} onEdit={setEditing} onRemove={setRemoving} />}</p>
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
            <Table aria-label="Inputs of the run" className="min-w-[760px] table-fixed text-[13px]">
              <TableHeader>
                <TableRow>{INPUT_COLUMNS.slice(0, open ? 6 : 5).map((h, i) => <TableHead key={`${h}-${i}`} style={{ width: (open ? INPUT_WIDTHS : INPUT_WIDTHS_CLOSED)[i] }} className={cn(i === 2 && 'text-right')}>{h}</TableHead>)}</TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((r) => (
                  <TableRow key={r.id} className="[&>td]:align-top">
                    <TableCell><p className="truncate text-sm font-medium">{r.person.name || r.person.employeeCode}</p><p className="text-xs text-muted-foreground">{r.person.employeeCode}</p></TableCell>
                    <TableCell className="whitespace-normal"><p>{r.salaryComponent.name}</p><p className="text-xs text-muted-foreground">{r.salaryComponent.kind === 'DEDUCTION' ? 'Deduction' : 'Earning'}</p></TableCell>
                    <TableCell className="text-right"><Amount row={r} /></TableCell>
                    <TableCell className="whitespace-normal break-words">{r.note}</TableCell>
                    <TableCell className="whitespace-normal text-xs text-muted-foreground tabular-nums">{formatDoneBy(r.updatedAt, r.updatedBy)}</TableCell>
                    {open && <TableCell><RowButtons row={r} onEdit={setEditing} onRemove={setRemoving} /></TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      ))}
      {data && <RangePager label="Input pages" page={page} size={PAGE} total={data.total} busy={stale} onPage={setPage} />}
      {editing && (
        <InputDrawer
          runId={runId}
          existing={editing === 'new' ? undefined : { id: editing.id, person: editing.person, salaryComponentId: editing.salaryComponent.id, amount: editing.amount, note: editing.note }}
          close={() => setEditing(null)}
        />
      )}
      {fromSheet && <InputsSheetDrawer runId={runId} onClose={() => setFromSheet(false)} />}
      {closing && <CloseInputsDialog runId={runId} onClose={() => setClosing(false)} />}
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
    </RunPanel>
  )
}

function Amount({ row: { amount, salaryComponent } }: { row: Row }) {
  const cut = salaryComponent.kind === 'DEDUCTION'
  return <span className={cn('text-[15px] font-medium tabular-nums', cut && 'text-negative-ink')}>{cut ? '−' : ''}{formatMoney(amount, 'INR')}</span>
}

function RowButtons({ row, onEdit, onRemove }: { row: Row; onEdit: (row: Row) => void; onRemove: (row: Row) => void }) {
  return (
    <span className="flex justify-end">
      <Button variant="ghost" size="icon" className="size-9 rounded-full" aria-label={`Change input for ${row.person.employeeCode}`} onClick={() => onEdit(row)}><Pencil className="size-3.5" /></Button>
      <Button variant="ghost" size="icon" className="size-9 rounded-full" aria-label={`Remove input for ${row.person.employeeCode}`} onClick={() => onRemove(row)}><Trash2 className="size-3.5" /></Button>
    </span>
  )
}
