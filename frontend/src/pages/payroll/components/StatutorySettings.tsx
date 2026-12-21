import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Ban, Ellipsis, Pencil, Plus, Trash2, X } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { StatutoryCardsSkeleton } from '@/components/skeletons/payroll/StatutoryCardsSkeleton'
import { StatutoryGroupsSkeleton } from '@/components/skeletons/payroll/StatutoryGroupsSkeleton'
import { StatutoryTableSkeleton } from '@/components/skeletons/payroll/StatutoryTableSkeleton'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { client, orpc } from '@/lib/orpc'
import { cn, formatDate, fromDateInput, toDateInput, todayDay } from '@/lib/utils'
import { SCHEME, SCHEMES, type Scheme } from './deposits-labels'
import { Below, GroupColumns, GroupPanel, HistoryList, HistoryRow, ItemCard, NilPanel, OldValuesToggle, StateName, StatutoryCard, StatutorySection, ValueRow } from './StatutoryCard'
import {
  GENDER, MONTHS, PARAMETERS, REGIME, amountText, taxYearLabel, type Parameter,
  DUE_NOTE, SETTING_LABELS, ordinalDay,
  CLAIM_COLUMNS, CLAIM_KIND, CLAIM_NOTE, CLAIM_ROLE, CLAIM_WIDTHS, type ClaimRole,
  CELL_CLASS, COL_WIDTH_CLASS, HEAD_CLASS, ROW_CLASS, TABLE_CLASS, periodText, standingsOf,
  CLAIM_TITLE, CLAIM_WIDE, DUE_GROUP, DUE_GROUP_ICONS, DUE_TITLE, LWF_FIGURES, LWF_HINT, LWF_TITLE, PT_HINT, PT_SLAB_HEADS, PT_TITLE, RATE_GROUPS, RATE_GROUP_ICONS, RATES_HINT, RATES_TITLE,
  ITEM_GRID, LWF_NIL_TITLE, MONTH_OFF, MONTH_ON, NIL_ROW, PT_NIL_TITLE, SETTINGS_HINT, SETTINGS_TITLE, TAX_GRID, TAX_HINT, TAX_SLAB_HEADS, TAX_TITLE, dueGroupRows, groupWeight, rateGroupRows,
} from './statutory-labels'

// The statutory settings (payroll stage 4): dated rates, professional-tax slabs per State, the labour welfare fund per
// State and the income-tax slabs per regime and tax year - one list for the group, read with Payroll View and changed
// only with Payroll Edit for every company (checked on the server too). Every figure carries its notification.
// Redesigned 2026-12-19 (the user: the wide tables were "boring, not modern, not aligned"): each tab's heading sits on
// the canvas (StatutorySection); Rates and Due dates are one card per group, each figure a row with its value on the
// right; professional tax, the labour welfare fund and income tax a grid of cards, one a State or regime. A figure's
// old values fold under it (useHistory) with the days each applied. Tax claims stay one table (StatutoryCard), which
// folds the columns marked `*_WIDE` under the first cell below md.

export type Settings = Awaited<ReturnType<typeof client.payroll.statutory.list>>
type Rate = Settings['rates'][number]
type PtSet = Settings['ptSets'][number]
type Lwf = Settings['lwf'][number]
type TaxSet = Settings['taxSets'][number]
type ClaimHead = Settings['claimHeads'][number]
type DueDate = Settings['dueDates'][number]
type RunSettings = Settings['settings']

const wideOnly = (wide: number[], i: number) => (wide.includes(i) ? 'hidden md:table-cell' : '')
const useReload = () => {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: orpc.payroll.statutory.key() })
}
// Old values (rows a later figure replaced) fold under the figure in force of the same key - each figure has its own
// dropdown, a history of which value applied from which day to which (the user, 2026-12-19). `entries`: the figures
// to draw (in force or upcoming), in the rows' order, each with its old values (on the last one of its key);
// `period(row)`: the days it applies; `toggle` / `oldShown`: its dropdown and the old values while it is open.
type Entry<T> = { row: T; old: T[] }
function useHistory<T>(rows: readonly T[], key: (row: T) => string, from: (row: T) => Date) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const standing = standingsOf(rows, key, from)
  const groups = new Map<string, T[]>()
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row])
  const entries: Entry<T>[] = []
  const untils = new Map<T, Date>()
  const newest = (a: T, b: T) => from(b).getTime() - from(a).getTime()
  for (const group of groups.values()) {
    const byDate = [...group].sort(newest)
    // a value applies until the day before the next one starts
    byDate.forEach((r, i) => { if (i > 0) untils.set(r, new Date(from(byDate[i - 1]!).getTime() - 86_400_000)) })
    const live = byDate.filter((r) => standing.get(r) !== 'replaced')
    const old = byDate.filter((r) => standing.get(r) === 'replaced')
    live.forEach((row, i) => entries.push({ row, old: i === live.length - 1 ? old : [] }))
  }
  const isOpen = (row: T) => open.has(key(row))
  const flip = (row: T) => setOpen((prev) => { const next = new Set(prev); if (!next.delete(key(row))) next.add(key(row)); return next })
  return {
    standing,
    entries,
    period: (row: T) => periodText(from(row), untils.get(row)),
    toggle: (e: Entry<T>) => (e.old.length ? <OldValuesToggle count={e.old.length} open={isOpen(e.row)} onToggle={() => flip(e.row)} /> : null),
    oldShown: (e: Entry<T>) => (e.old.length && isOpen(e.row) ? e.old : []),
  }
}
// The tab's empty state, on a card like its figures
function EmptyCard({ title, hint }: { title: string; hint: string }) {
  return <div className="surface-card p-4 sm:p-5"><EmptyState className="py-6" title={title} hint={hint} /></div>
}
const wholeOrEmpty = (text: string) => /^\d+$/.test(text.trim())
const decimal = (text: string, places: number) => new RegExp(`^\\d+(\\.\\d{1,${places}})?$`).test(text.trim())

function Actions({ canChange, edit, remove, what }: { canChange: boolean; edit: () => void; remove: () => void; what: string }) {
  if (!canChange) return null
  return (
    <div className="-my-1 flex justify-end gap-0.5 whitespace-nowrap">
      <Button size="icon-sm" variant="ghost" className="size-9 rounded-full text-muted-foreground hover:text-foreground" aria-label={`Change ${what}`} onClick={edit}><Pencil aria-hidden /></Button>
      <Button size="icon-sm" variant="ghost" className="size-9 rounded-full text-muted-foreground hover:text-destructive" aria-label={`Remove ${what}`} onClick={remove}><Trash2 aria-hidden /></Button>
    </div>
  )
}

// A figure's change / remove in a list of figures: one "…" menu a row, so the rows are not two columns of icons (a
// State's card keeps the two buttons in its header - `Actions`)
function RowMenu({ canChange, edit, remove, what }: { canChange: boolean; edit: () => void; remove: () => void; what: string }) {
  if (!canChange) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={`Change or remove ${what}`} className="-my-1 grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><Ellipsis aria-hidden className="size-4" /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44 rounded-2xl p-1.5 shadow-float motion-reduce:animate-none">
        <DropdownMenuItem onClick={edit}><Pencil />Change</DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onClick={remove}><Trash2 />Remove</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// The tab's main action - the screen's one gold button
function AddButton({ pending, onClick, children }: { pending: boolean; onClick: () => void; children: React.ReactNode }) {
  return <Button variant="gold" className="h-10 rounded-full px-4" disabled={pending} onClick={onClick}><Plus aria-hidden />{children}</Button>
}

// A table's headings, the same on every tab and in its skeleton (statutory-labels' classes)
function Head({ columns, widths, wide = [], right = [], spaced = [] }: { columns: readonly string[]; widths: readonly string[]; wide?: number[]; right?: number[]; spaced?: number[] }) {
  return (
    <thead>
      <tr>
        {columns.map((h, i) => (
          <th key={`${h}-${i}`} scope="col" style={{ '--col-w': widths[i] } as React.CSSProperties} className={cn(HEAD_CLASS, COL_WIDTH_CLASS, wideOnly(wide, i), right.includes(i) && 'text-right', spaced.includes(i) && 'pl-6')}>
            {h || <span className="sr-only">Change or remove</span>}
          </th>
        ))}
      </tr>
    </thead>
  )
}


// The rates as the picker's value shows them ("PF · Employee's PF")
const RATE_ITEMS = (Object.keys(PARAMETERS) as Parameter[]).map((p) => ({ value: p, label: `${PARAMETERS[p].group} · ${PARAMETERS[p].label}` }))

// The figure of a rate with its unit: ₹25,000 a month, 12%, 58 years
const valueParts = (value: number, unit: string) => {
  const n = amountText(value)
  if (unit.startsWith('₹')) return { main: `₹${n}`, rest: unit.slice(1).trim() }
  if (unit.startsWith('%')) return { main: `${n}%`, rest: unit.slice(1).trim() }
  return { main: `${n} ${unit}`, rest: '' }
}

// A slab's range of income or gross: "15,001 – 20,000", "20,001 and above"
const rangeText = (from: number, to: number | null) => (to === null ? `${amountText(from)} and above` : `${amountText(from)} – ${amountText(to)}`)

function Field({ id, label, children, hint }: { id: string; label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

// --- Rates ---

export function RatesTab({ data, pending, canChange }: { data: Settings | undefined; pending: boolean; canChange: boolean }) {
  const [editing, setEditing] = useState<Rate | 'new' | null>(null)
  const [removing, setRemoving] = useState<Rate | null>(null)
  const reload = useReload()
  const remove = useMutation({ ...orpc.payroll.statutory.deleteRate.mutationOptions(), onSuccess: () => { setRemoving(null); reload() } })
  const order = Object.keys(PARAMETERS) as Parameter[]
  const rows = [...(data?.rates ?? [])].sort((a, b) => order.indexOf(a.parameter) - order.indexOf(b.parameter))
  const history = useHistory(rows, (r) => r.parameter, (r) => r.effectiveFrom)
  const groups = RATE_GROUPS.map((group) => ({ group, entries: history.entries.filter((e) => PARAMETERS[e.row.parameter].group === group) })).filter((g) => g.entries.length)
  const actions = (r: Rate) => <RowMenu canChange={canChange} what={PARAMETERS[r.parameter].label} edit={() => setEditing(r)} remove={() => setRemoving(r)} />
  return (
    <StatutorySection id="st-rates" title={RATES_TITLE} count={pending ? null : history.entries.length} hint={RATES_HINT} actions={canChange && <AddButton pending={pending} onClick={() => setEditing('new')}>Add a rate</AddButton>}>
      <FormError error={remove.error} />
      {pending ? (
        <StatutoryGroupsSkeleton groups={rateGroupRows()} actions={canChange} label="Loading rates" />
      ) : !rows.length ? (
        <EmptyCard title="No rates yet" hint="Add each PF, ESIC and income-tax figure from its notification." />
      ) : (
        <GroupColumns
          groups={groups}
          weight={(g) => groupWeight(g.entries.length)}
          render={({ group, entries }) => (
            <GroupPanel key={group} title={group} icon={RATE_GROUP_ICONS[group]} count={entries.length}>
              <ul className="mt-1 divide-y divide-border/60">
                {entries.map((e) => {
                  const p = PARAMETERS[e.row.parameter]
                  const value = valueParts(e.row.value, p.unit)
                  const old = history.oldShown(e)
                  return (
                    <ValueRow
                      key={e.row.id}
                      title={p.label}
                      standing={history.standing.get(e.row)}
                      period={history.period(e.row)}
                      note={e.row.reference}
                      value={value.main}
                      unit={value.rest}
                      actions={actions(e.row)}
                      toggle={history.toggle(e)}
                      history={old.length > 0 && (
                        <HistoryList>
                          {old.map((o) => {
                            const was = valueParts(o.value, p.unit)
                            return <HistoryRow key={o.id} period={history.period(o)} note={o.reference} value={was.main} unit={was.rest} actions={actions(o)} />
                          })}
                        </HistoryList>
                      )}
                    />
                  )
                })}
              </ul>
            </GroupPanel>
          )}
        />
      )}
      {editing && <RateDrawer existing={editing === 'new' ? undefined : editing} close={() => setEditing(null)} />}
      {removing && (
        <ConfirmDialog
          title="Remove this rate?"
          description={`${PARAMETERS[removing.parameter].label} from ${formatDate(removing.effectiveFrom)}. Draft runs use the figure in force when their pay is worked out next.`}
          confirm={remove.isPending ? 'Removing…' : 'Remove'}
          pending={remove.isPending}
          onConfirm={() => remove.mutate({ id: removing.id })}
          onClose={() => { if (!remove.isPending) setRemoving(null) }}
        />
      )}
    </StatutorySection>
  )
}

function RateDrawer({ existing, close }: { existing?: Rate; close: () => void }) {
  const [parameter, setParameter] = useState<Parameter | ''>(existing?.parameter ?? '')
  const [from, setFrom] = useState(toDateInput(existing?.effectiveFrom))
  const [value, setValue] = useState(existing ? String(existing.value) : '')
  const [reference, setReference] = useState(existing?.reference ?? '')
  const reload = useReload()
  const save = useMutation({ ...orpc.payroll.statutory.saveRate.mutationOptions(), onSuccess: reload })
  const tax = parameter.startsWith('TAX_')
  const valid = !!parameter && !!fromDateInput(from) && decimal(value, 4) && reference.trim().length >= 3
  const dirty = existing ? parameter !== existing.parameter || from !== toDateInput(existing.effectiveFrom) || value !== String(existing.value) || reference !== existing.reference : !!(parameter || from || value || reference)
  const submit = () => {
    if (!valid || save.isPending) return
    save.mutate({ ...(existing && { id: existing.id }), parameter: parameter as Parameter, effectiveFrom: fromDateInput(from)!, value: Number(value), reference: reference.trim() })
  }
  return (
    <FormDrawer
      onClose={close}
      closed={save.isSuccess}
      dirty={dirty && !save.isSuccess}
      title={existing ? 'Change rate' : 'Add a rate'}
      description="One figure from a date. A change inside a pay period is split by days; income-tax figures go by tax year (from 1 April)."
      footer={<><DrawerCancel /><Button disabled={!valid || save.isPending} onClick={submit}>{save.isPending ? 'Saving…' : 'Save'}</Button></>}
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={save.isPending} className="space-y-4">
          <Field id="sr-parameter" label="Rate">
            {/* a styled list, by group, each rate with what it is of (the user, 2026-12-21 - the browser's list was one long run) */}
            <Select items={RATE_ITEMS} value={parameter || null} onValueChange={(v) => setParameter((v ?? '') as Parameter)}>
              <SelectTrigger
                id="sr-parameter"
                className="w-full rounded-xl bg-card px-3 text-sm hover:border-foreground/25 data-popup-open:border-gold data-popup-open:ring-3 data-popup-open:ring-gold/25 data-[size=default]:h-9"
              >
                <SelectValue placeholder="Choose a rate" />
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false} sideOffset={6} className="max-h-[min(24rem,var(--available-height))] min-w-(--anchor-width) rounded-2xl p-1.5 shadow-float ring-border">
                {RATE_GROUPS.map((group) => (
                  <SelectGroup key={group}>
                    <SelectLabel className="px-3 pt-2 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{group}</SelectLabel>
                    {(Object.keys(PARAMETERS) as Parameter[])
                      .filter((p) => PARAMETERS[p].group === group)
                      .map((p) => (
                        <SelectItem key={p} value={p} className="rounded-xl py-1.5 pl-3 whitespace-normal data-selected:font-medium">
                          <span className="flex min-w-0 flex-col">
                            <span>{PARAMETERS[p].label}</span>
                            <span className="text-xs font-normal text-muted-foreground">{PARAMETERS[p].unit}</span>
                          </span>
                        </SelectItem>
                      ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field id="sr-from" label="From" hint={tax ? 'Income-tax figures start on 1 April.' : undefined}>
            <Input id="sr-from" type="date" className="h-9" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field id="sr-value" label={`Value${parameter ? ` (${PARAMETERS[parameter].unit})` : ''}`}>
            <Input id="sr-value" className="h-9 tabular-nums" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
          <Field id="sr-reference" label="Notification" hint="e.g. the S.O. number and date, or the section of the Act">
            <Input id="sr-reference" className="h-9" value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
        </fieldset>
        <FormError error={save.error} />
      </form>
    </FormDrawer>
  )
}

// --- Professional tax ---

// A State's slabs: the month's gross on the left, the tax on the right (and a month with its own tax - February's in
// Maharashtra - in a column of its own); women's slabs as their own list. A State without the tax (one slab: 0 and
// above, nothing due) reads "No professional tax". `compact`: an old value's slabs, in the history list.
const ptNil = (set: PtSet) => {
  const only = set.slabs.length === 1 ? set.slabs[0]! : null
  return !!only && only.wagesFrom === 0 && only.wagesTo === null && only.amount === 0 && !only.specialMonth && !only.gender
}
function PtSlabs({ set, compact = false }: { set: PtSet; compact?: boolean }) {
  if (ptNil(set)) return compact ? <p className="mt-0.5">No professional tax</p> : <p className="rounded-xl bg-surface-2/60 px-3 py-3 text-sm text-muted-foreground">No professional tax in this State</p>
  const lists = new Map<string, PtSet['slabs']>()
  for (const s of set.slabs) lists.set(s.gender ?? '', [...(lists.get(s.gender ?? '') ?? []), s])
  const specialMonth = set.slabs.find((s) => s.specialMonth)?.specialMonth
  return (
    <div className={cn(compact ? 'mt-1 space-y-1.5' : 'space-y-3')}>
      {[...lists].map(([gender, slabs]) => (
        <div key={gender}>
          {lists.size > 1 && <p className="mb-0.5 text-xs font-medium text-muted-foreground">{gender ? GENDER[gender as keyof typeof GENDER] : 'Everyone else'}</p>}
          <table className={cn('w-full tabular-nums', compact ? 'text-xs' : 'text-sm')}>
            <thead className={cn(compact && 'sr-only')}>
              <tr className="text-xs text-muted-foreground">
                <th className="pb-1 text-left font-normal">{PT_SLAB_HEADS[0]}</th>
                <th className="pb-1 text-right font-normal">{PT_SLAB_HEADS[1]}</th>
                {specialMonth && <th className="w-16 pb-1 text-right font-normal">{MONTHS[specialMonth - 1]} (₹)</th>}
              </tr>
            </thead>
            <tbody className={cn(!compact && 'divide-y divide-border/50')}>
              {slabs.map((s) => (
                <tr key={s.wagesFrom}>
                  <td className={cn('pr-3 text-muted-foreground', !compact && 'py-1.5')}>{rangeText(s.wagesFrom, s.wagesTo)}</td>
                  <td className="text-right font-medium">{amountText(s.amount)}</td>
                  {specialMonth && <td className="text-right text-muted-foreground">{s.specialMonth ? amountText(s.specialAmount ?? 0) : ''}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}

export function PtTab({ data, pending, canChange }: { data: Settings | undefined; pending: boolean; canChange: boolean }) {
  const [editing, setEditing] = useState<PtSet | 'new' | null>(null)
  const [removing, setRemoving] = useState<PtSet | null>(null)
  const reload = useReload()
  const remove = useMutation({ ...orpc.payroll.statutory.deletePtSlabs.mutationOptions(), onSuccess: () => { setRemoving(null); reload() } })
  const rows = data?.ptSets ?? []
  const history = useHistory(rows, (s) => s.stateCode, (s) => s.effectiveFrom)
  const actions = (set: PtSet) => <Actions canChange={canChange} what={`${set.stateCode} slabs`} edit={() => setEditing(set)} remove={() => setRemoving(set)} />
  const menu = (set: PtSet) => <RowMenu canChange={canChange} what={`${set.stateCode} slabs from ${formatDate(set.effectiveFrom)}`} edit={() => setEditing(set)} remove={() => setRemoving(set)} />
  const keyOf = (set: PtSet) => `${set.stateCode}-${set.effectiveFrom.getTime()}`
  // the States without the tax share one card under the others
  const cards = history.entries.filter((e) => !ptNil(e.row))
  const nils = history.entries.filter((e) => ptNil(e.row))
  const oldValues = (e: (typeof history.entries)[number]) => {
    const old = history.oldShown(e)
    return old.length > 0 && <HistoryList>{old.map((o) => <HistoryRow key={keyOf(o)} period={history.period(o)} note={o.reference} actions={menu(o)}><PtSlabs set={o} compact /></HistoryRow>)}</HistoryList>
  }
  return (
    <StatutorySection id="st-pt" title={PT_TITLE} count={pending ? null : new Set(rows.map((s) => s.stateCode)).size} hint={PT_HINT} actions={canChange && <AddButton pending={pending} onClick={() => setEditing('new')}>Add slabs</AddButton>}>
      <FormError error={remove.error} />
      {pending ? <StatutoryCardsSkeleton kind="pt" actions={canChange} label="Loading professional-tax slabs" /> : !rows.length ? (
        <EmptyCard title="No professional-tax slabs yet" hint="One set per State from a date. A State without professional tax gets a nil slab (0, no upper limit, 0)." />
      ) : (
        <div className="space-y-4">
          {cards.length > 0 && (
            <ul aria-label="Professional-tax slabs by State" className={ITEM_GRID}>
              {cards.map((e) => (
                <ItemCard key={keyOf(e.row)} title={<StateName code={e.row.stateCode} />} standing={history.standing.get(e.row)} period={history.period(e.row)} actions={actions(e.row)} note={e.row.reference} toggle={history.toggle(e)} history={oldValues(e)}>
                  <PtSlabs set={e.row} />
                </ItemCard>
              ))}
            </ul>
          )}
          {nils.length > 0 && (
            <NilPanel title={PT_NIL_TITLE} icon={Ban} count={nils.length}>
              {nils.map((e) => <ValueRow key={keyOf(e.row)} className={NIL_ROW} title={<StateName code={e.row.stateCode} />} standing={history.standing.get(e.row)} period={history.period(e.row)} note={e.row.reference} actions={menu(e.row)} toggle={history.toggle(e)} history={oldValues(e)} />)}
            </NilPanel>
          )}
        </div>
      )}
      {editing && <PtDrawer existing={editing === 'new' ? undefined : editing} close={() => setEditing(null)} />}
      {removing && (
        <ConfirmDialog
          title={`Remove the slabs of ${removing.stateCode}?`}
          description={`From ${formatDate(removing.effectiveFrom)}. People placed in ${removing.stateCode} are held until slabs are in force again.`}
          confirm={remove.isPending ? 'Removing…' : 'Remove'}
          pending={remove.isPending}
          onConfirm={() => remove.mutate({ stateCode: removing.stateCode, effectiveFrom: removing.effectiveFrom })}
          onClose={() => { if (!remove.isPending) setRemoving(null) }}
        />
      )}
    </StatutorySection>
  )
}

type PtRow = { gender: '' | keyof typeof GENDER; from: string; to: string; amount: string; month: string; special: string }
const ptRowOf = (s: PtSet['slabs'][number]): PtRow => ({ gender: s.gender ?? '', from: String(s.wagesFrom), to: s.wagesTo === null ? '' : String(s.wagesTo), amount: String(s.amount), month: s.specialMonth ? String(s.specialMonth) : '', special: s.specialAmount === null ? '' : String(s.specialAmount) })
const EMPTY_PT: PtRow = { gender: '', from: '', to: '', amount: '', month: '', special: '' }

function PtDrawer({ existing, close }: { existing?: PtSet; close: () => void }) {
  const [state, setState] = useState(existing?.stateCode ?? '')
  const [from, setFrom] = useState(toDateInput(existing?.effectiveFrom))
  const [reference, setReference] = useState(existing?.reference ?? '')
  const [rows, setRows] = useState<PtRow[]>(existing ? existing.slabs.map(ptRowOf) : [{ ...EMPTY_PT, from: '0' }])
  const [initial] = useState(() => JSON.stringify({ state, from, reference, rows }))
  const reload = useReload()
  const save = useMutation({ ...orpc.payroll.statutory.savePtSlabs.mutationOptions(), onSuccess: reload })
  const set = (i: number, patch: Partial<PtRow>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)))
  const rowValid = (r: PtRow) => wholeOrEmpty(r.from) && (r.to === '' || wholeOrEmpty(r.to)) && wholeOrEmpty(r.amount) && (r.month === '') === (r.special === '') && (r.special === '' || wholeOrEmpty(r.special))
  const valid = /^[A-Za-z]{2}$/.test(state.trim()) && !!fromDateInput(from) && reference.trim().length >= 3 && rows.length > 0 && rows.every(rowValid)
  const dirty = JSON.stringify({ state, from, reference, rows }) !== initial
  const submit = () => {
    if (!valid || save.isPending) return
    save.mutate({
      stateCode: state.trim().toUpperCase(),
      effectiveFrom: fromDateInput(from)!,
      reference: reference.trim(),
      slabs: rows.map((r) => ({ gender: r.gender || null, wagesFrom: Number(r.from), wagesTo: r.to === '' ? null : Number(r.to), amount: Number(r.amount), specialMonth: r.month ? Number(r.month) : null, specialAmount: r.special === '' ? null : Number(r.special) })),
      ...(existing && (existing.stateCode !== state.trim().toUpperCase() || toDateInput(existing.effectiveFrom) !== from) && { replaces: { stateCode: existing.stateCode, effectiveFrom: existing.effectiveFrom } }),
    })
  }
  return (
    <FormDrawer
      onClose={close}
      closed={save.isSuccess}
      dirty={dirty && !save.isSuccess}
      width={640}
      title={existing ? `Slabs of ${existing.stateCode}` : 'Add professional-tax slabs'}
      description="The month's tax by the month's earned gross (whole rupees). The slabs start at 0, follow on without gaps, and the last has no upper limit; women's slabs (Maharashtra) form their own list."
      footer={<><DrawerCancel /><Button disabled={!valid || save.isPending} onClick={submit}>{save.isPending ? 'Saving…' : 'Save'}</Button></>}
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={save.isPending} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field id="pt-state" label="State" hint="As on the work locations, e.g. WB"><Input id="pt-state" className="h-9 uppercase" maxLength={2} value={state} onChange={(e) => setState(e.target.value)} /></Field>
            <Field id="pt-from" label="From"><Input id="pt-from" type="date" className="h-9" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          </div>
          <Field id="pt-reference" label="Notification"><Input id="pt-reference" className="h-9" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
          <div className="space-y-2">
            <p className="text-sm font-medium">Slabs</p>
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_1fr_1fr_auto] gap-1.5 rounded-xl bg-surface-2/40 p-2 sm:grid-cols-[1.1fr_1fr_1fr_0.9fr_0.9fr_0.9fr_auto]">
                <NativeSelect aria-label={`Slab ${i + 1}: for`} className="col-span-2 w-full [&_select]:h-8 sm:col-span-1" value={r.gender} onChange={(e) => set(i, { gender: e.target.value as PtRow['gender'] })}>
                  <NativeSelectOption value="">Everyone</NativeSelectOption>
                  {(Object.keys(GENDER) as (keyof typeof GENDER)[]).map((g) => <NativeSelectOption key={g} value={g}>{GENDER[g]}</NativeSelectOption>)}
                </NativeSelect>
                <Input aria-label={`Slab ${i + 1}: gross from`} placeholder="From" className="h-8 tabular-nums" inputMode="numeric" value={r.from} onChange={(e) => set(i, { from: e.target.value })} />
                <Input aria-label={`Slab ${i + 1}: gross to`} placeholder="To (empty: no limit)" className="h-8 tabular-nums" inputMode="numeric" value={r.to} onChange={(e) => set(i, { to: e.target.value })} />
                <Input aria-label={`Slab ${i + 1}: tax`} placeholder="Tax" className="h-8 tabular-nums" inputMode="numeric" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} />
                <NativeSelect aria-label={`Slab ${i + 1}: special month`} className="w-full [&_select]:h-8" value={r.month} onChange={(e) => set(i, { month: e.target.value })}>
                  <NativeSelectOption value="">No special month</NativeSelectOption>
                  {MONTHS.map((m, n) => <NativeSelectOption key={m} value={String(n + 1)}>{m}</NativeSelectOption>)}
                </NativeSelect>
                <Input aria-label={`Slab ${i + 1}: special month's tax`} placeholder="Its tax" className="h-8 tabular-nums" inputMode="numeric" value={r.special} disabled={!r.month} onChange={(e) => set(i, { special: e.target.value })} />
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove slab ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, n) => n !== i))}><X aria-hidden /></Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" className="gap-1.5" onClick={() => setRows([...rows, { ...EMPTY_PT, from: rows.at(-1)?.to ? String(Number(rows.at(-1)!.to) + 1) : '', gender: rows.at(-1)?.gender ?? '' }])}><Plus className="size-3.5" aria-hidden />Add a slab</Button>
          </div>
        </fieldset>
        <FormError error={save.error} />
      </form>
    </FormDrawer>
  )
}

// --- Labour welfare fund ---

// a State without the fund: a nil row (0 and 0) - never read as a deduction of nothing
const lwfNil = (r: Lwf) => r.employeeAmount === 0 && r.employerAmount === 0
const lwfMonths = (months: number[]) => (months.length ? months.map((m) => MONTHS[m - 1]).join(', ') : 'Every month')

// A State's fund: the employee's and the employer's amount, and the pay months it is deducted in (a year's strip)
function LwfFigures({ row }: { row: Lwf }) {
  if (lwfNil(row)) return <p className="rounded-xl bg-surface-2/60 px-3 py-3 text-sm text-muted-foreground">No labour welfare fund in this State</p>
  return (
    <>
      <dl className="grid grid-cols-2 gap-2">
        {LWF_FIGURES.map((label, i) => (
          <div key={label} className="rounded-xl bg-surface-2/50 px-3 py-2.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 text-xl font-medium tracking-tight tabular-nums">₹{amountText(i === 0 ? row.employeeAmount : row.employerAmount)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">{row.months.length ? `Deducted in ${lwfMonths(row.months)}` : 'Deducted every month'}</p>
      <div aria-hidden className="mt-1.5 grid grid-cols-12 gap-1">
        {MONTHS.map((m, i) => {
          const on = !row.months.length || row.months.includes(i + 1)
          return <span key={m} className={cn('grid h-7 place-items-center rounded-md text-xs', on ? MONTH_ON : MONTH_OFF)}>{m[0]}</span>
        })}
      </div>
    </>
  )
}

export function LwfTab({ data, pending, canChange }: { data: Settings | undefined; pending: boolean; canChange: boolean }) {
  const [editing, setEditing] = useState<Lwf | 'new' | null>(null)
  const [removing, setRemoving] = useState<Lwf | null>(null)
  const reload = useReload()
  const remove = useMutation({ ...orpc.payroll.statutory.deleteLwf.mutationOptions(), onSuccess: () => { setRemoving(null); reload() } })
  const rows = data?.lwf ?? []
  const history = useHistory(rows, (r) => r.stateCode, (r) => r.effectiveFrom)
  const actions = (r: Lwf) => <Actions canChange={canChange} what={`${r.stateCode} fund`} edit={() => setEditing(r)} remove={() => setRemoving(r)} />
  const menu = (r: Lwf) => <RowMenu canChange={canChange} what={`${r.stateCode} fund from ${formatDate(r.effectiveFrom)}`} edit={() => setEditing(r)} remove={() => setRemoving(r)} />
  // the States without the fund share one card under the others
  const cards = history.entries.filter((e) => !lwfNil(e.row))
  const nils = history.entries.filter((e) => lwfNil(e.row))
  const oldValues = (e: (typeof history.entries)[number]) => {
    const old = history.oldShown(e)
    return old.length > 0 && <HistoryList>{old.map((o) => <HistoryRow key={o.id} period={history.period(o)} note={o.reference} actions={menu(o)}><p className="mt-0.5 tabular-nums">{wasText(o)}</p></HistoryRow>)}</HistoryList>
  }
  const wasText = (r: Lwf) => (lwfNil(r) ? 'No labour welfare fund' : `${LWF_FIGURES[0]} ₹${amountText(r.employeeAmount)} · ${LWF_FIGURES[1]} ₹${amountText(r.employerAmount)} · ${lwfMonths(r.months)}`)
  return (
    <StatutorySection id="st-lwf" title={LWF_TITLE} count={pending ? null : new Set(rows.map((r) => r.stateCode)).size} hint={LWF_HINT} actions={canChange && <AddButton pending={pending} onClick={() => setEditing('new')}>Add a State</AddButton>}>
      <FormError error={remove.error} />
      {pending ? <StatutoryCardsSkeleton kind="lwf" actions={canChange} label="Loading the labour welfare fund" /> : !rows.length ? (
        <EmptyCard title="No labour welfare fund rows yet" hint="One per State from a date. A State without the fund gets a nil row (0 and 0)." />
      ) : (
        <div className="space-y-4">
          {cards.length > 0 && (
            <ul aria-label="Labour welfare fund by State" className={ITEM_GRID}>
              {cards.map((e) => (
                <ItemCard key={e.row.id} title={<StateName code={e.row.stateCode} />} standing={history.standing.get(e.row)} period={history.period(e.row)} actions={actions(e.row)} note={e.row.reference} toggle={history.toggle(e)} history={oldValues(e)}>
                  <LwfFigures row={e.row} />
                </ItemCard>
              ))}
            </ul>
          )}
          {nils.length > 0 && (
            <NilPanel title={LWF_NIL_TITLE} icon={Ban} count={nils.length}>
              {nils.map((e) => <ValueRow key={e.row.id} className={NIL_ROW} title={<StateName code={e.row.stateCode} />} standing={history.standing.get(e.row)} period={history.period(e.row)} note={e.row.reference} actions={menu(e.row)} toggle={history.toggle(e)} history={oldValues(e)} />)}
            </NilPanel>
          )}
        </div>
      )}
      {editing && <LwfDrawer existing={editing === 'new' ? undefined : editing} close={() => setEditing(null)} />}
      {removing && (
        <ConfirmDialog
          title={`Remove the fund of ${removing.stateCode}?`}
          description={`From ${formatDate(removing.effectiveFrom)}. People placed in ${removing.stateCode} are held until a row is in force again.`}
          confirm={remove.isPending ? 'Removing…' : 'Remove'}
          pending={remove.isPending}
          onConfirm={() => remove.mutate({ id: removing.id })}
          onClose={() => { if (!remove.isPending) setRemoving(null) }}
        />
      )}
    </StatutorySection>
  )
}

function LwfDrawer({ existing, close }: { existing?: Lwf; close: () => void }) {
  const [state, setState] = useState(existing?.stateCode ?? '')
  const [from, setFrom] = useState(toDateInput(existing?.effectiveFrom))
  const [employee, setEmployee] = useState(existing ? String(existing.employeeAmount) : '')
  const [employer, setEmployer] = useState(existing ? String(existing.employerAmount) : '')
  const [months, setMonths] = useState<number[]>(existing?.months ?? [])
  const [reference, setReference] = useState(existing?.reference ?? '')
  const [initial] = useState(() => JSON.stringify({ state, from, employee, employer, months, reference }))
  const reload = useReload()
  const save = useMutation({ ...orpc.payroll.statutory.saveLwf.mutationOptions(), onSuccess: reload })
  const valid = /^[A-Za-z]{2}$/.test(state.trim()) && !!fromDateInput(from) && decimal(employee, 2) && decimal(employer, 2) && reference.trim().length >= 3
  const dirty = JSON.stringify({ state, from, employee, employer, months, reference }) !== initial
  const submit = () => {
    if (!valid || save.isPending) return
    save.mutate({ ...(existing && { id: existing.id }), stateCode: state.trim().toUpperCase(), effectiveFrom: fromDateInput(from)!, employeeAmount: Number(employee), employerAmount: Number(employer), months, reference: reference.trim() })
  }
  return (
    <FormDrawer
      onClose={close}
      closed={save.isSuccess}
      dirty={dirty && !save.isSuccess}
      title={existing ? `Fund of ${existing.stateCode}` : 'Add a labour welfare fund'}
      description="The employee's and the employer's amount, deducted in the pay months ticked (none ticked: every month)."
      footer={<><DrawerCancel /><Button disabled={!valid || save.isPending} onClick={submit}>{save.isPending ? 'Saving…' : 'Save'}</Button></>}
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={save.isPending} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field id="lwf-state" label="State"><Input id="lwf-state" className="h-9 uppercase" maxLength={2} value={state} onChange={(e) => setState(e.target.value)} /></Field>
            <Field id="lwf-from" label="From"><Input id="lwf-from" type="date" className="h-9" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field id="lwf-employee" label="Employee (₹)"><Input id="lwf-employee" className="h-9 tabular-nums" inputMode="decimal" value={employee} onChange={(e) => setEmployee(e.target.value)} /></Field>
            <Field id="lwf-employer" label="Employer (₹)"><Input id="lwf-employer" className="h-9 tabular-nums" inputMode="decimal" value={employer} onChange={(e) => setEmployer(e.target.value)} /></Field>
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Pay months</legend>
            <div className="flex flex-wrap gap-1.5">
              {MONTHS.map((m, n) => {
                const on = months.includes(n + 1)
                return <Button key={m} type="button" size="sm" variant={on ? 'default' : 'secondary'} aria-pressed={on} className="min-w-12 rounded-full" onClick={() => setMonths(on ? months.filter((x) => x !== n + 1) : [...months, n + 1].sort((a, b) => a - b))}>{m}</Button>
              })}
            </div>
          </fieldset>
          <Field id="lwf-reference" label="Notification"><Input id="lwf-reference" className="h-9" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        </fieldset>
        <FormError error={save.error} />
      </form>
    </FormDrawer>
  )
}

// --- Income tax ---

// A tax year's slabs: income range, a quiet bar on one scale for every set (so the regimes compare at a glance), rate.
// `compact`: an old tax year's slabs, in the history list (no bars).
function TaxSlabs({ set, topRate, compact = false }: { set: TaxSet; topRate: number; compact?: boolean }) {
  return (
    <table className={cn('w-full tabular-nums', compact ? 'mt-1 text-xs' : 'text-sm')}>
      <thead className={cn(compact && 'sr-only')}>
        <tr className="text-xs text-muted-foreground">
          <th className="pb-1 text-left font-normal">{TAX_SLAB_HEADS[0]}</th>
          {!compact && <th className="pb-1 font-normal"><span className="sr-only">Rate on a scale</span></th>}
          <th className="pb-1 text-right font-normal">{TAX_SLAB_HEADS[1]}</th>
        </tr>
      </thead>
      <tbody className={cn(!compact && 'divide-y divide-border/50')}>
        {set.slabs.map((s) => (
          <tr key={s.incomeFrom}>
            <td className={cn('pr-3 text-muted-foreground', !compact && 'py-1.5')}>{rangeText(s.incomeFrom, s.incomeTo)}</td>
            {!compact && (
              <td className="w-[36%] pr-3">
                <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-foreground/40" style={{ width: `${(s.ratePercent / topRate) * 100}%` }} /></span>
              </td>
            )}
            <td className="w-14 text-right font-medium">{amountText(s.ratePercent)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function TaxTab({ data, pending, canChange }: { data: Settings | undefined; pending: boolean; canChange: boolean }) {
  const [editing, setEditing] = useState<TaxSet | 'new' | null>(null)
  const [removing, setRemoving] = useState<TaxSet | null>(null)
  const reload = useReload()
  const remove = useMutation({ ...orpc.payroll.statutory.deleteTaxSlabs.mutationOptions(), onSuccess: () => { setRemoving(null); reload() } })
  // the new regime first, then the old; everyone's slabs before the senior citizens'
  const rows = [...(data?.taxSets ?? [])].sort((a, b) => (a.regime === b.regime ? 0 : a.regime === 'NEW' ? -1 : 1) || a.ageFrom - b.ageFrom)
  const history = useHistory(rows, (s) => `${s.regime}-${s.ageFrom}`, (s) => s.taxYearFrom)
  // the rate bars share one scale (0-40%, wider when a rate is higher), so the regimes compare at a glance
  const topRate = Math.max(40, ...rows.flatMap((s) => s.slabs.map((x) => x.ratePercent)))
  const actions = (set: TaxSet) => <Actions canChange={canChange} what={`${taxYearLabel(set.taxYearFrom)} slabs`} edit={() => setEditing(set)} remove={() => setRemoving(set)} />
  const menu = (set: TaxSet) => <RowMenu canChange={canChange} what={`${REGIME[set.regime].toLowerCase()} regime ${taxYearLabel(set.taxYearFrom)} slabs`} edit={() => setEditing(set)} remove={() => setRemoving(set)} />
  const keyOf = (set: TaxSet) => `${set.regime}-${set.taxYearFrom.getTime()}-${set.ageFrom}`
  // a set of slabs is for its own tax year
  const yearText = (set: TaxSet) => `Tax year ${taxYearLabel(set.taxYearFrom)}`
  return (
    <StatutorySection id="st-tax" title={TAX_TITLE} count={pending ? null : history.entries.length} hint={TAX_HINT} actions={canChange && <AddButton pending={pending} onClick={() => setEditing('new')}>Add slabs</AddButton>}>
      <FormError error={remove.error} />
      {pending ? <StatutoryCardsSkeleton kind="tax" actions={canChange} label="Loading income-tax slabs" /> : !rows.length ? (
        <EmptyCard title="No income-tax slabs yet" hint="The slabs of each regime and tax year (senior citizens' slabs from their age); the standard deductions, rebates and cess are on Rates." />
      ) : (
        <ul aria-label="Income-tax slabs by regime" className={TAX_GRID}>
          {history.entries.map((e) => {
            const old = history.oldShown(e)
            return (
              <ItemCard
                key={keyOf(e.row)}
                title={(
                  <p className="flex flex-wrap items-center gap-2 text-base font-medium">
                    {REGIME[e.row.regime]} regime
                    {e.row.ageFrom > 0 && <Pill tone="neutral">From {e.row.ageFrom} years</Pill>}
                  </p>
                )}
                standing={history.standing.get(e.row)}
                period={yearText(e.row)}
                actions={actions(e.row)}
                note={e.row.reference}
                toggle={history.toggle(e)}
                history={old.length > 0 && <HistoryList>{old.map((o) => <HistoryRow key={keyOf(o)} period={yearText(o)} note={o.reference} actions={menu(o)}><TaxSlabs set={o} topRate={topRate} compact /></HistoryRow>)}</HistoryList>}
              >
                <TaxSlabs set={e.row} topRate={topRate} />
              </ItemCard>
            )
          })}
        </ul>
      )}
      {editing && <TaxDrawer existing={editing === 'new' ? undefined : editing} close={() => setEditing(null)} />}
      {removing && (
        <ConfirmDialog
          title={`Remove the ${taxYearLabel(removing.taxYearFrom)} slabs?`}
          description={`${REGIME[removing.regime]} regime${removing.ageFrom > 0 ? `, from ${removing.ageFrom} years` : ''}. TDS cannot be worked out with them for that tax year until slabs are entered again.`}
          confirm={remove.isPending ? 'Removing…' : 'Remove'}
          pending={remove.isPending}
          onConfirm={() => remove.mutate({ regime: removing.regime, taxYearFrom: removing.taxYearFrom, ageFrom: removing.ageFrom })}
          onClose={() => { if (!remove.isPending) setRemoving(null) }}
        />
      )}
    </StatutorySection>
  )
}

type TaxRow = { from: string; to: string; rate: string }

function TaxDrawer({ existing, close }: { existing?: TaxSet; close: () => void }) {
  const [regime, setRegime] = useState<'NEW' | 'OLD'>(existing?.regime ?? 'NEW')
  const [year, setYear] = useState(existing ? String(existing.taxYearFrom.getUTCFullYear()) : '')
  const [age, setAge] = useState(existing ? String(existing.ageFrom) : '0')
  const [reference, setReference] = useState(existing?.reference ?? '')
  const [rows, setRows] = useState<TaxRow[]>(existing ? existing.slabs.map((s) => ({ from: String(s.incomeFrom), to: s.incomeTo === null ? '' : String(s.incomeTo), rate: String(s.ratePercent) })) : [{ from: '0', to: '', rate: '' }])
  const [initial] = useState(() => JSON.stringify({ regime, year, age, reference, rows }))
  const reload = useReload()
  const save = useMutation({ ...orpc.payroll.statutory.saveTaxSlabs.mutationOptions(), onSuccess: reload })
  const set = (i: number, patch: Partial<TaxRow>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)))
  const taxYearFrom = /^\d{4}$/.test(year) ? new Date(Date.UTC(Number(year), 3, 1)) : null
  const ageFrom = /^\d{1,3}$/.test(age.trim()) && Number(age) <= 120 ? Number(age) : null
  const valid = !!taxYearFrom && ageFrom !== null && reference.trim().length >= 3 && rows.length > 0 && rows.every((r) => wholeOrEmpty(r.from) && (r.to === '' || wholeOrEmpty(r.to)) && decimal(r.rate, 2))
  const dirty = JSON.stringify({ regime, year, age, reference, rows }) !== initial
  const submit = () => {
    if (!valid || save.isPending) return
    save.mutate({
      regime,
      taxYearFrom: taxYearFrom!,
      ageFrom: ageFrom!,
      reference: reference.trim(),
      slabs: rows.map((r) => ({ incomeFrom: Number(r.from), incomeTo: r.to === '' ? null : Number(r.to), ratePercent: Number(r.rate) })),
      ...(existing && (existing.regime !== regime || existing.taxYearFrom.getTime() !== taxYearFrom!.getTime() || existing.ageFrom !== ageFrom) && { replaces: { regime: existing.regime, taxYearFrom: existing.taxYearFrom, ageFrom: existing.ageFrom } }),
    })
  }
  return (
    <FormDrawer
      onClose={close}
      closed={save.isSuccess}
      dirty={dirty && !save.isSuccess}
      width={520}
      title={existing ? `${taxYearLabel(existing.taxYearFrom)} slabs` : 'Add income-tax slabs'}
      description="The rate on the taxable income between from and to, for one tax year (from 1 April). The slabs start at 0, each where the one before ends; the last has no upper limit."
      footer={<><DrawerCancel /><Button disabled={!valid || save.isPending} onClick={submit}>{save.isPending ? 'Saving…' : 'Save'}</Button></>}
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={save.isPending} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field id="tx-year" label="Tax year from 1 April" hint={taxYearFrom ? `Tax year ${taxYearLabel(taxYearFrom)}` : 'e.g. 2026'}><Input id="tx-year" className="h-9 tabular-nums" inputMode="numeric" maxLength={4} value={year} onChange={(e) => setYear(e.target.value)} /></Field>
            <Field id="tx-regime" label="Regime">
              <NativeSelect id="tx-regime" className="w-full [&_select]:h-9" value={regime} onChange={(e) => setRegime(e.target.value as 'NEW' | 'OLD')}>
                <NativeSelectOption value="NEW">New</NativeSelectOption>
                <NativeSelectOption value="OLD">Old</NativeSelectOption>
              </NativeSelect>
            </Field>
          </div>
          <Field id="tx-age" label="For people from this age (years)" hint="0 = everyone. Senior citizens' slabs: the age they must reach by the end of the tax year - a person gets the set with the highest age they have reached.">
            <Input id="tx-age" className="h-9 w-28 tabular-nums" inputMode="numeric" maxLength={3} value={age} onChange={(e) => setAge(e.target.value)} />
          </Field>
          <Field id="tx-reference" label="Notification" hint="e.g. the Finance Act and section"><Input id="tx-reference" className="h-9" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
          <div className="space-y-2">
            <p className="text-sm font-medium">Slabs</p>
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_0.8fr_auto] gap-1.5 rounded-xl bg-surface-2/40 p-2">
                <Input aria-label={`Slab ${i + 1}: income from`} placeholder="From" className="h-8 tabular-nums" inputMode="numeric" value={r.from} onChange={(e) => set(i, { from: e.target.value })} />
                <Input aria-label={`Slab ${i + 1}: income to`} placeholder="To (empty: no limit)" className="h-8 tabular-nums" inputMode="numeric" value={r.to} onChange={(e) => set(i, { to: e.target.value })} />
                <Input aria-label={`Slab ${i + 1}: rate %`} placeholder="Rate %" className="h-8 tabular-nums" inputMode="decimal" value={r.rate} onChange={(e) => set(i, { rate: e.target.value })} />
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove slab ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, n) => n !== i))}><X aria-hidden /></Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" className="gap-1.5" onClick={() => setRows([...rows, { from: rows.at(-1)?.to ?? '', to: '', rate: '' }])}><Plus className="size-3.5" aria-hidden />Add a slab</Button>
          </div>
        </fieldset>
        <FormError error={save.error} />
      </form>
    </FormDrawer>
  )
}

// --- Claim heads (stage 7, the tax year): what an employee may claim against income tax ---

const yearsText = (h: { fromTaxYear: Date; toTaxYear: Date | null }) => (h.toTaxYear === null ? `from ${taxYearLabel(h.fromTaxYear)}` : h.toTaxYear.getTime() === h.fromTaxYear.getTime() ? taxYearLabel(h.fromTaxYear) : `${taxYearLabel(h.fromTaxYear)} to ${taxYearLabel(h.toTaxYear)}`)

export function ClaimHeadsTab({ data, pending, canChange }: { data: Settings | undefined; pending: boolean; canChange: boolean }) {
  const [editing, setEditing] = useState<ClaimHead | 'new' | null>(null)
  const [removing, setRemoving] = useState<ClaimHead | null>(null)
  const reload = useReload()
  const remove = useMutation({ ...orpc.payroll.statutory.deleteClaimHead.mutationOptions(), onSuccess: () => { setRemoving(null); reload() } })
  const rows = data?.claimHeads ?? []
  // a head whose last tax year is over has ended; one whose first tax year is still to come is upcoming
  const today = todayDay()
  const taxYearNow = Date.UTC(today.getUTCMonth() >= 3 ? today.getUTCFullYear() : today.getUTCFullYear() - 1, 3, 1)
  const standingOf = (h: ClaimHead) => (h.toTaxYear && h.toTaxYear.getTime() < taxYearNow ? 'replaced' : h.fromTaxYear.getTime() > taxYearNow ? 'upcoming' : 'current')
  const kindText = (h: ClaimHead) => (
    <>
      {CLAIM_KIND[h.kind]}
      {h.payrollRole && <span className="block text-xs text-muted-foreground">{h.kind === 'PAYROLL_ONLY' ? CLAIM_ROLE[h.payrollRole as ClaimRole] : `+ ${CLAIM_ROLE[h.payrollRole as ClaimRole]}, from the pay runs`}</span>}
    </>
  )
  const countsIn = (h: ClaimHead) => <Pill tone={h.newRegimeToo ? 'info' : 'neutral'}>{h.newRegimeToo ? 'Both regimes' : 'Old regime'}</Pill>
  const years = (h: ClaimHead) => (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="tabular-nums">{yearsText(h)}</span>
      {standingOf(h) === 'replaced' && <Pill tone="neutral">Ended</Pill>}
      {standingOf(h) === 'upcoming' && <Pill tone="info">Upcoming</Pill>}
    </span>
  )
  return (
    <StatutoryCard id="st-claims" title={CLAIM_TITLE} count={pending ? null : rows.length} hint={CLAIM_NOTE} actions={canChange && <AddButton pending={pending} onClick={() => setEditing('new')}>Add a head</AddButton>}>
      <FormError error={remove.error} />
      {pending ? <StatutoryTableSkeleton columns={CLAIM_COLUMNS} widths={CLAIM_WIDTHS} wide={CLAIM_WIDE} right={[2]} spaced={[3]} rows={8} /> : !rows.length ? (
        <EmptyState className="py-6" title="No claim heads yet" hint="Until heads are set up employees have nothing to declare, and the old regime counts no claims." />
      ) : (
        <table aria-label="Tax claim heads" className={TABLE_CLASS}>
          <Head columns={CLAIM_COLUMNS} widths={CLAIM_WIDTHS} wide={CLAIM_WIDE} right={[2]} spaced={[3]} />
          <tbody className="divide-y divide-border/60">
            {rows.map((h) => (
              <tr key={h.id} className={cn(ROW_CLASS, standingOf(h) === 'replaced' && 'text-muted-foreground')}>
                <td className={cn(CELL_CLASS, 'break-words')}>
                  <span className="block font-medium">{h.name}</span>
                  <Below>{kindText(h)}</Below>
                  <span className="mt-1 flex flex-wrap items-center gap-2 md:hidden">{countsIn(h)}<span className="text-xs text-muted-foreground">{years(h)}</span></span>
                  <Below>{h.reference}</Below>
                </td>
                <td className={cn(CELL_CLASS, wideOnly(CLAIM_WIDE, 1), 'break-words')}>{kindText(h)}</td>
                <td className={cn(CELL_CLASS, 'text-right tabular-nums')}>{h.yearlyLimit === null ? <span className="text-muted-foreground">No limit</span> : <span className="font-medium">₹{amountText(h.yearlyLimit)}</span>}</td>
                <td className={cn(CELL_CLASS, wideOnly(CLAIM_WIDE, 3), 'pl-6')}>{countsIn(h)}</td>
                <td className={cn(CELL_CLASS, wideOnly(CLAIM_WIDE, 4))}>{years(h)}</td>
                <td className={cn(CELL_CLASS, wideOnly(CLAIM_WIDE, 5), 'text-xs break-words text-muted-foreground')}>{h.reference}</td>
                <td className={CELL_CLASS}><Actions canChange={canChange} what={h.name} edit={() => setEditing(h)} remove={() => setRemoving(h)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && <ClaimHeadDrawer existing={editing === 'new' ? undefined : editing} close={() => setEditing(null)} />}
      {removing && (
        <ConfirmDialog
          title={`Remove "${removing.name}"?`}
          description="Only a head nobody declared under can be removed - otherwise give it a last tax year."
          confirm={remove.isPending ? 'Removing…' : 'Remove'}
          pending={remove.isPending}
          onConfirm={() => remove.mutate({ id: removing.id })}
          onClose={() => { if (!remove.isPending) setRemoving(null) }}
        />
      )}
    </StatutoryCard>
  )
}

function ClaimHeadDrawer({ existing, close }: { existing?: ClaimHead; close: () => void }) {
  const [name, setName] = useState(existing?.name ?? '')
  const [kind, setKind] = useState<ClaimHead['kind']>(existing?.kind ?? 'AMOUNT')
  const [limit, setLimit] = useState(existing?.yearlyLimit == null ? '' : String(existing.yearlyLimit))
  const [role, setRole] = useState<ClaimRole | ''>((existing?.payrollRole as ClaimRole | null | undefined) ?? '')
  const [both, setBoth] = useState(existing?.newRegimeToo ?? false)
  const [reference, setReference] = useState(existing?.reference ?? '')
  const [help, setHelp] = useState(existing?.help ?? '')
  const [from, setFrom] = useState(existing ? String(existing.fromTaxYear.getUTCFullYear()) : '')
  const [to, setTo] = useState(existing?.toTaxYear ? String(existing.toTaxYear.getUTCFullYear()) : '')
  const [initial] = useState(() => JSON.stringify({ name, kind, limit, role, both, reference, help, from, to }))
  const reload = useReload()
  const save = useMutation({ ...orpc.payroll.statutory.saveClaimHead.mutationOptions(), onSuccess: reload })
  const year = (text: string) => (/^\d{4}$/.test(text.trim()) ? new Date(Date.UTC(Number(text), 3, 1)) : null)
  const fromTaxYear = year(from)
  const toTaxYear = to.trim() === '' ? null : year(to)
  const yearsValid = !!fromTaxYear && (to.trim() === '' || (!!toTaxYear && toTaxYear >= fromTaxYear))
  const valid = name.trim().length >= 2 && (limit.trim() === '' || wholeOrEmpty(limit)) && reference.trim().length >= 3 && yearsValid && (kind !== 'PAYROLL_ONLY' || role !== '')
  const dirty = JSON.stringify({ name, kind, limit, role, both, reference, help, from, to }) !== initial
  const submit = () => {
    if (!valid || save.isPending) return
    save.mutate({
      ...(existing && { id: existing.id }),
      name: name.trim(),
      kind,
      yearlyLimit: limit.trim() === '' ? null : Number(limit),
      payrollRole: kind === 'HOUSE_RENT' || role === '' ? null : role,
      newRegimeToo: both,
      reference: reference.trim(),
      help: help.trim() || null,
      fromTaxYear: fromTaxYear!,
      toTaxYear,
    })
  }
  return (
    <FormDrawer
      onClose={close}
      closed={save.isSuccess}
      dirty={dirty && !save.isSuccess}
      width={520}
      title={existing ? existing.name : 'Add a claim head'}
      description="Something an employee may claim against income tax, as the law gives it. Employees see the name and the help text on their declaration."
      footer={<><DrawerCancel /><Button disabled={!valid || save.isPending} onClick={submit}>{save.isPending ? 'Saving…' : 'Save'}</Button></>}
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={save.isPending} className="space-y-4">
          <Field id="ch-name" label="Name" hint='e.g. "Investments and payments", "Medical insurance - parents", "House rent"'><Input id="ch-name" className="h-9" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field id="ch-kind" label="Kind" hint={kind === 'HOUSE_RENT' ? 'The employee types the rent paid; the exempt part of the house rent allowance is worked out each month from the house-rent figures on Rates. One such head in a tax year.' : kind === 'PAYROLL_ONLY' ? 'Nothing is typed: it counts what the pay runs deducted.' : 'The employee types lines with amounts.'}>
            <NativeSelect id="ch-kind" className="w-full [&_select]:h-9" value={kind} onChange={(e) => setKind(e.target.value as ClaimHead['kind'])}>
              {(Object.keys(CLAIM_KIND) as ClaimHead['kind'][]).map((k) => <NativeSelectOption key={k} value={k}>{CLAIM_KIND[k]}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
          {kind !== 'HOUSE_RENT' && (
            <Field id="ch-role" label="Taken from the pay runs by itself" hint="The employee's own deduction that counts under this head without being typed, inside the same limit.">
              <NativeSelect id="ch-role" className="w-full [&_select]:h-9" value={role} onChange={(e) => setRole(e.target.value as ClaimRole | '')}>
                <NativeSelectOption value="">{kind === 'PAYROLL_ONLY' ? 'Choose' : 'Nothing'}</NativeSelectOption>
                {(Object.keys(CLAIM_ROLE) as ClaimRole[]).map((r) => <NativeSelectOption key={r} value={r}>{CLAIM_ROLE[r][0]!.toUpperCase() + CLAIM_ROLE[r].slice(1)}</NativeSelectOption>)}
              </NativeSelect>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field id="ch-limit" label="Limit (₹ a year)" hint="Empty: no limit"><Input id="ch-limit" className="h-9 tabular-nums" inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} /></Field>
            <Field id="ch-regime" label="Counts in">
              <NativeSelect id="ch-regime" className="w-full [&_select]:h-9" value={both ? 'BOTH' : 'OLD'} onChange={(e) => setBoth(e.target.value === 'BOTH')}>
                <NativeSelectOption value="OLD">The old regime only</NativeSelectOption>
                <NativeSelectOption value="BOTH">Both regimes</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field id="ch-from" label="First tax year (from 1 April)" hint={fromTaxYear ? `Tax year ${taxYearLabel(fromTaxYear)}` : 'e.g. 2026'}><Input id="ch-from" className="h-9 tabular-nums" inputMode="numeric" maxLength={4} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field id="ch-to" label="Last tax year" hint={toTaxYear ? `Tax year ${taxYearLabel(toTaxYear)}` : 'Empty: it still applies'}><Input id="ch-to" className="h-9 tabular-nums" inputMode="numeric" maxLength={4} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          </div>
          <Field id="ch-reference" label="Section / rule" hint="Where it comes from - for your CA's check"><Input id="ch-reference" className="h-9" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
          <Field id="ch-help" label="Help text for employees" hint={kind === 'HOUSE_RENT' ? 'Name the cities with the higher share here - employees tick whether their house is in one of them.' : 'What counts under it, in plain words.'}>
            <Textarea id="ch-help" rows={3} value={help} onChange={(e) => setHelp(e.target.value)} />
          </Field>
        </fieldset>
        <FormError error={save.error} />
      </form>
    </FormDrawer>
  )
}

// --- Due dates of the statutory deposits (stage 6 slice 3) ---

const dueText = (day: number) => `${ordinalDay(day)} of the next month${day > 28 ? ' (or its last day)' : ''}`
const byState = (scheme: Scheme) => scheme === 'PROFESSIONAL_TAX' || scheme === 'LWF'

export function DueDatesTab({ data, pending, canChange }: { data: Settings | undefined; pending: boolean; canChange: boolean }) {
  const [editing, setEditing] = useState<DueDate | 'new' | null>(null)
  const [removing, setRemoving] = useState<DueDate | null>(null)
  const reload = useReload()
  const remove = useMutation({ ...orpc.payroll.statutory.deleteDueDate.mutationOptions(), onSuccess: () => { setRemoving(null); reload() } })
  const rows = [...(data?.dueDates ?? [])].sort((a, b) => SCHEMES.indexOf(a.scheme) - SCHEMES.indexOf(b.scheme) || (a.stateCode ?? '').localeCompare(b.stateCode ?? ''))
  const history = useHistory(rows, (r) => `${r.scheme}-${r.stateCode ?? ''}`, (r) => r.effectiveFrom)
  const groups = SCHEMES.map((scheme) => ({ scheme, entries: history.entries.filter((e) => e.row.scheme === scheme) })).filter((g) => g.entries.length)
  const actions = (r: DueDate) => <RowMenu canChange={canChange} what={`${SCHEME[r.scheme]}${r.stateCode ? ` ${r.stateCode}` : ''} due date`} edit={() => setEditing(r)} remove={() => setRemoving(r)} />
  const unit = (r: DueDate) => <>of the next month{r.day > 28 && <span className="block">or its last day</span>}</>
  const special = (r: DueDate) => (r.specialMonth && r.specialDay ? `${MONTHS[r.specialMonth - 1]}’s pay: the ${ordinalDay(r.specialDay)}` : null)
  return (
    <StatutorySection id="st-due" title={DUE_TITLE} count={pending ? null : history.entries.length} hint={DUE_NOTE} actions={canChange && <AddButton pending={pending} onClick={() => setEditing('new')}>Add a due date</AddButton>}>
      <FormError error={remove.error} />
      {pending ? (
        <StatutoryGroupsSkeleton groups={dueGroupRows()} actions={canChange} label="Loading due dates" />
      ) : !rows.length ? (
        <EmptyCard title="No due dates yet" hint="Add PF, ESIC and the two income-tax challans, and professional tax and LWF for each State - each from its rule." />
      ) : (
        <GroupColumns
          groups={groups}
          weight={(g) => groupWeight(g.entries.length)}
          render={({ scheme, entries }) => (
            <GroupPanel key={scheme} title={DUE_GROUP[scheme]} icon={DUE_GROUP_ICONS[scheme]} count={entries.length}>
              <ul className="mt-1 divide-y divide-border/60">
                {entries.map((e) => {
                  const old = history.oldShown(e)
                  return (
                    <ValueRow
                      key={e.row.id}
                      title={e.row.stateCode ? <StateName code={e.row.stateCode} /> : 'Whole group'}
                      standing={history.standing.get(e.row)}
                      extra={special(e.row) && <p className="mt-1 text-xs text-muted-foreground">{special(e.row)}</p>}
                      period={history.period(e.row)}
                      note={e.row.reference}
                      value={ordinalDay(e.row.day)}
                      unit={unit(e.row)}
                      actions={actions(e.row)}
                      toggle={history.toggle(e)}
                      history={old.length > 0 && (
                        <HistoryList>
                          {old.map((o) => <HistoryRow key={o.id} period={history.period(o)} note={o.reference} value={ordinalDay(o.day)} unit={unit(o)} actions={actions(o)}>{special(o) && <p className="mt-0.5">{special(o)}</p>}</HistoryRow>)}
                        </HistoryList>
                      )}
                    />
                  )
                })}
              </ul>
            </GroupPanel>
          )}
        />
      )}
      {editing && <DueDateDrawer existing={editing === 'new' ? undefined : editing} close={() => setEditing(null)} />}
      {removing && (
        <ConfirmDialog
          title="Remove this due date?"
          description={`${SCHEME[removing.scheme]}${removing.stateCode ? ` in ${removing.stateCode}` : ''} from ${formatDate(removing.effectiveFrom)}. Months it applied to show “no due date set” until another one is in force.`}
          confirm={remove.isPending ? 'Removing…' : 'Remove'}
          pending={remove.isPending}
          onConfirm={() => remove.mutate({ id: removing.id })}
          onClose={() => { if (!remove.isPending) setRemoving(null) }}
        />
      )}
    </StatutorySection>
  )
}

function DueDateDrawer({ existing, close }: { existing?: DueDate; close: () => void }) {
  const [scheme, setScheme] = useState<Scheme>(existing?.scheme ?? 'PF')
  const [state, setState] = useState(existing?.stateCode ?? '')
  const [from, setFrom] = useState(toDateInput(existing?.effectiveFrom))
  const [day, setDay] = useState(existing ? String(existing.day) : '')
  const [reference, setReference] = useState(existing?.reference ?? '')
  // a pay month with a due day of its own (March's income tax)
  const [specialMonth, setSpecialMonth] = useState(existing?.specialMonth ? String(existing.specialMonth) : '')
  const [specialDay, setSpecialDay] = useState(existing?.specialDay ? String(existing.specialDay) : '')
  const [initial] = useState(() => JSON.stringify({ scheme, state, from, day, reference, specialMonth, specialDay }))
  const reload = useReload()
  const save = useMutation({ ...orpc.payroll.statutory.saveDueDate.mutationOptions(), onSuccess: reload })
  const perState = byState(scheme)
  const dayOk = (text: string) => /^\d{1,2}$/.test(text) && Number(text) >= 1 && Number(text) <= 31
  const specialOk = (!specialMonth && !specialDay.trim()) || (!!specialMonth && dayOk(specialDay.trim()))
  const valid = (!perState || /^[A-Za-z]{2}$/.test(state.trim())) && !!fromDateInput(from) && dayOk(day) && reference.trim().length >= 3 && specialOk
  const dirty = JSON.stringify({ scheme, state, from, day, reference, specialMonth, specialDay }) !== initial
  const submit = () => {
    if (!valid || save.isPending) return
    save.mutate({ ...(existing && { id: existing.id }), scheme, stateCode: perState ? state.trim().toUpperCase() : null, effectiveFrom: fromDateInput(from)!, day: Number(day), specialMonth: specialMonth ? Number(specialMonth) : null, specialDay: specialMonth ? Number(specialDay) : null, reference: reference.trim() })
  }
  return (
    <FormDrawer
      onClose={close}
      closed={save.isSuccess}
      dirty={dirty && !save.isSuccess}
      title={existing ? `${SCHEME[existing.scheme]} due date` : 'Add a due date'}
      description="The day of the month after the pay month a deposit is due by, from a date. A later row replaces it from its own date."
      footer={<><DrawerCancel /><Button disabled={!valid || save.isPending} onClick={submit}>{save.isPending ? 'Saving…' : 'Save'}</Button></>}
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={save.isPending} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field id="dd-scheme" label="Scheme">
              <NativeSelect id="dd-scheme" className="w-full [&_select]:h-9" value={scheme} onChange={(e) => setScheme(e.target.value as Scheme)}>
                {SCHEMES.map((s) => <NativeSelectOption key={s} value={s}>{SCHEME[s]}</NativeSelectOption>)}
              </NativeSelect>
            </Field>
            {perState ? (
              <Field id="dd-state" label="State"><Input id="dd-state" className="h-9 uppercase" maxLength={2} value={state} onChange={(e) => setState(e.target.value)} /></Field>
            ) : (
              <Field id="dd-group" label="State" hint="One date for the group"><Input id="dd-group" className="h-9" disabled value="—" /></Field>
            )}
            <Field id="dd-from" label="From"><Input id="dd-from" type="date" className="h-9" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field id="dd-day" label="Day of the next month" hint={/^\d{1,2}$/.test(day) && Number(day) >= 1 && Number(day) <= 31 ? dueText(Number(day)) : 'e.g. 15'}>
              <Input id="dd-day" className="h-9 tabular-nums" inputMode="numeric" maxLength={2} value={day} onChange={(e) => setDay(e.target.value)} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field id="dd-special-month" label="A pay month with its own day" hint="e.g. March’s income tax, due later than the other months">
              <NativeSelect id="dd-special-month" className="w-full [&_select]:h-9" value={specialMonth} onChange={(e) => setSpecialMonth(e.target.value)}>
                <NativeSelectOption value="">None</NativeSelectOption>
                {MONTHS.map((m, i) => <NativeSelectOption key={m} value={String(i + 1)}>{m}</NativeSelectOption>)}
              </NativeSelect>
            </Field>
            <Field id="dd-special-day" label="Its day of the next month" hint={specialMonth && dayOk(specialDay.trim()) ? dueText(Number(specialDay)) : ' '}>
              <Input id="dd-special-day" className="h-9 tabular-nums" inputMode="numeric" maxLength={2} disabled={!specialMonth} value={specialDay} onChange={(e) => setSpecialDay(e.target.value)} />
            </Field>
          </div>
          <Field id="dd-reference" label="Rule" hint="The rule or notification it comes from, e.g. the scheme's paragraph"><Input id="dd-reference" className="h-9" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        </fieldset>
        <FormError error={save.error} />
      </form>
    </FormDrawer>
  )
}

// --- Run settings (stage 5, the user 2026-11-27: "nothing should be hardcoded") ---

const settingValue = (key: keyof typeof SETTING_LABELS, s: RunSettings) =>
  key === 'tdsCountsDraftRuns'
    ? (s.tdsCountsDraftRuns ? 'Finalised and draft runs' : 'Finalised runs only')
    : key === 'bigChangePercent'
      ? `More than ${s.bigChangePercent}%`
      : key === 'paymentDueDays'
        ? `${s.paymentDueDays} ${s.paymentDueDays === 1 ? 'day' : 'days'} after the period`
        : key === 'depositReminderDays'
          ? `From ${s.depositReminderDays} ${s.depositReminderDays === 1 ? 'day' : 'days'} before`
          : key === 'arrearsMonths'
            ? s.arrearsMonths
              ? `${s.arrearsMonths} ${s.arrearsMonths === 1 ? 'month' : 'months'} back`
              : 'Off'
            : `${s.epsAgeSoonMonths} ${s.epsAgeSoonMonths === 1 ? 'month' : 'months'} ahead`

export function RunSettingsTab({ data, pending, canChange }: { data: Settings | undefined; pending: boolean; canChange: boolean }) {
  const [editing, setEditing] = useState(false)
  const s = data?.settings
  return (
    <StatutoryCard
      id="st-settings"
      title={SETTINGS_TITLE}
      hint={SETTINGS_HINT}
      actions={canChange && <Button variant="gold" className="h-10 rounded-full px-4" disabled={pending || !s} onClick={() => setEditing(true)}><Pencil aria-hidden />Change</Button>}
    >
      <p className="text-xs text-muted-foreground">{s ? (s.saved ? `Saved${s.updatedBy ? ` by ${s.updatedBy.name}` : ''}.` : 'Not saved yet - these defaults apply.') : <Skeleton className="h-3 w-28" />}</p>
      <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {(Object.keys(SETTING_LABELS) as (keyof typeof SETTING_LABELS)[]).map((key) => (
          <div key={key} className="flex flex-col rounded-2xl bg-surface-2/50 px-4 py-3">
            <dt className="flex items-center gap-1 text-xs text-muted-foreground">
              {SETTING_LABELS[key][0]}
              <InfoTip label={`About ${SETTING_LABELS[key][0].toLowerCase()}`} className="-my-1.5 size-6">{SETTING_LABELS[key][1]}</InfoTip>
            </dt>
            <dd className="text-lg font-medium tracking-tight">{s ? settingValue(key, s) : <Skeleton className="my-1 h-5 w-36" />}</dd>
          </div>
        ))}
      </dl>
      {editing && s && <RunSettingsDialog current={s} close={() => setEditing(false)} />}
    </StatutoryCard>
  )
}

function RunSettingsDialog({ current, close }: { current: RunSettings; close: () => void }) {
  const [drafts, setDrafts] = useState(current.tdsCountsDraftRuns ? 'yes' : 'no')
  const [percent, setPercent] = useState(String(current.bigChangePercent))
  const [months, setMonths] = useState(String(current.epsAgeSoonMonths))
  const [dueDays, setDueDays] = useState(String(current.paymentDueDays))
  const [reminderDays, setReminderDays] = useState(String(current.depositReminderDays))
  const [arrearsMonths, setArrearsMonths] = useState(String(current.arrearsMonths))
  const reload = useReload()
  const save = useMutation({ ...orpc.payroll.statutory.saveSettings.mutationOptions(), onSuccess: () => { reload(); close() } })
  const valid = /^\d{1,4}$/.test(percent) && Number(percent) >= 1 && Number(percent) <= 1000 && /^\d{1,2}$/.test(months) && Number(months) <= 24 && /^\d{1,2}$/.test(dueDays) && Number(dueDays) <= 60 && /^\d{1,2}$/.test(reminderDays) && Number(reminderDays) <= 30 && /^\d{1,2}$/.test(arrearsMonths) && Number(arrearsMonths) <= 24
  const dirty =
    drafts !== (current.tdsCountsDraftRuns ? 'yes' : 'no') ||
    percent !== String(current.bigChangePercent) ||
    months !== String(current.epsAgeSoonMonths) ||
    dueDays !== String(current.paymentDueDays) ||
    reminderDays !== String(current.depositReminderDays) ||
    arrearsMonths !== String(current.arrearsMonths)
  return (
    <FormDrawer
      onClose={close}
      closed={save.isSuccess}
      dirty={dirty && !save.isSuccess}
      title="Run settings"
      description="For every company. Draft runs follow them the next time their pay is worked out."
      footer={<><DrawerCancel /><Button disabled={!valid || save.isPending} onClick={() => valid && save.mutate({ tdsCountsDraftRuns: drafts === 'yes', bigChangePercent: Number(percent), epsAgeSoonMonths: Number(months), paymentDueDays: Number(dueDays), depositReminderDays: Number(reminderDays), arrearsMonths: Number(arrearsMonths) })}>{save.isPending ? 'Saving…' : 'Save'}</Button></>}
    >
      <form className="space-y-4" onSubmit={(e) => e.preventDefault()}>
        <fieldset disabled={save.isPending} className="space-y-4">
          <Field id="rs-tds" label={SETTING_LABELS.tdsCountsDraftRuns[0]} hint="Finalised only: a month whose run is not final counts at the current salary with nothing deducted - the safe side.">
            <NativeSelect id="rs-tds" className="w-full [&_select]:h-9" value={drafts} onChange={(e) => setDrafts(e.target.value)}>
              <NativeSelectOption value="no">Finalised runs only</NativeSelectOption>
              <NativeSelectOption value="yes">Finalised and draft runs</NativeSelectOption>
            </NativeSelect>
          </Field>
          <Field id="rs-percent" label={`${SETTING_LABELS.bigChangePercent[0]} (%)`} hint={SETTING_LABELS.bigChangePercent[1]}>
            <Input id="rs-percent" className="h-9 tabular-nums" inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value)} />
          </Field>
          <Field id="rs-months" label={`${SETTING_LABELS.epsAgeSoonMonths[0]} (months)`} hint={SETTING_LABELS.epsAgeSoonMonths[1]}>
            <Input id="rs-months" className="h-9 tabular-nums" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} />
          </Field>
          <Field id="rs-due" label={`${SETTING_LABELS.paymentDueDays[0]} (days after the pay period)`} hint={SETTING_LABELS.paymentDueDays[1]}>
            <Input id="rs-due" className="h-9 tabular-nums" inputMode="numeric" value={dueDays} onChange={(e) => setDueDays(e.target.value)} />
          </Field>
          <Field id="rs-reminder" label={`${SETTING_LABELS.depositReminderDays[0]} (days before the due date)`} hint={SETTING_LABELS.depositReminderDays[1]}>
            <Input id="rs-reminder" className="h-9 tabular-nums" inputMode="numeric" value={reminderDays} onChange={(e) => setReminderDays(e.target.value)} />
          </Field>
          <Field id="rs-arrears" label={`${SETTING_LABELS.arrearsMonths[0]} (months, 0 = off)`} hint={SETTING_LABELS.arrearsMonths[1]}>
            <Input id="rs-arrears" className="h-9 tabular-nums" inputMode="numeric" value={arrearsMonths} onChange={(e) => setArrearsMonths(e.target.value)} />
          </Field>
        </fieldset>
        <FormError error={save.error} />
      </form>
    </FormDrawer>
  )
}
