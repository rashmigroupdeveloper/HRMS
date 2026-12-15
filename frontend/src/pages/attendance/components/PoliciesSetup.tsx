import { ExportButton } from '@/components/ExportButton'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { SavingLabel } from './SavingLabel'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { SharedListNote } from '@/components/SharedListNote'
import { PolicyRowsSkeleton } from '@/components/skeletons/attendance/SetupSkeleton'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { formatDate, fromDateInput, toDateInput, todayDay } from '@/lib/utils'
import { hours, SETUP_ICONS } from './labels'
import { SetupCard } from './SetupCard'

type Policy = Awaited<ReturnType<typeof client.attendance.policies.list>>[number]

// the punch windows in words (2026-12-15) - "any" when a side has no limit
const windowText = (before: number | null, after: number | null) => `${before ?? 'any'} before – ${after ?? 'any'} after`

// The attendance policies (the user, 2026-11-22): the rules a day is judged by, apart from the shift's timing - the punch
// windows (the user, 2026-12-15 - the grace in / out of 2026-12-10 became the late-in / early-out limits: in later / out
// earlier = that half absent, and the hours must be stayed; an in before the early-in limit or an out after the late-out
// limit is ignored - a wide late-in limit makes a flexi shift), the full / half day hours from the first in to the last
// out, every Nth late day of a month losing its first half. The late-in and early-out limits are compulsory (0 = none),
// the early-in and late-out ones optional (empty = any time). Given on an employee's schedule; without one, the default policy.
// Shared by every company: changing them needs Attendance setup Edit for all companies. Dated (the user, 2026-11-23): a
// change of the rules applies from a date - the days before keep the rules they had.
export function PoliciesSetup() {
  const policies = useQuery(orpc.attendance.policies.list.queryOptions({ input: { includeInactive: true } }))
  const canChange = useAccess().coversGroup('ATTENDANCE_SETUP')
  const [editing, setEditing] = useState<Policy | 'new' | null>(null)
  const rules = (p: Policy) =>
    [
      p.latesPerHalfDayCut && `every ${p.latesPerHalfDayCut === 1 ? '' : `${ordinal(p.latesPerHalfDayCut)} `}late = first half absent`,
    ].filter(Boolean)
  return (
    <SetupCard
      icon={SETUP_ICONS.policies}
      title="Attendance policies"
      count={policies.data?.filter((p) => p.isActive).length}
      summary="The rules a day is judged by - punch windows, full and half day, lates"
      hint="The rules a day is judged by: the punch windows for coming in and for leaving (a wide one makes a flexi shift), the hours from the first punch in to the last out for a full and a half day, and the late rule. Given on an employee's schedule - without one, the default policy. A change applies from a date you choose; the days before keep the rules they had."
      action={
        <div className="flex flex-wrap items-center gap-2">
          <ExportButton disabled={!policies.data?.length || policies.isFetching} load={() => client.attendance.exportSetup({ section: 'policies' })} />
          {canChange && (
            <Button variant="gold" size="sm" onClick={() => setEditing('new')}>
              <Plus /> Add a policy
            </Button>
          )}
        </div>
      }
    >
      <SharedListNote area="ATTENDANCE_SETUP" label="Attendance setup" what="changing the policies" />
      <FormError error={policies.error} />
      {policies.data?.length === 0 && <EmptyState className="py-6" title="No policies yet" hint="Add the first policy." />}
      <Table className={policies.data?.length === 0 ? 'hidden' : undefined}>
        <TableHeader>
          <TableRow>
            <TableHead>Policy</TableHead>
            <TableHead>Punch windows (min)</TableHead>
            <TableHead>Full / half day</TableHead>
            <TableHead className="hidden md:table-cell">Late rules</TableHead>
            <TableHead className="w-12" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {policies.isPending && <PolicyRowsSkeleton />}
          {policies.data?.map((p) => (
            <TableRow key={p.id} className={p.isActive ? undefined : 'text-muted-foreground'}>
              <TableCell>
                <span className="font-medium">{p.name}</span>
                <span className="ml-2 inline-flex gap-1">
                  {p.isDefault && <Pill tone="gold">Default</Pill>}
                  {!p.isActive && <Pill tone="neutral">Retired</Pill>}
                  {p.versions.some((x) => x.upcoming) && <Pill tone="info">Changes {formatDate(p.versions.find((x) => x.upcoming)!.effectiveFrom)}</Pill>}
                </span>
                {sinceText(p.from) && <span className="block text-xs text-muted-foreground">{sinceText(p.from)}</span>}
              </TableCell>
              <TableCell className="text-xs tabular-nums">
                <span className="block">In {windowText(p.earlyInLimitMinutes, p.lateInLimitMinutes)} the start</span>
                <span className="block">Out {windowText(p.earlyOutLimitMinutes, p.lateOutLimitMinutes)} the end</span>
              </TableCell>
              <TableCell className="tabular-nums">
                {p.fullDayMinutes === null ? 'whole shift' : hours(p.fullDayMinutes)} / {hours(p.halfDayMinutes)}
              </TableCell>
              <TableCell className="hidden md:table-cell">
                {rules(p).length ? (
                  <span className="flex flex-wrap gap-1">
                    {rules(p).map((rule) => (
                      <span key={String(rule)} className="rounded-full bg-surface-2 px-2.5 py-1 text-xs text-foreground/80">
                        {rule}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">—</span>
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

// a version from the start (2000-01-01) has no date worth showing
const FROM_THE_START = Date.UTC(2000, 0, 1)
const sinceText = (from: Date) => (from.getTime() <= FROM_THE_START ? null : `These rules since ${formatDate(from)}`)

// 3 -> "3rd" (the simulation of 2026-11-22 found "3th")
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`

// hours as typed ("9", "4.5") -> minutes; '' -> null
const toMinutes = (text: string) => (text.trim() === '' ? null : Math.round(Number(text) * 60))
const toNumber = (text: string) => (text.trim() === '' ? null : Math.round(Number(text)))

function PolicyDialog({ policy, onClose }: { policy: Policy | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  // what the form opened with - anything different is unsaved input
  const [initial] = useState(() => ({
    name: policy?.name ?? '',
    // the punch windows (2026-12-15): '' = no limit on that side
    earlyIn: policy?.earlyInLimitMinutes == null ? '' : String(policy.earlyInLimitMinutes),
    lateIn: String(policy?.lateInLimitMinutes ?? 10),
    earlyOut: String(policy?.earlyOutLimitMinutes ?? 0),
    lateOut: policy?.lateOutLimitMinutes == null ? '' : String(policy.lateOutLimitMinutes),
    full: policy?.fullDayMinutes === null || policy === null ? '' : String(policy.fullDayMinutes / 60),
    half: String((policy?.halfDayMinutes ?? 240) / 60),
    lates: policy?.latesPerHalfDayCut ? String(policy.latesPerHalfDayCut) : '',
    isDefault: policy?.isDefault ?? false,
    // the date changed rules apply from (an existing policy - 2026-11-23)
    from: toDateInput(todayDay()),
  }))
  const [v, setV] = useState(initial)
  const dirty = (Object.keys(v) as (keyof typeof v)[]).some((k) => v[k] !== initial[k])
  const RULES = ['earlyIn', 'lateIn', 'earlyOut', 'lateOut', 'full', 'half', 'lates'] as const
  const rulesChanged = !!policy && RULES.some((k) => v[k] !== initial[k])
  // the late-in and early-out limits are compulsory (0 = none)
  const needsGrace = v.lateIn.trim() === '' || v.earlyOut.trim() === ''
  // a late arrival must have the time to stay the hours (checked when saving too)
  const outTooShort = v.lateOut.trim() !== '' && Number(v.lateOut) < Number(v.lateIn)
  const past = rulesChanged && !!v.from && fromDateInput(v.from)! < todayDay()
  const done = {
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: orpc.attendance.key() })
      onClose()
    },
  }
  const create = useMutation(orpc.attendance.policies.create.mutationOptions(done))
  const update = useMutation(orpc.attendance.policies.update.mutationOptions(done))
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((x) => ({ ...x, [k]: e.target.value }))
  const data = {
    name: v.name,
    earlyInLimitMinutes: toNumber(v.earlyIn),
    lateInLimitMinutes: Number(v.lateIn) || 0,
    earlyOutLimitMinutes: Number(v.earlyOut) || 0,
    lateOutLimitMinutes: toNumber(v.lateOut),
    fullDayMinutes: toMinutes(v.full),
    halfDayMinutes: toMinutes(v.half) ?? 0,
    latesPerHalfDayCut: toNumber(v.lates),
  }
  const field = (id: keyof typeof v, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1">
      <Label htmlFor={`po-${id}`} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Input id={`po-${id}`} className="h-9 rounded-xl" value={String(v[id])} onChange={set(id)} {...props} />
    </div>
  )
  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={dirty} busy={create.isPending || update.isPending} className="rounded-3xl sm:max-w-lg">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-1">
          {policy ? `Edit ${policy.name}` : 'Add a policy'}
          <InfoTip label="How a day is judged by these rules">
            An in before the in window or an out after the out window is ignored - a day left without an in or out is a missed punch. In after the in window = the first half absent; out before the out
            window = the second half absent. Inside them the hours must still be stayed, from the first punch in to the last out (the break inside them): 09:05 in needs 18:05 out. So a wide in
            window is a flexi shift - with 120 min after the start, in 10:45 needs out 19:45. Late counts from the shift&apos;s start, in each attendance month - so &quot;every Nth late&quot; counts
            the arrivals after the start inside the window, and 1 makes each of them lose the first half.
          </InfoTip>
        </DialogTitle>
        <DialogDescription>{policy ? 'A change of the rules applies from the date you choose below.' : 'Its rules apply once a schedule names it, or it is the default.'}</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">{field('name', 'Name', { placeholder: 'e.g. Staff, Workers' })}</div>
        {field('earlyIn', 'In from: minutes before the start', { type: 'number', min: 0, max: 720, placeholder: 'any time' })}
        {field('lateIn', 'In until: minutes after the start', { type: 'number', min: 0, max: 720 })}
        {field('earlyOut', 'Out from: minutes before the end', { type: 'number', min: 0, max: 720 })}
        {field('lateOut', 'Out until: minutes after the end', { type: 'number', min: 0, max: 720, placeholder: 'any time' })}
        {outTooShort && <p className="col-span-2 text-xs text-destructive">&quot;Out until&quot; must be at least {v.lateIn} min - someone coming in at the end of the in window must have the time to stay the hours.</p>}
        {field('half', 'Half day: hours from in to out', { type: 'number', min: 0, step: 0.5 })}
        {field('full', 'Full day: hours (empty = the whole shift)', { type: 'number', min: 0, step: 0.5, placeholder: 'whole shift' })}
        <div className="col-span-2">{field('lates', 'Every Nth late = first half absent (empty = off)', { type: 'number', min: 1, max: 31, placeholder: 'e.g. 3' })}</div>
      </div>
      {rulesChanged && (
        <div className="space-y-1 rounded-2xl bg-gold-soft/40 p-3">
          <div className="flex items-center gap-1">
            <Label htmlFor="po-from" className="text-xs text-muted-foreground">
              The new rules apply from
            </Label>
            <InfoTip label="What the date changes">Days before this date keep the rules they had, also when they are worked out again later.</InfoTip>
          </div>
          <Input id="po-from" type="date" className="h-9 w-48 rounded-xl" value={v.from} onChange={set('from')} />
          {/* what saving will do now stays on the screen */}
          {past && <p className="text-xs text-warning-ink">The days from this date up to today are worked out again after you save - for many people in the background, shown at the top of this page.</p>}
        </div>
      )}
      {policy && policy.versions.length > 1 && (
        <section className="space-y-1">
          <h3 className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">History</h3>
          <ul className="divide-y text-xs">
            {[...policy.versions].reverse().map((x) => (
              <li key={String(x.effectiveFrom)} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
                <span className="font-medium">
                  {x.effectiveFrom.getTime() <= FROM_THE_START ? 'From the start' : `From ${formatDate(x.effectiveFrom)}`}
                  {x.current && <span className="ml-1.5 text-positive-ink">in force</span>}
                  {x.upcoming && <span className="ml-1.5 text-info-ink">upcoming</span>}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  in {windowText(x.earlyInLimitMinutes, x.lateInLimitMinutes)} · out {windowText(x.earlyOutLimitMinutes, x.lateOutLimitMinutes)} · {x.fullDayMinutes === null ? 'whole shift' : hours(x.fullDayMinutes)} / {hours(x.halfDayMinutes)}
                  {x.by ? ` · ${x.by.name}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!policy?.isDefault && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={v.isDefault} onChange={(e) => setV((x) => ({ ...x, isDefault: e.target.checked }))} /> The default policy (for employees with none set)
        </label>
      )}
      <FormError error={create.error ?? update.error} />
      <DialogFooter>
        {policy && !policy.isDefault && (
          <Button variant="ghost" className="mr-auto" disabled={update.isPending} onClick={() => update.mutate({ id: policy.id, isActive: !policy.isActive })}>
            {policy.isActive ? 'Retire' : 'Re-activate'}
          </Button>
        )}
        <DialogCancel disabled={create.isPending || update.isPending} />
        <Button
          variant="gold"
          disabled={!v.name.trim() || !v.half || needsGrace || outTooShort || (rulesChanged && !v.from) || create.isPending || update.isPending}
          onClick={() => {
            if (!policy) return create.mutate({ ...data, isDefault: v.isDefault })
            // the rules only when changed - then with their date
            const { name, ...rules } = data
            update.mutate({ id: policy.id, name, ...(rulesChanged && { ...rules, effectiveFrom: fromDateInput(v.from)! }), ...(v.isDefault && !policy.isDefault && { isDefault: true as const }) })
          }}
        >
          <SavingLabel busy={create.isPending || update.isPending}>Save</SavingLabel>
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}
