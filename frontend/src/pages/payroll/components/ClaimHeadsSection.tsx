import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { Pill } from '@/components/Pill'
import { StatutoryTableSkeleton } from '@/components/skeletons/payroll/StatutoryTableSkeleton'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { orpc } from '@/lib/orpc'
import { cn, todayDay } from '@/lib/utils'
import { Below, StatutoryCard } from './StatutoryCard'
import { Actions, AddButton, Field, Head, type Settings } from './StatutorySettings'
import {
  CELL_CLASS, CLAIM_COLUMNS, CLAIM_FIELD_TYPE, CLAIM_KIND, CLAIM_NOTE, CLAIM_ROLE, CLAIM_TITLE, CLAIM_WIDE, CLAIM_WIDTHS, ROW_CLASS, TABLE_CLASS, amountText, taxYearLabel,
  type ClaimFieldType, type ClaimRole, wholeOrEmpty, wideOnly,
} from './statutory-labels'

// The tax claim heads (payroll stage 7, the tax year): what an employee may claim against income tax - one list for the
// group, read with Payroll View, changed with Payroll Edit for every company (checked on the server too). Moved from
// Payroll › Statutory settings to Payroll › Income tax › Claim heads (the user, 2026-12-22), beside the declarations HR
// reviews. Since then a head also lists the details each line asks for (policy number, insured person, paid on...) and
// what a proof must show (a checklist the employee ticks when attaching one).

type ClaimHead = Settings['claimHeads'][number]
// the statutory list read again after a change (it carries the heads)
const useReload = () => {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: orpc.payroll.statutory.key() })
}

const yearsText = (h: { fromTaxYear: Date; toTaxYear: Date | null }) => (h.toTaxYear === null ? `from ${taxYearLabel(h.fromTaxYear)}` : h.toTaxYear.getTime() === h.fromTaxYear.getTime() ? taxYearLabel(h.fromTaxYear) : `${taxYearLabel(h.fromTaxYear)} to ${taxYearLabel(h.toTaxYear)}`)

export function ClaimHeadsSection({ data, pending, canChange }: { data: Settings | undefined; pending: boolean; canChange: boolean }) {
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
      {(h.fields.length > 0 || h.proofChecklist.length > 0) && (
        <span className="block text-xs text-muted-foreground">
          {[h.fields.length > 0 && `${h.fields.length} ${h.fields.length === 1 ? 'detail' : 'details'} a line`, h.proofChecklist.length > 0 && 'proof checklist'].filter(Boolean).join(' · ')}
        </span>
      )}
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
    <StatutoryCard id="tax-claim-heads" title={CLAIM_TITLE} count={pending ? null : rows.length} hint={CLAIM_NOTE} actions={canChange && <AddButton pending={pending} onClick={() => setEditing('new')}>Add a head</AddButton>}>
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

// A detail a line asks for, as the form edits it (`choices`: one a line)
type FieldRow = { key: number; id?: number; label: string; type: ClaimFieldType; choices: string; required: boolean }
const choicesOf = (text: string) => text.split('\n').map((c) => c.trim()).filter(Boolean)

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
  const [fields, setFields] = useState<FieldRow[]>(() => (existing?.fields ?? []).map((f, i) => ({ key: i, id: f.id, label: f.label, type: f.type, choices: f.choices.join('\n'), required: f.required })))
  const [checklist, setChecklist] = useState<{ key: number; text: string }[]>(() => (existing?.proofChecklist ?? []).map((text, i) => ({ key: i, text })))
  const [nextKey, setNextKey] = useState(1000)
  const form = { name, kind, limit, role, both, reference, help, from, to, fields, checklist }
  const [initial] = useState(() => JSON.stringify(form))
  const reload = useReload()
  const save = useMutation({ ...orpc.payroll.statutory.saveClaimHead.mutationOptions(), onSuccess: reload })
  const year = (text: string) => (/^\d{4}$/.test(text.trim()) ? new Date(Date.UTC(Number(text), 3, 1)) : null)
  const fromTaxYear = year(from)
  const toTaxYear = to.trim() === '' ? null : year(to)
  const yearsValid = !!fromTaxYear && (to.trim() === '' || (!!toTaxYear && toTaxYear >= fromTaxYear))
  // the details: a name each, once; a list at least 2 choices, each once
  const asksDetails = kind === 'AMOUNT'
  const takesChecklist = kind !== 'PAYROLL_ONLY'
  const labels = fields.map((f) => f.label.trim().toLowerCase())
  const fieldsValid = !asksDetails || fields.every((f, i) => f.label.trim().length >= 2 && labels.indexOf(labels[i]!) === i && (f.type !== 'CHOICE' || (choicesOf(f.choices).length >= 2 && new Set(choicesOf(f.choices).map((c) => c.toLowerCase())).size === choicesOf(f.choices).length)))
  const items = checklist.map((c) => c.text.trim())
  const checklistValid = !takesChecklist || items.every((text, i) => text.length >= 3 && items.findIndex((x) => x.toLowerCase() === text.toLowerCase()) === i)
  const valid = name.trim().length >= 2 && (limit.trim() === '' || wholeOrEmpty(limit)) && reference.trim().length >= 3 && yearsValid && (kind !== 'PAYROLL_ONLY' || role !== '') && fieldsValid && checklistValid
  const dirty = JSON.stringify(form) !== initial
  const setField = (key: number, patch: Partial<FieldRow>) => setFields(fields.map((f) => (f.key === key ? { ...f, ...patch } : f)))
  const move = (i: number, by: -1 | 1) => { const next = [...fields]; [next[i], next[i + by]] = [next[i + by]!, next[i]!]; setFields(next) }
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
      fields: asksDetails ? fields.map((f) => ({ ...(f.id && { id: f.id }), label: f.label.trim(), type: f.type, choices: f.type === 'CHOICE' ? choicesOf(f.choices) : [], required: f.required })) : [],
      proofChecklist: takesChecklist ? items : [],
    })
  }
  return (
    <FormDrawer
      onClose={close}
      closed={save.isSuccess}
      dirty={dirty && !save.isSuccess}
      width={640}
      title={existing ? existing.name : 'Add a claim head'}
      description="Something an employee may claim against income tax, as the law gives it. Employees see the name, the help text and the details to fill in on their declaration."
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

          {/* the details each line asks for (the user, 2026-12-22) */}
          {asksDetails && (
            <section className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-sm font-medium">
                Details each line asks for
                <InfoTip label="About the details">HR matches them with the proof. A payment date must lie inside the tax year (a future day too). A detail employees have answered keeps its kind and cannot be removed - make it optional instead.</InfoTip>
              </h3>
              {fields.map((f, i) => {
                const choices = choicesOf(f.choices)
                return (
                  <div key={f.key} className="space-y-2 rounded-xl bg-surface-2/40 p-2">
                    <div className="grid grid-cols-[minmax(0,1fr)_11rem_auto] items-center gap-1.5">
                      <Input aria-label={`Detail ${i + 1}: name`} placeholder="e.g. Policy number" className="h-8" maxLength={60} value={f.label} onChange={(e) => setField(f.key, { label: e.target.value })} />
                      <NativeSelect aria-label={`Detail ${i + 1}: kind of answer`} className="w-full [&_select]:h-8" value={f.type} onChange={(e) => setField(f.key, { type: e.target.value as ClaimFieldType })}>
                        {(Object.keys(CLAIM_FIELD_TYPE) as ClaimFieldType[]).map((t) => <NativeSelectOption key={t} value={t}>{CLAIM_FIELD_TYPE[t]}</NativeSelectOption>)}
                      </NativeSelect>
                      <div className="flex">
                        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move detail ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp aria-hidden /></Button>
                        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move detail ${i + 1} down`} disabled={i === fields.length - 1} onClick={() => move(i, 1)}><ArrowDown aria-hidden /></Button>
                        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove detail ${i + 1}`} onClick={() => setFields(fields.filter((x) => x.key !== f.key))}><X aria-hidden /></Button>
                      </div>
                    </div>
                    {f.type === 'CHOICE' && (
                      <div className="space-y-1">
                        <Textarea aria-label={`Detail ${i + 1}: the choices, one a line`} rows={3} placeholder={'One choice a line, e.g.\nSelf\nSpouse\nParent'} value={f.choices} onChange={(e) => setField(f.key, { choices: e.target.value })} />
                        {f.choices.trim() !== '' && choices.length < 2 && <p className="text-xs text-warning-ink">At least 2 choices, one a line.</p>}
                      </div>
                    )}
                    <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.required} onCheckedChange={(on) => setField(f.key, { required: on === true })} />Compulsory</label>
                  </div>
                )
              })}
              <Button type="button" variant="secondary" size="sm" className="gap-1.5" disabled={fields.length >= 15} onClick={() => { setFields([...fields, { key: nextKey, label: '', type: 'TEXT', choices: '', required: true }]); setNextKey(nextKey + 1) }}><Plus className="size-3.5" aria-hidden />Add a detail</Button>
            </section>
          )}

          {/* what a proof must show - each item ticked by the employee when attaching one (the user, 2026-12-22) */}
          {takesChecklist && (
            <section className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-sm font-medium">
                What a proof must show
                <InfoTip label="About the proof checklist">The employee ticks each item before a proof is taken - HR's paper proof too.</InfoTip>
              </h3>
              {checklist.map((c, i) => (
                <div key={c.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1.5">
                  <Input aria-label={`Checklist item ${i + 1}`} placeholder="e.g. Premium receipt with the policy number and the amount paid" className="h-8" maxLength={200} value={c.text} onChange={(e) => setChecklist(checklist.map((x) => (x.key === c.key ? { ...x, text: e.target.value } : x)))} />
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove checklist item ${i + 1}`} onClick={() => setChecklist(checklist.filter((x) => x.key !== c.key))}><X aria-hidden /></Button>
                </div>
              ))}
              <Button type="button" variant="secondary" size="sm" className="gap-1.5" disabled={checklist.length >= 10} onClick={() => { setChecklist([...checklist, { key: nextKey, text: '' }]); setNextKey(nextKey + 1) }}><Plus className="size-3.5" aria-hidden />Add an item</Button>
            </section>
          )}
        </fieldset>
        <FormError error={save.error} />
      </form>
    </FormDrawer>
  )
}
