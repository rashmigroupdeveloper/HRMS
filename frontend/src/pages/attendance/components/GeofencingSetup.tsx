import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MapPin, Pencil, Search, X } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { EmployeePicker, type PickedEmployee } from '@/components/EmployeePicker'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { Pager } from '@/components/Pager'
import { Pill } from '@/components/Pill'
import { SharedListNote } from '@/components/SharedListNote'
import { PunchPeopleRowsSkeleton, PunchSiteRowsSkeleton } from '@/components/skeletons/attendance/SetupSkeleton'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAccess } from '@/hooks/useAccess'
import { orpc, type client } from '@/lib/orpc'
import { FILTER_SEARCH, FILTER_SELECT, SETUP_ICONS } from './labels'
import { SavingLabel } from './SavingLabel'
import { SetupCard } from './SetupCard'

// Geofencing configuration (the user, 2026-12-29): how people punch from their phone - each work location's punch type,
// and the employees with a type of their own, one or many at once.

type Mode = Awaited<ReturnType<typeof client.attendance.geofencing.people>>['items'][number]['mode']

const MODE: Record<Mode, { label: string; tone: 'neutral' | 'positive' | 'info' }> = {
  OFF: { label: 'Off', tone: 'neutral' },
  GEOFENCED: { label: 'Geofenced punch', tone: 'positive' },
  TRACKED: { label: 'Tracked duty', tone: 'info' },
}
const MODES: Mode[] = ['OFF', 'GEOFENCED', 'TRACKED']
const CANNOT = { NO_LOCATION: 'No work location', NO_FENCE: 'Location has no active fence' } as const
const PAGE_SIZE = 50

export function GeofencingSetup() {
  return (
    <>
      <Sites />
      <People />
    </>
  )
}

function useChanged() {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: orpc.attendance.key() })
}

function Sites() {
  const sites = useQuery(orpc.attendance.geofencing.sites.queryOptions())
  // shared by every company: Attendance setup Edit for all companies
  const canChange = useAccess().coversGroup('ATTENDANCE_SETUP')
  const save = useMutation(orpc.attendance.geofencing.setSites.mutationOptions({ onSuccess: useChanged() }))
  const [ticked, setTicked] = useState<Set<number>>(new Set())
  const rows = sites.data ?? []
  const all = rows.length > 0 && ticked.size === rows.length
  const set = (workLocationIds: number[], mode: Mode) => save.mutate({ workLocationIds, mode }, { onSuccess: () => setTicked(new Set()) })
  return (
    <SetupCard
      icon={MapPin}
      title="Work locations"
      count={sites.data?.length}
      summary="The punch type of everyone assigned there"
      hint="Off: biometric machines only. Geofenced punch: each punch from the phone is made inside the location's fence. Tracked duty: they punch in anywhere from the RashmiOne app, and their route is recorded until they punch out. The fence itself (latitude, longitude and radius) is set in Organization › Work locations. An employee with a type of their own, below, does not follow their location."
    >
      <SharedListNote area="ATTENDANCE_SETUP" label="Attendance setup" what="changing a work location's punch type" />
      {canChange && ticked.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-gold-soft/50 px-3 py-2 text-sm">
          <span className="font-medium">{ticked.size} ticked</span>
          <span className="flex-1" />
          {MODES.map((mode) => (
            <Button key={mode} size="sm" variant="secondary" disabled={save.isPending} onClick={() => set([...ticked], mode)}>
              Set to {MODE[mode].label}
            </Button>
          ))}
        </div>
      )}
      <FormError error={sites.error ?? save.error} />
      {sites.data?.length === 0 ? (
        <EmptyState className="py-6" title="No work locations yet" hint="Add them in Organization › Work locations." />
      ) : (
        <div className="max-h-[24rem] overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {canChange && (
                  <TableHead className="w-10">
                    <Checkbox aria-label="Tick every work location" checked={all} indeterminate={ticked.size > 0 && !all} onCheckedChange={(on) => setTicked(new Set(on ? rows.map((r) => r.id) : []))} />
                  </TableHead>
                )}
                <TableHead>Work location</TableHead>
                <TableHead>Fence</TableHead>
                <TableHead>Punch type</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sites.isPending && <PunchSiteRowsSkeleton change={canChange} />}
              {rows.map((site) => (
                <TableRow key={site.id}>
                  {canChange && (
                    <TableCell>
                      <Checkbox
                        aria-label={`Tick ${site.name}`}
                        checked={ticked.has(site.id)}
                        onCheckedChange={(on) =>
                          setTicked((current) => {
                            const next = new Set(current)
                            if (on) next.add(site.id)
                            else next.delete(site.id)
                            return next
                          })
                        }
                      />
                    </TableCell>
                  )}
                  <TableCell>
                    <span className="font-medium">{site.name}</span> {!site.isActive && <Pill tone="neutral">Retired</Pill>}
                  </TableCell>
                  <TableCell className="tabular-nums">{site.hasFence ? `${site.radiusMeters} m` : <span className="text-warning-ink">Not set</span>}</TableCell>
                  <TableCell>
                    {canChange ? (
                      <NativeSelect aria-label={`Punch type of ${site.name}`} className={FILTER_SELECT} value={site.mode} disabled={save.isPending} onChange={(e) => set([site.id], e.target.value as Mode)}>
                        {MODES.map((mode) => (
                          <NativeSelectOption key={mode} value={mode}>
                            {MODE[mode].label}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    ) : (
                      <Pill tone={MODE[site.mode].tone}>{MODE[site.mode].label}</Pill>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </SetupCard>
  )
}

function People() {
  const canEdit = useAccess().can('ATTENDANCE_SETUP', 'WRITE')
  const [search, setSearch] = useState('')
  const [companyId, setCompanyId] = useState('')
  const [departmentId, setDepartmentId] = useState('')
  const [siteId, setSiteId] = useState('')
  const [mode, setMode] = useState<Mode | ''>('')
  const [own, setOwn] = useState('')
  const [ticked, setTicked] = useState<Map<string, string>>(new Map())
  const [editing, setEditing] = useState<{ people: PickedEmployee[]; choice: Mode | 'LOCATION' | '' } | null>(null)
  const companies = useQuery(orpc.organization.companies.list.queryOptions())
  const departments = useQuery(orpc.organization.departments.list.queryOptions({ input: {} }))
  const sites = useQuery(orpc.attendance.geofencing.sites.queryOptions())
  const filters = {
    search: useDeferredValue(search).trim() || undefined,
    companyIds: companyId ? [Number(companyId)] : undefined,
    departmentIds: departmentId ? [Number(departmentId)] : undefined,
    workLocationIds: siteId ? [Number(siteId)] : undefined,
    mode: mode || undefined,
    own: own ? own === 'yes' : undefined,
  }
  // a changed filter starts at the first page again
  const key = JSON.stringify(filters)
  const [paging, setPaging] = useState({ key, page: 1 })
  const page = paging.key === key ? paging.page : 1
  const people = useQuery({ ...orpc.attendance.geofencing.people.queryOptions({ input: { ...filters, page, pageSize: PAGE_SIZE } }), placeholderData: keepPreviousData })
  const shown = people.data?.items ?? []
  const shownTicked = shown.filter((r) => ticked.has(r.employeeCode)).length
  const allShown = shown.length > 0 && shownTicked === shown.length
  const tick = (rows: { employeeCode: string; name: string }[], on: boolean) =>
    setTicked((current) => {
      const next = new Map(current)
      for (const r of rows) {
        if (on) next.set(r.employeeCode, r.name)
        else next.delete(r.employeeCode)
      }
      return next
    })
  return (
    <SetupCard
      icon={SETUP_ICONS.assign}
      title="Employees"
      count={people.data?.total}
      summary="Who follows their location, and who has a type of their own"
      hint="Everyone follows their work location unless given a type of their own here. Tick people, or paste their codes, to change many at once. It applies from their next punch; days already recorded do not change."
      action={
        canEdit && (
          <Button variant="gold" size="sm" onClick={() => setEditing({ people: [...ticked].map(([employeeCode, name]) => ({ employeeCode, name })), choice: '' })}>
            <Pencil /> {ticked.size ? `Set punch type for ${ticked.size}` : 'Set punch type'}
          </Button>
        )
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-56">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search employees" className={FILTER_SEARCH} placeholder="Name or code" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <NativeSelect aria-label="Company" className={FILTER_SELECT} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
          <NativeSelectOption value="">Every company</NativeSelectOption>
          {companies.data?.map((c) => (
            <NativeSelectOption key={c.id} value={String(c.id)}>
              {c.code}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Department" className={FILTER_SELECT} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
          <NativeSelectOption value="">Every department</NativeSelectOption>
          {departments.data?.map((d) => (
            <NativeSelectOption key={d.id} value={String(d.id)}>
              {d.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Work location" className={FILTER_SELECT} value={siteId} onChange={(e) => setSiteId(e.target.value)}>
          <NativeSelectOption value="">Every work location</NativeSelectOption>
          {sites.data?.map((s) => (
            <NativeSelectOption key={s.id} value={String(s.id)}>
              {s.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Punch type" className={FILTER_SELECT} value={mode} onChange={(e) => setMode(e.target.value as Mode | '')}>
          <NativeSelectOption value="">Every punch type</NativeSelectOption>
          {MODES.map((m) => (
            <NativeSelectOption key={m} value={m}>
              {MODE[m].label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Own type or their location's" className={FILTER_SELECT} value={own} onChange={(e) => setOwn(e.target.value)}>
          <NativeSelectOption value="">Own or location's</NativeSelectOption>
          <NativeSelectOption value="yes">Own type</NativeSelectOption>
          <NativeSelectOption value="no">Follows location</NativeSelectOption>
        </NativeSelect>
        {canEdit && ticked.size > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setTicked(new Map())}>
            Untick all {ticked.size}
          </Button>
        )}
      </div>
      <FormError error={people.error} />
      {people.data?.total === 0 ? (
        <EmptyState className="py-6" title="Nobody matches" hint="Change the search or the filters." />
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {canEdit && (
                  <TableHead className="w-10">
                    <Checkbox aria-label="Tick everyone on this page" checked={allShown} indeterminate={shownTicked > 0 && !allShown} disabled={!shown.length} onCheckedChange={(on) => tick(shown, on)} />
                  </TableHead>
                )}
                <TableHead>Employee</TableHead>
                <TableHead className="hidden sm:table-cell">Work location</TableHead>
                <TableHead>Punch type</TableHead>
                {canEdit && <TableHead className="w-12" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {people.isPending && <PunchPeopleRowsSkeleton change={canEdit} />}
              {shown.map((r) => (
                <TableRow key={r.employeeCode} data-state={ticked.has(r.employeeCode) ? 'selected' : undefined}>
                  {canEdit && (
                    <TableCell>
                      <Checkbox aria-label={`Tick ${r.name}`} checked={ticked.has(r.employeeCode)} onCheckedChange={(on) => tick([r], on)} />
                    </TableCell>
                  )}
                  <TableCell>
                    <span className="font-medium">{r.name}</span> <span className="text-xs text-muted-foreground">{r.employeeCode}</span>
                    <span className="block text-xs text-muted-foreground">{[r.company, r.department].filter(Boolean).join(' · ')}</span>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">{r.workLocation ?? '—'}</TableCell>
                  <TableCell>
                    <Pill tone={MODE[r.mode].tone}>{MODE[r.mode].label}</Pill>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{r.ownMode ? 'Own type' : 'Follows location'}</span>
                    {r.cannotPunch && <span className="block text-xs text-warning-ink">{CANNOT[r.cannotPunch]}</span>}
                  </TableCell>
                  {canEdit && (
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Change"
                        aria-label={`Change the punch type of ${r.name}`}
                        onClick={() => setEditing({ people: [r], choice: r.ownMode ?? 'LOCATION' })}
                      >
                        <Pencil />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <Pager page={page} pages={Math.ceil((people.data?.total ?? 0) / PAGE_SIZE)} onPage={(next) => setPaging({ key, page: next })} />
      {editing && <PunchTypeDrawer start={editing} onClose={() => setEditing(null)} onSaved={() => setTicked(new Map())} />}
    </SetupCard>
  )
}

const CHOICES: { value: Mode | 'LOCATION'; label: string; text: string }[] = [
  { value: 'LOCATION', label: 'Follow their work location', text: 'Whatever is set for the location above' },
  { value: 'GEOFENCED', label: MODE.GEOFENCED.label, text: 'From the phone, inside their work location' },
  { value: 'TRACKED', label: MODE.TRACKED.label, text: 'From the RashmiOne app, anywhere; their route is recorded from punch in to punch out' },
  { value: 'OFF', label: MODE.OFF.label, text: 'Biometric machines only' },
]

function PunchTypeDrawer({ start, onClose, onSaved }: { start: { people: PickedEmployee[]; choice: Mode | 'LOCATION' | '' }; onClose: () => void; onSaved: () => void }) {
  const changed = useChanged()
  const [people, setPeople] = useState(start.people)
  const [picker, setPicker] = useState(0)
  const [pasted, setPasted] = useState('')
  const [choice, setChoice] = useState(start.choice)
  const [showAll, setShowAll] = useState(false)
  const save = useMutation(
    orpc.attendance.geofencing.setPeople.mutationOptions({
      onSuccess: () => {
        changed()
        onSaved()
      },
    }),
  )
  const codes = [...new Set([...people.map((p) => p.employeeCode), ...pasted.split(/[\s,;]+/).map((c) => c.trim().toUpperCase()).filter(Boolean)])]
  const dirty = choice !== start.choice || pasted.trim() !== '' || people.map((p) => p.employeeCode).join() !== start.people.map((p) => p.employeeCode).join()
  const FOLD = 12
  return (
    <FormDrawer
      onClose={onClose}
      closed={save.isSuccess}
      dirty={dirty && !save.isSuccess}
      busy={save.isPending}
      width={520}
      title="Set punch type"
      description="Applies from their next punch"
      footer={
        <>
          <DrawerCancel disabled={save.isPending} />
          <Button variant="gold" disabled={!codes.length || !choice || save.isPending} onClick={() => choice && save.mutate({ employeeCodes: codes, mode: choice === 'LOCATION' ? null : choice })}>
            <SavingLabel busy={save.isPending}>{`Set for ${codes.length} employee${codes.length === 1 ? '' : 's'}`}</SavingLabel>
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <Label className="text-xs text-muted-foreground">Employees</Label>
          <EmployeePicker
            key={picker}
            value=""
            onChange={(p) => {
              if (p && !people.some((x) => x.employeeCode === p.employeeCode)) setPeople((list) => [...list, p])
              setPicker((n) => n + 1)
            }}
            placeholder="Add an employee…"
          />
          <textarea
            aria-label="Paste employee codes"
            className="min-h-16 w-full rounded-xl border border-input bg-transparent px-3 py-2 text-sm"
            placeholder="…or paste employee codes (one per line or comma-separated)"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
          />
          <div className="flex flex-wrap gap-1.5">
            {(showAll ? people : people.slice(0, FOLD)).map((p) => (
              <span key={p.employeeCode} className="inline-flex items-center gap-1 rounded-full bg-gold-soft py-0.5 pr-1 pl-2.5 text-xs">
                {p.name} ({p.employeeCode})
                <button type="button" aria-label={`Remove ${p.name}`} className="grid size-4 place-items-center rounded-full hover:bg-foreground/10" onClick={() => setPeople((l) => l.filter((x) => x.employeeCode !== p.employeeCode))}>
                  <X className="size-3" />
                </button>
              </span>
            ))}
            {people.length > FOLD && (
              <button type="button" className="text-xs font-medium underline-offset-4 hover:underline" onClick={() => setShowAll((v) => !v)}>
                {showAll ? 'Show fewer' : `+${people.length - FOLD} more`}
              </button>
            )}
          </div>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-xs font-medium text-muted-foreground">Punch type</legend>
          {CHOICES.map((c) => (
            <label key={c.value} className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border/60 px-3 py-2.5 has-checked:border-foreground has-checked:bg-surface-2/60">
              <input type="radio" name="punch-type" className="mt-1 accent-foreground" checked={choice === c.value} onChange={() => setChoice(c.value)} />
              <span className="text-sm">
                <span className="font-medium">{c.label}</span>
                <span className="block text-xs text-muted-foreground">{c.text}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <FormError error={save.error} />
      </div>
    </FormDrawer>
  )
}
