import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, FileSpreadsheet, Search, Users } from 'lucide-react'
import { useDeferredValue, useEffect, useState } from 'react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Pager } from '@/components/Pager'
import { Pill } from '@/components/Pill'
import { SegmentedControl } from '@/components/SegmentedControl'
import { BulkLoginCandidatesSkeleton, BulkLoginCheckSkeleton } from '@/components/skeletons/access/BulkLoginCandidatesSkeleton'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn, errorMessage, plantLabel } from '@/lib/utils'
import {
  BULK_LOGINS_NOTE,
  BULK_LOGINS_TITLE,
  type BulkLoginItem,
  CANDIDATE_HEADS,
  CANDIDATE_WIDTHS,
  NO_ADDRESS,
  NOT_CREATED,
  SEND_TO,
  SHEET_ITEM_HEADS,
  SHEET_ITEM_WIDTHS,
  SHEET_OUTCOME,
  SHEET_TILES,
  WITHOUT_LOGIN,
} from './labels'

type Mode = 'LIST' | 'SHEET'
// a run: the chosen people, sent to the server a group at a time
type Run = { total: number; done: number; items: BulkLoginItem[]; error: string | null; finished: boolean }
const PAGE_SIZE = 50
// as many as one call takes (the backend's MAX_PER_CALL) - a call hashes one password per person
const GROUP = 25
const NO_PLACE = { companyId: '', plantId: '', departmentId: '' }
// a table that scrolls inside the drawer: the shared Table's own scroller is left to this one, so the headings stay in view
const SCROLLER = 'max-h-[min(60vh,640px)] overflow-auto rounded-2xl border border-border/80 bg-card [&_[data-slot=table-container]]:overflow-visible'
const count = (n: number) => n.toLocaleString('en-IN')
const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`
const formatFileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.ceil(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

// Logins in bulk (A2, the user 2026-12-10): logins for many employees at once - ticked in the list of the people
// without a login, or read from an Excel list of employee codes. Each gets a temporary password by e-mail (the work
// e-mail, else the personal one); the passwords are never shown here and no role is given. Someone with no e-mail
// address cannot be chosen - HR gives that login one by one ("Give login"). The chosen people go to the server in
// groups of 25, one call after another, with the progress shown; a failed call stops the run and keeps what was done.
// Roles & access: Edit - the server checks each person again.
export function BulkLoginsDrawer({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient()
  const { covers } = useAccess()
  const [mode, setMode] = useState<Mode>('LIST')
  const [confirming, setConfirming] = useState(false)
  const [run, setRun] = useState<Run | null>(null)
  const running = !!run && !run.finished

  // --- from the list of the people without a login
  const [place, setPlace] = useState(NO_PLACE)
  const [search, setSearch] = useState('')
  const deferred = useDeferredValue(search.trim())
  const [page, setPage] = useState(1)
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set())
  // "all matching" was taken: how many, and how many more than one run takes
  const [allChosen, setAllChosen] = useState<{ count: number; leftOut: number } | null>(null)
  const companyId = Number(place.companyId) || 0
  const plantId = Number(place.plantId) || 0
  const filter = { companyId: companyId || undefined, plantId: plantId || undefined, departmentId: Number(place.departmentId) || undefined, search: deferred || undefined }
  const filtered = !!(companyId || deferred)
  const companies = useQuery(orpc.organization.companies.list.queryOptions())
  const plants = useQuery({ ...orpc.organization.plants.list.queryOptions({ input: { companyId } }), enabled: companyId > 0 })
  const departments = useQuery({ ...orpc.organization.departments.list.queryOptions({ input: { plantId } }), enabled: plantId > 0 })
  const candidates = useQuery({ ...orpc.accounts.bulkLogins.candidates.queryOptions({ input: { ...filter, page, pageSize: PAGE_SIZE } }), enabled: mode === 'LIST' && !run })
  // everyone matching who can be e-mailed (the same filters) becomes the selection
  const chooseAll = useMutation(
    orpc.accounts.bulkLogins.candidates.mutationOptions({
      onSuccess: (data) => {
        const codes = data.codes ?? []
        setPicked(new Set(codes))
        setAllChosen({ count: codes.length, leftOut: data.codesLeftOut ?? 0 })
      },
    }),
  )
  const unpick = () => {
    setPicked(new Set())
    setAllChosen(null)
    chooseAll.reset()
  }
  // another filter = another list: back to its first page, nobody ticked
  const refilter = (next: Partial<typeof NO_PLACE>) => {
    setPlace((old) => ({ ...old, ...next }))
    setPage(1)
    unpick()
  }
  const rows = candidates.data?.items ?? []
  const tickable = rows.filter((r) => r.sendTo !== null)
  const pageTicked = tickable.filter((r) => picked.has(r.employeeCode)).length
  const toggle = (codes: string[], on: boolean) => {
    setPicked((old) => {
      const next = new Set(old)
      for (const code of codes) {
        if (on) next.add(code)
        else next.delete(code)
      }
      return next
    })
    setAllChosen(null)
  }
  // the people matching who have an address
  const reachable = candidates.data ? candidates.data.total - candidates.data.withoutAddress : 0

  // --- from an Excel list of employee codes
  const [file, setFile] = useState<File | null>(null)
  // column indexes as the dropdowns hold them ('' = none; index 0 is a column)
  const [codeColumn, setCodeColumn] = useState('')
  const [nameColumn, setNameColumn] = useState('')
  const read = useMutation(
    orpc.accounts.bulkLogins.sheetRead.mutationOptions({
      // which columns are probably the code and the name, for HR to confirm or change
      onSuccess: (data) => {
        const suggested = (use: 'EMPLOYEE_CODE' | 'EMPLOYEE_NAME') => String(data.columns.find((c) => c.suggested === use && c.filled > 0)?.index ?? '')
        setCodeColumn(suggested('EMPLOYEE_CODE'))
        setNameColumn(suggested('EMPLOYEE_NAME'))
      },
    }),
  )
  const check = useMutation(orpc.accounts.bulkLogins.sheetCheck.mutationOptions())
  const sheetBusy = read.isPending || check.isPending
  const chooseFile = (chosen: File | null, sheetName?: string) => {
    setFile(chosen)
    setCodeColumn('')
    setNameColumn('')
    read.reset()
    check.reset()
    if (chosen) read.mutate({ file: chosen, ...(sheetName && { sheet: sheetName }) })
  }
  // the columns with values
  const columns = read.data?.columns.filter((c) => c.filled > 0) ?? []
  const checked = check.data
  const canCheck = !!file && !!read.data && codeColumn !== '' && codeColumn !== nameColumn && !sheetBusy

  // --- the people to give a login to: those of the way now open
  const chosen = mode === 'LIST' ? [...picked] : checked && checked.fileProblems.length === 0 ? checked.readyCodes : []
  const n = chosen.length

  // Group after group, one call at a time. A call that fails stops the run: what the earlier groups did stays.
  const start = async (codes: string[]) => {
    setConfirming(false)
    const items: BulkLoginItem[] = []
    let done = 0
    setRun({ total: codes.length, done, items: [], error: null, finished: false })
    let error: string | null = null
    try {
      for (let i = 0; i < codes.length; i += GROUP) {
        const group = codes.slice(i, i + GROUP)
        const result = await client.accounts.bulkLogins.create({ employeeCodes: group })
        items.push(...result.items)
        done += group.length
        setRun({ total: codes.length, done, items: [...items], error: null, finished: false })
      }
    } catch (failure) {
      error = errorMessage(failure)
    }
    setRun({ total: codes.length, done, items: [...items], error, finished: true })
    // the new logins show on the People tab, and are gone from the people without one
    void queryClient.invalidateQueries({ queryKey: orpc.accounts.key() })
  }
  // closing the tab would stop the run half way
  useEffect(() => {
    if (!running) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [running])

  const created = run ? run.items.filter((i) => i.outcome === 'CREATED') : []
  const notCreated = run ? run.items.filter((i) => i.outcome !== 'CREATED') : []
  const notDone = run ? run.total - run.done : 0

  return (
    <FormDrawer
      onClose={onClose}
      dirty={!run && (!!file || picked.size > 0)}
      busy={running}
      width={780}
      title={BULK_LOGINS_TITLE}
      description={BULK_LOGINS_NOTE}
      footer={
        run?.finished ? (
          <DrawerCancel>Done</DrawerCancel>
        ) : (
          <>
            <DrawerCancel disabled={running} />
            <Button variant="gold" disabled={n === 0 || !!run || chooseAll.isPending || sheetBusy} onClick={() => setConfirming(true)}>
              <Users /> {run ? `Creating… ${count(run.done)} of ${count(run.total)}` : `Create ${plural(n, 'login', 'logins')}`}
            </Button>
          </>
        )
      }
    >
      {run ? (
        run.finished ? (
          <section aria-label="Result" className="space-y-3">
            <dl className={cn('grid gap-2 border-y border-border/60 py-3', run.error ? 'grid-cols-3' : 'grid-cols-2')}>
              <div className="rounded-2xl bg-hero px-3 py-2 text-hero-foreground">
                <dt className="text-xs text-hero-foreground/75">Logins created</dt>
                <dd className="mt-0.5 text-2xl font-light tabular-nums">{count(created.length)}</dd>
              </div>
              <div className="rounded-2xl bg-surface-2/60 px-3 py-2">
                <dt className="text-xs text-muted-foreground">Left out</dt>
                <dd className="mt-0.5 text-2xl font-light tabular-nums">{count(notCreated.length)}</dd>
              </div>
              {run.error && (
                <div className="rounded-2xl bg-surface-2/60 px-3 py-2">
                  <dt className="text-xs text-muted-foreground">Not confirmed</dt>
                  <dd className="mt-0.5 text-2xl font-light text-negative-ink tabular-nums">{count(notDone)}</dd>
                </div>
              )}
            </dl>
            {run.error && (
              <div role="alert" className="space-y-1 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-negative-ink">
                <p className="flex items-center gap-2 font-medium"><CircleAlert className="size-4 shrink-0" aria-hidden />The run stopped - {run.error}</p>
                <p className="text-xs leading-relaxed">
                  {plural(notDone, 'person was', 'people were')} not confirmed. Some of the group in hand (up to {GROUP}) may already have a login - they show as “{NOT_CREATED.HAS_LOGIN}” when tried again. What was created before stays; open “{BULK_LOGINS_TITLE}” again for the rest.
                </p>
              </div>
            )}
            {created.length > 0 && (
              <p className="flex items-start gap-2.5 rounded-2xl bg-positive/10 px-4 py-3 text-xs leading-relaxed text-positive-ink sm:text-sm">
                <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>The e-mails are queued and go out about 50 a minute. Someone who does not get theirs: reset the password on this page.</span>
              </p>
            )}
            {notCreated.length > 0 && (
              <div className={SCROLLER}>
                <Table aria-label="People who did not get a login" className="min-w-[520px] table-fixed text-[13px]">
                  <TableHeader className="sticky top-0 z-10 bg-surface-2">
                    <TableRow>
                      <TableHead className="h-8 w-[22%] px-3 text-xs">Employee code</TableHead>
                      <TableHead className="h-8 w-[30%] px-3 text-xs">Name</TableHead>
                      <TableHead className="h-8 px-3 text-xs">Why no login</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {notCreated.map((item) => (
                      <TableRow key={item.employeeCode}>
                        <TableCell className="truncate px-3 py-1.5 tabular-nums">{item.employeeCode}</TableCell>
                        <TableCell className="truncate px-3 py-1.5" title={item.name ?? undefined}>{item.name ?? '—'}</TableCell>
                        <TableCell className="px-3 py-1.5 text-xs leading-relaxed whitespace-normal text-muted-foreground">{item.outcome === 'CREATED' ? null : NOT_CREATED[item.outcome]}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
        ) : (
          <section aria-label="Creating the logins" className="space-y-3 rounded-2xl bg-surface-2/40 p-4">
            <p role="status" className="text-sm font-medium tabular-nums">Creating logins… {count(run.done)} of {count(run.total)}</p>
            <div role="progressbar" aria-label="People done" aria-valuemin={0} aria-valuemax={run.total} aria-valuenow={run.done} className="h-2 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-gold transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${run.total ? (run.done / run.total) * 100 : 0}%` }} />
            </div>
            <p className="text-xs text-muted-foreground">Keep this page open until it is done - the people go in groups of {GROUP}, a few seconds a group.</p>
          </section>
        )
      ) : (
        <>
          <SegmentedControl
            label="How to choose the people"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'LIST', label: 'From the list' },
              { value: 'SHEET', label: 'From an Excel list' },
            ]}
          />

          {mode === 'LIST' ? (
            <section aria-label="People without a login" className="space-y-2">
              <fieldset disabled={chooseAll.isPending} className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4">
                <NativeSelect aria-label="Company" className="w-full [&_select]:h-9 [&_select]:truncate" value={place.companyId} onChange={(e) => refilter({ companyId: e.target.value, plantId: '', departmentId: '' })}>
                  <NativeSelectOption value="">{companies.isPending ? 'Loading…' : 'All companies'}</NativeSelectOption>
                  {(companies.data ?? []).filter((c) => covers('ACCESS', 'WRITE', { companyId: c.id })).map((c) => <NativeSelectOption key={c.id} value={c.id}>{c.code} · {c.name}</NativeSelectOption>)}
                </NativeSelect>
                <NativeSelect aria-label="Plant" className="w-full [&_select]:h-9 [&_select]:truncate" value={place.plantId} disabled={!companyId} onChange={(e) => refilter({ plantId: e.target.value, departmentId: '' })}>
                  <NativeSelectOption value="">{companyId && plants.isPending ? 'Loading…' : 'All plants'}</NativeSelectOption>
                  {(plants.data ?? []).filter((p) => covers('ACCESS', 'WRITE', { companyId, plantId: p.id })).map((p) => <NativeSelectOption key={p.id} value={p.id}>{plantLabel(p)}</NativeSelectOption>)}
                </NativeSelect>
                <NativeSelect aria-label="Department" className="w-full [&_select]:h-9 [&_select]:truncate" value={place.departmentId} disabled={!plantId} onChange={(e) => refilter({ departmentId: e.target.value })}>
                  <NativeSelectOption value="">{plantId && departments.isPending ? 'Loading…' : 'All departments'}</NativeSelectOption>
                  {(departments.data ?? []).filter((d) => covers('ACCESS', 'WRITE', { companyId, plantId, departmentId: d.id })).map((d) => <NativeSelectOption key={d.id} value={d.id}>{d.name}</NativeSelectOption>)}
                </NativeSelect>
                <div className="relative min-w-0">
                  <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input aria-label="Search by name or employee code" className="h-9 rounded-full pl-9" placeholder="Search name or code" maxLength={100} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); unpick() }} />
                </div>
              </fieldset>
              <FormError error={candidates.error ?? chooseAll.error} />
              {candidates.isPending ? (
                <BulkLoginCandidatesSkeleton label="Loading the people without a login" />
              ) : candidates.isError ? null : (
                <>
                  <div className="space-y-1 text-xs">
                    <p className="flex min-h-5 items-center text-muted-foreground tabular-nums"><span>
                      <span className="font-medium text-foreground">{count(candidates.data.total)}</span> {WITHOUT_LOGIN}
                      {candidates.data.withoutAddress > 0 && <span className="text-warning-ink"> · {plural(candidates.data.withoutAddress, 'has', 'have')} no e-mail address - give those a login one by one</span>}
                    </span></p>
                    <div className="flex min-h-9 flex-wrap items-center gap-1.5">
                      {allChosen ? (
                        <span role="status" className="font-medium tabular-nums">
                          All {count(allChosen.count)} matching chosen
                          {allChosen.leftOut > 0 && <span className="font-normal text-warning-ink"> · {count(allChosen.leftOut)} more not taken (one run takes {count(allChosen.count)})</span>}
                        </span>
                      ) : (
                        picked.size > 0 && <span role="status" className="font-medium tabular-nums">{count(picked.size)} chosen</span>
                      )}
                      {!allChosen && reachable > 0 && picked.size < reachable && (
                        <Button variant="secondary" size="sm" disabled={chooseAll.isPending} onClick={() => chooseAll.mutate({ ...filter, page: 1, pageSize: 1, withCodes: true })}>
                          {chooseAll.isPending ? 'Choosing…' : `Choose all ${count(reachable)} matching`}
                        </Button>
                      )}
                      {picked.size > 0 && <Button variant="ghost" size="sm" disabled={chooseAll.isPending} onClick={unpick}>Clear</Button>}
                    </div>
                  </div>
                  {rows.length === 0 ? (
                    <p className="rounded-2xl bg-surface-2/40 px-4 py-6 text-center text-sm text-muted-foreground">
                      {filtered ? 'Nobody without a login matches.' : 'Everyone you can give a login to already has one.'}
                    </p>
                  ) : (
                    <div className={SCROLLER}>
                      <Table aria-label="People without a login" className="table-fixed text-[13px] sm:min-w-[600px]">
                        <TableHeader className="sticky top-0 z-10 bg-surface-2">
                          <TableRow>
                            <TableHead className="h-9 w-11 px-1">
                              <label className="grid size-9 place-items-center">
                                <Checkbox
                                  aria-label="Tick everyone on this page"
                                  checked={tickable.length > 0 && pageTicked === tickable.length}
                                  indeterminate={pageTicked > 0 && pageTicked < tickable.length}
                                  disabled={tickable.length === 0 || chooseAll.isPending}
                                  onCheckedChange={(on) => toggle(tickable.map((r) => r.employeeCode), on === true)}
                                />
                              </label>
                            </TableHead>
                            {CANDIDATE_HEADS.map((h, i) => <TableHead key={h} className={cn('h-9 px-3 text-xs', CANDIDATE_WIDTHS[i])}>{h}</TableHead>)}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {rows.map((r) => {
                            const where = [r.company, r.plant, r.department].filter(Boolean).join(' · ')
                            return (
                              <TableRow key={r.employeeCode} className="h-12">
                                <TableCell className="px-1 py-1">
                                  <label className="grid size-9 place-items-center" title={r.sendTo === null ? NOT_CREATED.NO_ADDRESS : undefined}>
                                    <Checkbox aria-label={`Choose ${r.name}`} checked={picked.has(r.employeeCode)} disabled={r.sendTo === null || chooseAll.isPending} onCheckedChange={(on) => toggle([r.employeeCode], on === true)} />
                                  </label>
                                </TableCell>
                                <TableCell className="px-3 py-1.5">
                                  <p className="truncate leading-5 font-medium" title={r.name}>{r.name}</p>
                                  <p className="truncate text-xs leading-4 text-muted-foreground tabular-nums">{r.employeeCode}</p>
                                </TableCell>
                                <TableCell className="truncate px-3 py-1.5 text-muted-foreground max-sm:hidden" title={where}>{where}</TableCell>
                                <TableCell className="px-3 py-1.5">{r.sendTo ? SEND_TO[r.sendTo] : <Pill tone="warning" className="py-0.5">{NO_ADDRESS}</Pill>}</TableCell>
                              </TableRow>
                            )
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                  <Pager page={page} pages={Math.ceil(candidates.data.total / PAGE_SIZE)} onPage={setPage} />
                </>
              )}
            </section>
          ) : (
            <section aria-label="An Excel list of employee codes" className="space-y-3">
              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-3.5 py-2.5 text-sm transition-colors hover:border-foreground/40">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted-foreground"><FileSpreadsheet className="size-4" aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">{file ? file.name : 'Choose an .xlsx workbook'}</span>
                  <span className="block text-xs text-muted-foreground">{file ? `${formatFileSize(file.size)} · Click to replace` : 'One row per employee with the employee code · nobody gets a login until you say so'}</span>
                </span>
                <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" disabled={sheetBusy} onChange={(e) => { chooseFile(e.target.files?.[0] ?? null); e.target.value = '' }} />
              </label>
              {file && !read.isError && (
                <>
                  <div className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    {read.data && read.data.sheets.length > 1 && (
                      <div className="space-y-1.5 sm:col-span-3">
                        <Label htmlFor="bl-sheet">Sheet of the workbook</Label>
                        <NativeSelect id="bl-sheet" className="w-full sm:w-1/2 [&_select]:h-9 [&_select]:truncate" value={read.data.sheet} disabled={sheetBusy} onChange={(e) => chooseFile(file, e.target.value)}>
                          {read.data.sheets.map((s) => <NativeSelectOption key={s} value={s}>{s}</NativeSelectOption>)}
                        </NativeSelect>
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <Label htmlFor="bl-code">Employee code column</Label>
                      <NativeSelect id="bl-code" className={cn('w-full [&_select]:h-9 [&_select]:truncate', read.data && codeColumn === '' && '[&_select]:border-warning/60')} value={codeColumn} disabled={!read.data || sheetBusy} onChange={(e) => { setCodeColumn(e.target.value); check.reset() }}>
                        <NativeSelectOption value="">{read.isPending ? 'Reading the sheet…' : 'Choose…'}</NativeSelectOption>
                        {columns.map((c) => <NativeSelectOption key={c.index} value={c.index}>{c.heading} ({count(c.filled)})</NativeSelectOption>)}
                      </NativeSelect>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="bl-name">Employee name column (optional)</Label>
                      <NativeSelect id="bl-name" className="w-full [&_select]:h-9 [&_select]:truncate" value={nameColumn} disabled={!read.data || sheetBusy} onChange={(e) => { setNameColumn(e.target.value); check.reset() }}>
                        <NativeSelectOption value="">{read.isPending ? 'Reading the sheet…' : '—'}</NativeSelectOption>
                        {columns.map((c) => <NativeSelectOption key={c.index} value={c.index}>{c.heading} ({count(c.filled)})</NativeSelectOption>)}
                      </NativeSelect>
                    </div>
                    <Button className="h-9" disabled={!canCheck} onClick={() => check.mutate({ file, sheet: read.data!.sheet, codeColumn: Number(codeColumn), ...(nameColumn !== '' && { nameColumn: Number(nameColumn) }) })}>
                      {check.isPending ? 'Checking…' : 'Check'}
                    </Button>
                  </div>
                  {read.data && (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Sheet “{read.data.sheet}” · headings in row {read.data.headingRow} · {plural(read.data.rows, 'row', 'rows')} (at most {count(read.data.maxRows)}).
                      {codeColumn !== '' && codeColumn === nameColumn ? <span className="text-warning-ink"> The name and the employee code are two columns.</span> : ' The name confirms a number the sheet writes without its leading zeros.'}
                    </p>
                  )}
                </>
              )}
              <FormError error={read.error ?? check.error} />
              {check.isPending && <BulkLoginCheckSkeleton label="Checking the rows" />}
              {checked && !check.isPending && (
                checked.fileProblems.length > 0 ? (
                  <div role="alert" className="space-y-1.5 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-negative-ink">
                    <p className="flex items-center gap-2 font-medium"><CircleAlert className="size-4 shrink-0" aria-hidden />The sheet could not be checked - no row was looked up</p>
                    <ul className="list-disc space-y-0.5 pl-6 text-xs leading-relaxed">{checked.fileProblems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <dl className="grid grid-cols-3 gap-2 border-y border-border/60 py-3">
                      {SHEET_TILES.map((tile, i) => {
                        const value = [checked.counts.ready, checked.counts.skipped, checked.counts.problems][i]!
                        const main = i === 0 && value > 0
                        return (
                          <div key={tile} className={cn('rounded-2xl px-3 py-2', main ? 'bg-hero text-hero-foreground' : 'bg-surface-2/60')}>
                            <dt className={cn('text-xs', main ? 'text-hero-foreground/75' : 'text-muted-foreground')}>{tile}</dt>
                            <dd className={cn('mt-0.5 text-2xl font-light tabular-nums', i === 2 && value > 0 && 'text-negative-ink')}>{count(value)}</dd>
                          </div>
                        )
                      })}
                    </dl>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {plural(checked.rows, 'row', 'rows')} checked - nobody has a login yet. A row to correct does not hold the others back.
                      {checked.matchedByNumber > 0 && ` ${plural(checked.matchedByNumber, 'employee number was', 'employee numbers were')} found with the leading zeros apart.`}
                    </p>
                    {checked.items.length > 0 && (
                      <>
                        <div className={SCROLLER}>
                          <Table aria-label="Rows that will not get a login" className="min-w-[600px] table-fixed text-[13px]">
                            <TableHeader className="sticky top-0 z-10 bg-surface-2">
                              <TableRow>{SHEET_ITEM_HEADS.map((h, i) => <TableHead key={h} style={{ width: SHEET_ITEM_WIDTHS[i] }} className="h-8 px-3 text-xs">{h}</TableHead>)}</TableRow>
                            </TableHeader>
                            <TableBody>
                              {checked.items.map((item) => (
                                <TableRow key={item.rowNumber} className="align-top">
                                  <TableCell className="px-3 py-1.5 text-muted-foreground tabular-nums">{item.rowNumber}</TableCell>
                                  <TableCell className="px-3 py-1.5">
                                    <p className="truncate font-medium">{item.employee?.name ?? (item.typed || '—')}</p>
                                    <p className="truncate text-xs text-muted-foreground tabular-nums">{item.employee ? `${item.employee.employeeCode}${item.employee.employeeCode !== item.typed.toUpperCase() ? ` · written ${item.typed}` : ''}` : item.typed ? 'as written in the sheet' : 'no code'}</p>
                                  </TableCell>
                                  <TableCell className="px-3 py-1.5"><Pill tone={SHEET_OUTCOME[item.outcome][1]} className="py-0.5">{SHEET_OUTCOME[item.outcome][0]}</Pill></TableCell>
                                  <TableCell className="px-3 py-1.5 text-xs leading-relaxed break-words whitespace-normal text-muted-foreground">{item.note}</TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                        {checked.itemsLeftOut > 0 && <p className="text-xs text-muted-foreground tabular-nums">{count(checked.itemsLeftOut)} more not shown</p>}
                      </>
                    )}
                  </div>
                )
              )}
            </section>
          )}
        </>
      )}

      {confirming && (
        <FormDialog onOpenChange={(open) => !open && setConfirming(false)} className="rounded-3xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create {plural(n, 'login', 'logins')}?</DialogTitle>
            <DialogDescription>Each person is e-mailed a temporary password. This cannot be undone here (a login can be turned off afterwards).</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogCancel />
            <Button variant="gold" disabled={n === 0} onClick={() => void start(chosen)}>
              Create {plural(n, 'login', 'logins')}
            </Button>
          </DialogFooter>
        </FormDialog>
      )}
    </FormDrawer>
  )
}
