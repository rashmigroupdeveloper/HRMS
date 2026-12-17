import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Check, Search } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { RowsSkeleton } from '@/components/skeletons/common/RowsSkeleton'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { cn, formatDate } from '@/lib/utils'
import { TeamChip } from '@/pages/joining-tasks/components/Chips'
import { dueStatus, type JoiningTask } from '@/pages/joining-tasks/components/labels'

// Marking a joining task done - on the Joining checklist page and on an employee's profile (2026-12-17). What it asks
// for follows the task's kind: a plain task an optional note; a unit from stock the unit handed over, picked from what
// is in stock now (marking done issues it to the employee, as on the Assets page); the work e-mail the address IT made,
// saved on the employee - only while they have none: an address they already have is shown, not changed (the user,
// 2026-12-17). "Not needed" closes the task without doing it, with a compulsory reason.
export function JoiningTaskDialog({ task, onClose }: { task: JoiningTask; onClose: () => void }) {
  const { can } = useAccess()
  const queryClient = useQueryClient()
  const stock = task.kind === 'ASSET'
  const email = task.kind === 'WORK_EMAIL'
  // "done", or closing it as not needed
  const [closing, setClosing] = useState(false)
  // a note kept by an undo is filled in again; a work e-mail the employee already has is the one the task records
  const hasEmail = email && !!task.workEmail
  const [note, setNote] = useState(task.note ?? '')
  const [workEmail, setWorkEmail] = useState(task.workEmail ?? '')
  const [assetId, setAssetId] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [reason, setReason] = useState('')
  // the stock is read with the Assets access - HR without it cannot hand a unit over (the server says the same)
  const seesStock = can('ASSETS')
  const codes = task.assetCategories?.map((c) => c.code) ?? []
  const what = task.assetCategories?.map((c) => c.name ?? c.code).join(' / ') || 'unit'
  const units = useQuery({
    ...orpc.assets.list.queryOptions({ input: { view: 'STOCK', categoryCodes: codes, search: search.trim() || undefined, page: 1 } }),
    enabled: stock && seesStock && codes.length > 0 && !closing,
    placeholderData: keepPreviousData,
  })
  const saved = {
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: orpc.joiningTasks.key() })
      // the unit is with the employee now; the profile shows the work e-mail
      if (stock) void queryClient.invalidateQueries({ queryKey: orpc.assets.key() })
      if (email) void queryClient.invalidateQueries({ queryKey: orpc.employees.key() })
      onClose()
    },
  }
  const complete = useMutation(orpc.joiningTasks.complete.mutationOptions(saved))
  const notNeeded = useMutation(orpc.joiningTasks.markNotNeeded.mutationOptions(saved))
  const pending = complete.isPending || notNeeded.isPending
  const due = dueStatus(task)
  const dirty = note.trim() !== (task.note ?? '') || workEmail.trim() !== (task.workEmail ?? '') || assetId !== null || !!reason.trim()
  const ready = closing ? reason.trim().length >= 3 : stock ? assetId !== null : email ? /^\S+@\S+\.\S+$/.test(workEmail.trim()) : true

  function save() {
    if (closing) return notNeeded.mutate({ id: task.id, reason: reason.trim() })
    complete.mutate({
      id: task.id,
      note: note.trim() || null,
      ...(stock && assetId !== null && { assetId }),
      ...(email && { workEmail: workEmail.trim() }),
    })
  }

  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={dirty} busy={pending} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{task.name}</DialogTitle>
        <DialogDescription>
          For {task.employee.name} ({task.employee.employeeCode}).
          {task.description && <span className="mt-1 block">{task.description}</span>}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap items-center gap-2">
        <TeamChip team={task.team} />
        <Pill tone={due.tone}>{due.text}</Pill>
        <span className="text-xs text-muted-foreground">{formatDate(task.dueDate)}</span>
      </div>
      <form
        id="joining-task-form"
        // min-w-0: the dialog is a grid - without it a long unit line widens the form past a phone's screen
        className="min-w-0 space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready && !pending) save()
        }}
      >
        {closing ? (
          <div className="space-y-1.5">
            <Label htmlFor="task-reason" className="text-xs text-muted-foreground">
              Why it is not needed<span className="text-negative-ink">*</span>
            </Label>
            <Textarea id="task-reason" autoFocus rows={2} className="min-h-0 rounded-xl" maxLength={500} placeholder="e.g. works on the shop floor - no laptop" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        ) : (
          <>
            {stock && !seesStock && (
              <p className="rounded-2xl bg-warning/15 px-3.5 py-2.5 text-sm text-warning-ink">
                Handing over a {what} needs the {task.team} role with IT &amp; workplace assets: Edit - give the task to someone of that team, or close
                it as not needed.
              </p>
            )}
            {stock && seesStock && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="task-unit-search" className="flex items-center gap-1 text-xs text-muted-foreground">
                    Unit handed over<span className="text-negative-ink">*</span>
                    <InfoTip label="About handing over a unit">
                      Only units that are in stock, in good condition and with nobody are listed. Marking the task done issues the unit to the employee -
                      they see it under My assets, and it comes back through the Assets page.
                    </InfoTip>
                  </Label>
                  {units.data && <span className="text-xs text-muted-foreground tabular-nums">{units.data.total} in stock</span>}
                </div>
                <div className="relative">
                  <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input id="task-unit-search" className="h-9 rounded-full pl-9" placeholder="Asset tag, serial, brand or model" value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
                {units.isPending && codes.length > 0 && <RowsSkeleton rows={3} rowClassName="h-11 rounded-xl" label="Loading the stock" />}
                {(units.data?.total === 0 || !codes.length) && (
                  <p className="rounded-2xl bg-warning/15 px-3.5 py-2.5 text-sm text-warning-ink">
                    {search.trim() && codes.length ? (
                      'No unit in stock matches.'
                    ) : (
                      <>
                        No {what} in stock - register the unit on{' '}
                        <Link to="/manage/assets" className="underline underline-offset-2">
                          Assets
                        </Link>{' '}
                        first.
                      </>
                    )}
                  </p>
                )}
                {!!units.data?.items.length && (
                  <ul role="radiogroup" aria-label="Units in stock" className={cn('max-h-52 space-y-1 overflow-y-auto', units.isPlaceholderData && 'opacity-60')}>
                    {units.data.items.map((u) => (
                      <li key={u.id}>
                        <label
                          className={cn(
                            'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-3 py-1.5 text-sm ring-1 transition-colors',
                            assetId === u.id ? 'bg-gold-soft ring-gold' : 'ring-border hover:bg-surface-2',
                          )}
                        >
                          <input type="radio" name="task-unit" className="size-4 accent-foreground" checked={assetId === u.id} onChange={() => setAssetId(u.id)} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium tabular-nums">{u.assetTag}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {[u.category.name, [u.brand, u.model].filter(Boolean).join(' '), u.serialNumber && `SN ${u.serialNumber}`, u.plant.name].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                {units.data && units.data.total > units.data.items.length && <p className="text-xs text-muted-foreground">Showing the first {units.data.items.length} - search to find another.</p>}
              </div>
            )}
            {email && (
              <div className="space-y-1.5">
                <Label htmlFor="task-email" className="flex items-center gap-1 text-xs text-muted-foreground">
                  Work e-mail<span className="text-negative-ink">*</span>
                  <InfoTip label="About the work e-mail">
                    Saved as the employee&apos;s work e-mail. From then on the system&apos;s e-mails to them go to it instead of the personal address. The task gives
                    the first address only - it never replaces one.
                  </InfoTip>
                </Label>
                <Input id="task-email" type="email" autoFocus={!hasEmail} readOnly={hasEmail} className={cn('h-10 rounded-xl', hasEmail && 'bg-surface-2/80')} maxLength={254} placeholder="name@company.com" value={workEmail} onChange={(e) => setWorkEmail(e.target.value)} />
                {hasEmail && <p className="text-xs text-muted-foreground">Already on the employee&apos;s record - changing it is done in Edit details on their profile (Employees: Edit).</p>}
              </div>
            )}
            {(!stock || seesStock) && (
              <div className="space-y-1.5">
                <Label htmlFor="task-note" className="text-xs text-muted-foreground">
                  Note (optional)
                </Label>
                <Input id="task-note" autoFocus={(!stock && !email) || hasEmail} className="h-10 rounded-xl" maxLength={500} placeholder={stock ? 'e.g. with charger and bag' : 'Anything worth keeping'} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            )}
          </>
        )}
      </form>
      <FormError error={complete.error ?? notNeeded.error ?? units.error} />
      <DialogFooter className="sm:justify-between">
        {closing ? (
          <Button type="button" variant="ghost" disabled={pending} onClick={() => setClosing(false)}>
            Back
          </Button>
        ) : (
          <Button type="button" variant="ghost" className="text-muted-foreground" disabled={pending} onClick={() => setClosing(true)}>
            <Ban /> Not needed…
          </Button>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <DialogCancel disabled={pending} />
          {(closing || !stock || seesStock) && (
            <Button type="submit" form="joining-task-form" variant="gold" disabled={!ready || pending}>
              {closing ? (
                <>
                  <Ban /> {notNeeded.isPending ? 'Saving…' : 'Close as not needed'}
                </>
              ) : (
                <>
                  <Check /> {complete.isPending ? 'Saving…' : 'Mark done'}
                </>
              )}
            </Button>
          )}
        </div>
      </DialogFooter>
    </FormDialog>
  )
}
