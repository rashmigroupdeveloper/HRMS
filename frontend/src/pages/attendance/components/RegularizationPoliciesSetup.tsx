import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { EmptyState } from '@/components/EmptyState'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { SavingLabel } from './SavingLabel'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { SharedListNote } from '@/components/SharedListNote'
import { RegularizationPolicyRowsSkeleton } from '@/components/skeletons/attendance/SetupSkeleton'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAccess } from '@/hooks/useAccess'
import { type client, orpc } from '@/lib/orpc'
import { cn } from '@/lib/utils'
import { SETUP_ICONS } from './labels'
import { SetupCard } from './SetupCard'
import { ShiftCode } from './ShiftChips'

type Policy = Awaited<ReturnType<typeof client.attendance.regularizationPolicies.list>>[number]
type CloseRule = Policy['closeRule']

// Regularization policies (the user, 2026-12-11 - replaces "at most 30 days back"): when a day may be regularized or
// asked on duty - one window for both. It opens some hours after that day's shift ends and closes either some hours
// after it opens or at a time some days later (the company's rule: at the shift's end, until 04:00 two days later). Each
// shift names one (compulsory, on the shift). Shared by every company: changing them needs Attendance setup Edit for all
// companies. Not dated - a change applies to requests asked from then on.
export function RegularizationPoliciesSetup() {
  const policies = useQuery(orpc.attendance.regularizationPolicies.list.queryOptions({ input: { includeInactive: true } }))
  const canChange = useAccess().coversGroup('ATTENDANCE_SETUP')
  const [editing, setEditing] = useState<Policy | 'new' | null>(null)
  return (
    <SetupCard
      icon={SETUP_ICONS.regularization}
      title="Regularization policies"
      count={policies.data?.filter((p) => p.isActive).length}
      summary="When a day can be regularized or asked on duty"
      hint="A day can be regularized (a missed punch) or asked on duty only inside its window: it opens some hours after that day's shift ends and closes after some hours, or at a time some days later. Each shift follows one policy - chosen on the shift. Once a day's window has closed, only HR can correct it. A change applies to requests asked from then on."
      action={
        canChange && (
          <Button variant="gold" size="sm" onClick={() => setEditing('new')}>
            <Plus /> Add a policy
          </Button>
        )
      }
    >
      <SharedListNote area="ATTENDANCE_SETUP" label="Attendance setup" what="changing the regularization policies" />
      <FormError error={policies.error} />
      {policies.data?.length === 0 && <EmptyState className="py-6" title="No regularization policies yet" hint="Add the first policy - every shift needs one." />}
      <Table className={policies.data?.length === 0 ? 'hidden' : undefined}>
        <TableHeader>
          <TableRow>
            <TableHead>Policy</TableHead>
            <TableHead className="hidden sm:table-cell">Window</TableHead>
            <TableHead className="hidden md:table-cell">Shifts</TableHead>
            <TableHead className="w-12" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {policies.isPending && <RegularizationPolicyRowsSkeleton />}
          {policies.data?.map((p) => (
            <TableRow key={p.id} className={p.isActive ? undefined : 'text-muted-foreground'}>
              <TableCell className="whitespace-normal">
                <span className="font-medium">{p.name}</span>
                {!p.isActive && (
                  <span className="ml-2 inline-flex">
                    <Pill tone="neutral">Retired</Pill>
                  </span>
                )}
                {/* a phone: the window under the name */}
                <span className="block text-xs text-muted-foreground sm:hidden">{p.summary}</span>
              </TableCell>
              <TableCell className="hidden whitespace-normal sm:table-cell">{p.summary}</TableCell>
              <TableCell className="hidden md:table-cell">
                {p.shifts.length ? (
                  <span className="flex flex-wrap gap-1">
                    {p.shifts.map((s) => (
                      <span key={s.id} title={s.name} className={cn(!s.isActive && 'opacity-50')}>
                        <ShiftCode code={s.code} />
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">No shift yet</span>
                )}
              </TableCell>
              <TableCell className="text-right">
                {canChange && (
                  <Button variant="ghost" size="icon" aria-label={`Edit ${p.name}`} title="Edit" onClick={() => setEditing(p)}>
                    <Pencil />
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {editing && <PolicyDialog policy={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </SetupCard>
  )
}

// the closing day, counted from the day the window opens (the user, 2026-12-11)
const CLOSE_DAYS: [number, string][] = [
  [1, 'The next day'],
  [2, 'Two days later'],
  [3, 'Three days later'],
  [4, 'Four days later'],
  [5, 'Five days later'],
  [6, 'Six days later'],
  [7, 'A week later'],
]
const CLOSE_RULES: [CloseRule, string][] = [
  ['FIXED_TIME', 'Closes at a time'],
  ['AFTER_OPENING', 'Open for some hours'],
]
// hours as typed ("3", "1.5") -> minutes
const toMinutes = (text: string) => Math.round(Number(text) * 60)
const hoursOf = (minutes: number | null) => (minutes === null ? '' : String(minutes / 60))
// the small segmented control of the dialog (as the regularization dialog's)
const chip = (active: boolean) =>
  cn('rounded-full px-3 py-2.5 text-xs leading-4 font-medium sm:py-1.5', active ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground')

function PolicyDialog({ policy, onClose }: { policy: Policy | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  // what the form opened with - anything different is unsaved input (a new one: the company's rule, 2026-12-11)
  const [initial] = useState(() => ({
    name: policy?.name ?? '',
    opensAfter: policy ? hoursOf(policy.opensAfterMinutes) : '0',
    closeRule: policy?.closeRule ?? ('FIXED_TIME' as CloseRule),
    openFor: policy ? hoursOf(policy.openForMinutes) : '24',
    closeDays: String(policy?.closeDaysAfter ?? 2),
    closeAt: policy?.closeAt ?? '04:00',
  }))
  const [v, setV] = useState(initial)
  const dirty = (Object.keys(v) as (keyof typeof v)[]).some((k) => v[k] !== initial[k])
  const done = {
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: orpc.attendance.key() })
      onClose()
    },
  }
  const create = useMutation(orpc.attendance.regularizationPolicies.create.mutationOptions(done))
  const update = useMutation(orpc.attendance.regularizationPolicies.update.mutationOptions(done))
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((x) => ({ ...x, [k]: e.target.value }))
  const fixed = v.closeRule === 'FIXED_TIME'
  const data = {
    name: v.name,
    opensAfterMinutes: toMinutes(v.opensAfter) || 0,
    closeRule: v.closeRule,
    openForMinutes: fixed ? null : toMinutes(v.openFor),
    closeDaysAfter: fixed ? Number(v.closeDays) : null,
    closeAt: fixed ? v.closeAt : null,
  }
  const ready = !!v.name.trim() && v.opensAfter.trim() !== '' && (fixed ? !!v.closeAt : Number(v.openFor) >= 1)
  const field = (id: keyof typeof v, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1">
      <Label htmlFor={`rp-${id}`} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Input id={`rp-${id}`} className="h-9 rounded-xl" value={String(v[id])} onChange={set(id)} {...props} />
    </div>
  )
  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={dirty} busy={create.isPending || update.isPending} className="rounded-3xl sm:max-w-lg">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-1">
          {policy ? `Edit ${policy.name}` : 'Add a regularization policy'}
          <InfoTip label="How the regularization window works">
            The same window for a missed punch and for on duty - neither can be asked before the day&apos;s shift ends. Example: a 09:00-18:00 shift on 3 Dec, opening at its end and closing at 04:00
            two days later, can be regularized from 3 Dec 18:00 to 5 Dec 04:00. A night shift ending in the morning counts its days from that morning.
          </InfoTip>
        </DialogTitle>
        <DialogDescription>{policy ? 'A change applies to requests asked from now on.' : 'It applies once a shift follows it.'}</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">{field('name', 'Name', { placeholder: 'e.g. Standard, Plant workers' })}</div>
        <div className="col-span-2">{field('opensAfter', "Opens: hours after the day's shift ends (0 = at its end)", { type: 'number', min: 0, max: 168, step: 0.5 })}</div>
        <div className="col-span-2 grid grid-cols-2 gap-0.5 rounded-full bg-surface-2 p-0.5">
          {CLOSE_RULES.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={v.closeRule === value} onClick={() => setV((x) => ({ ...x, closeRule: value }))} className={chip(v.closeRule === value)}>
              {label}
            </button>
          ))}
        </div>
        {fixed ? (
          <>
            <div className="space-y-1">
              <Label htmlFor="rp-closeDays" className="text-xs text-muted-foreground">
                Closes on (from the day it opens)
              </Label>
              <NativeSelect id="rp-closeDays" className="h-9 w-full rounded-xl" value={v.closeDays} onChange={set('closeDays')}>
                {CLOSE_DAYS.map(([days, label]) => (
                  <NativeSelectOption key={days} value={String(days)}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            {field('closeAt', 'At', { type: 'time' })}
          </>
        ) : (
          <div className="col-span-2">{field('openFor', 'Stays open for (hours)', { type: 'number', min: 1, max: 744, step: 0.5 })}</div>
        )}
      </div>
      <FormError error={create.error ?? update.error} />
      <DialogFooter>
        {policy && (
          <Button variant="ghost" className="mr-auto" disabled={update.isPending} onClick={() => update.mutate({ id: policy.id, isActive: !policy.isActive })}>
            {policy.isActive ? 'Retire' : 'Re-activate'}
          </Button>
        )}
        <DialogCancel disabled={create.isPending || update.isPending} />
        <Button
          variant="gold"
          disabled={!ready || create.isPending || update.isPending}
          onClick={() => (policy ? update.mutate({ id: policy.id, ...data }) : create.mutate(data))}
        >
          <SavingLabel busy={create.isPending || update.isPending}>Save</SavingLabel>
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}
