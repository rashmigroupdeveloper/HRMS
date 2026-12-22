import { useRef, useState } from 'react'
import { Copy, Paperclip, Plus, X } from 'lucide-react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { client } from '@/lib/orpc'
import { downloadFile, formatDate, formatMoney, fromDateInput, toDateInput } from '@/lib/utils'
import { MONTH_YEAR, REVIEW, VERIFY_BY_EMPLOYEE, VERIFY_BY_HR, fromMonthInput, monthsIn, nextTaxYear, taxYearLabel, toMonthInput } from '@/pages/payroll/components/tax-labels'

// What an employee declares against income tax for a tax year (payroll stage 7, the tax year): lines with amounts under
// the claim heads HR set up, and the rent paid with the landlord's details. Shown read-only (the summary) and edited in a
// drawer - by the employee in self-service (the IT declaration page), or by HR for them (Payroll › Income tax).
// Since 2026-12-22 (the user: "it just asks for a number and a value"): each line answers the details its head asks for
// (policy number, insured person, paid on...), every save confirms the verification statement, a proof is attached with
// the head's checklist ticked, and a file also attached elsewhere is flagged.

type View = Awaited<ReturnType<typeof client.payroll.taxDeclarations.mine>>
export type DeclarationView = Pick<View, 'taxYearFrom' | 'heads' | 'claims' | 'rents' | 'landlordPanAbove' | 'ready' | 'proof'>
type Line = View['claims'][number] | View['rents'][number]
type Head = View['heads'][number]
type Field = Head['fields'][number]
// which line a proof belongs to
export type ProofLine = { claimId: number } | { rentClaimId: number }
// what the viewer may do with the proofs of the lines (none given = only open them); `confirmed`: the head's checklist
// items ticked
export type ProofActions = { attach?: (line: ProofLine, file: File, confirmed: string[]) => void; remove?: (proofId: number) => void; removable?: (line: Line) => boolean; busy?: boolean }
export type DeclarationInput = Parameters<typeof client.payroll.taxDeclarations.saveMine>[0]

const inr = (amount: number) => formatMoney(amount, 'INR')
const whole = (text: string) => /^\d+$/.test(text.trim()) && Number(text) > 0
const PAN = /^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/
// the tax year's last day (a payment must lie inside the tax year - the server's rule)
const yearEndOf = (taxYearFrom: Date) => new Date(Date.UTC(taxYearFrom.getUTCFullYear() + 1, 2, 31))
// an answer as shown: a day as a date, the rest as typed
const answerText = (field: Field, value: string) => (field.type === 'DATE' || field.type === 'PAID_ON' ? formatDate(fromDateInput(value)) : value)

// Why an answer is not right, or null - the server's rules (it checks them again)
function answerProblem(field: Field, value: string, taxYearFrom: Date): string | null {
  const v = value.trim()
  if (!v) return field.required ? 'Needed' : null
  if (field.type === 'NUMBER' && !/^\d+(\.\d{1,2})?$/.test(v)) return 'A number'
  if (field.type === 'CHOICE' && !field.choices.includes(v)) return 'Choose one'
  if (field.type === 'DATE' || field.type === 'PAID_ON') {
    const day = fromDateInput(v)
    if (!day) return 'A day'
    if (field.type === 'PAID_ON' && (day < taxYearFrom || day > yearEndOf(taxYearFrom))) return `Inside ${taxYearLabel(taxYearFrom)} (1 April to 31 March)`
  }
  return null
}

// The answers of a line to its head's details, as a quiet row under it ("Policy number POL-123 · Paid on 5 Jun 2026")
function LineDetails({ head, details }: { head: Head | undefined; details: { fieldId: number; value: string }[] }) {
  const shown = (head?.fields ?? []).flatMap((f) => {
    const value = details.find((d) => d.fieldId === f.id)?.value
    return value ? [{ f, value }] : []
  })
  if (!shown.length) return null
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
      {shown.map(({ f, value }) => <span key={f.id} className="break-words"><span className="font-medium text-foreground/80">{f.label}</span> {answerText(f, value)}</span>)}
    </p>
  )
}

// Attaching a proof: the file, with each item of the head's checklist ticked (the user, 2026-12-22 - so the wrong document
// is not sent)
function ProofDialog({ checklist, busy, onAttach, close }: { checklist: string[]; busy?: boolean | undefined; onAttach: (file: File, confirmed: string[]) => void; close: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const valid = !!file && checklist.every((item) => ticked.has(item))
  return (
    <FormDialog onOpenChange={() => { if (!busy) close() }} dirty={!!file || ticked.size > 0} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Attach a proof</DialogTitle>
        <DialogDescription>A PDF, JPG or PNG of up to 5 MB.</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) { onAttach(file!, checklist); close() } }}>
        <Input type="file" aria-label="Proof file" accept="application/pdf,image/jpeg,image/png" className="h-10" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">The proof shows</legend>
          {checklist.map((item) => (
            <label key={item} className="flex items-start gap-2 text-sm">
              <Checkbox className="mt-0.5" checked={ticked.has(item)} onCheckedChange={(on) => setTicked((old) => { const next = new Set(old); if (on === true) next.add(item); else next.delete(item); return next })} />
              <span className="break-words">{item}</span>
            </label>
          ))}
        </fieldset>
        <DialogFooter><DialogCancel disabled={busy} /><Button type="submit" disabled={!valid || busy}>Attach</Button></DialogFooter>
      </form>
    </FormDialog>
  )
}

// --- Read-only ---

// A line's review and proofs (part 2): what HR decided, the files attached (opened by a click), and - when the viewer may -
// attaching another or removing one
function LineProofs({ line, target, declared, show, checklist, actions }: { line: Line; target: ProofLine; declared: number; show: boolean; checklist: string[]; actions?: ProofActions | undefined }) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const { status, acceptedAmount, note } = line.review
  if (!show && status === 'PENDING' && !line.proofs.length && !actions?.attach) return null
  const canRemove = !!actions?.remove && (actions.removable?.(line) ?? true)
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-xs">
      {(show || status !== 'PENDING') && (
        <Pill tone={REVIEW[status][1]} className="py-0">
          {REVIEW[status][0]}
          {status === 'PARTLY' && acceptedAmount !== null && `: ${inr(acceptedAmount)} of ${inr(declared)}`}
        </Pill>
      )}
      {note && <span className="break-words text-muted-foreground">{note}</span>}
      {line.proofs.map((proof) => (
        <span key={proof.id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-card px-2 py-0.5">
          <button type="button" className="truncate underline underline-offset-2" onClick={() => void downloadFile(() => client.payroll.taxDeclarations.downloadProof({ id: proof.id }), setError)}>{proof.fileName}</button>
          {/* the same file also attached to another line, or by another employee (that part only to HR) */}
          {(proof.sameFile.ownLines > 0 || proof.sameFile.otherEmployees > 0) && (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-warning-ink">
              <Copy className="size-3" aria-hidden />
              {[
                proof.sameFile.ownLines > 0 && `also on ${proof.sameFile.ownLines === 1 ? 'another line' : `${proof.sameFile.ownLines} other lines`}`,
                proof.sameFile.otherEmployees > 0 && `also from ${proof.sameFile.otherEmployees} other ${proof.sameFile.otherEmployees === 1 ? 'employee' : 'employees'}`,
              ].filter(Boolean).join(', ')}
            </span>
          )}
          {canRemove && <button type="button" aria-label={`Remove ${proof.fileName}`} className="text-muted-foreground hover:text-foreground" disabled={actions?.busy} onClick={() => actions!.remove!(proof.id)}><X className="size-3" aria-hidden /></button>}
        </span>
      ))}
      {actions?.attach && (
        <>
          <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png" className="sr-only" tabIndex={-1} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) actions.attach!(target, file, []) }} />
          {/* with a checklist the file is chosen in a dialog that asks for each item; without one, straight away */}
          <Button type="button" variant="secondary" size="sm" className="h-6 gap-1 rounded-full px-2 text-xs" disabled={actions.busy} onClick={() => (checklist.length ? setPicking(true) : input.current?.click())}><Paperclip className="size-3" aria-hidden />Attach proof</Button>
          {picking && <ProofDialog checklist={checklist} busy={actions.busy} onAttach={(file, confirmed) => actions.attach!(target, file, confirmed)} close={() => setPicking(false)} />}
        </>
      )}
      {error && <span role="alert" className="text-negative-ink">{error}</span>}
    </div>
  )
}

export function TaxDeclarationSummary({ view, actions }: { view: DeclarationView; actions?: ProofActions }) {
  // once the proof period has started every line shows where its review stands
  const show = view.proof.locked
  const typed = view.heads.filter((h) => h.kind === 'AMOUNT')
  const rentHead = view.heads.find((h) => h.kind === 'HOUSE_RENT')
  const fromPay = view.heads.filter((h) => h.payrollRole)
  if (!typed.length && !rentHead && !fromPay.length) return <p className="text-sm text-muted-foreground">Nothing can be declared for {taxYearLabel(view.taxYearFrom)} yet - HR has not set up the claim heads.</p>
  return (
    <div className="space-y-3 text-sm">
      {typed.map((h) => {
        const lines = view.claims.filter((c) => c.headId === h.id)
        const total = lines.reduce((sum, c) => sum + c.amount, 0)
        return (
          <div key={h.id} className="space-y-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="flex items-center gap-1.5 font-medium">{h.name}{h.help && <InfoTip label={`About ${h.name}`}>{h.help}</InfoTip>}{h.newRegimeToo && <span className="text-xs font-normal text-muted-foreground">both regimes</span>}</p>
              <p className="text-xs text-muted-foreground tabular-nums">{lines.length ? inr(total) : 'Nothing declared'}{h.yearlyLimit !== null && ` · counts up to ${inr(h.yearlyLimit)}`}</p>
            </div>
            {lines.length > 0 && (
              <ul className="divide-y rounded-xl bg-surface-2/40 px-3">
                {lines.map((c) => (
                  <li key={c.id} className="space-y-0.5 py-1.5">
                    <p className="flex items-baseline justify-between gap-3"><span className="min-w-0 break-words">{c.description}</span><span className="shrink-0 tabular-nums">{inr(c.amount)}</span></p>
                    <LineDetails head={h} details={c.details} />
                    <LineProofs line={c} target={{ claimId: c.id }} declared={c.amount} show={show} checklist={h.proofChecklist} actions={actions} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
      {rentHead && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="flex items-center gap-1.5 font-medium">{rentHead.name}{rentHead.help && <InfoTip label={`About ${rentHead.name}`}>{rentHead.help}</InfoTip>}</p>
            {!view.rents.length && <p className="text-xs text-muted-foreground">Nothing declared</p>}
          </div>
          {view.rents.length > 0 && (
            <ul className="divide-y rounded-xl bg-surface-2/40 px-3">
              {view.rents.map((r) => (
                <li key={r.id} className="space-y-0.5 py-1.5">
                  <p className="flex items-baseline justify-between gap-3"><span>{MONTH_YEAR.format(r.fromMonth)} – {MONTH_YEAR.format(r.toMonth)}{r.inListedCity && ' · listed city'}</span><span className="shrink-0 tabular-nums">{inr(r.monthlyRent)} a month</span></p>
                  <p className="text-xs break-words text-muted-foreground">{r.landlordName}, {r.landlordAddress}{r.landlordPanLast4 && ` · PAN ••••••${r.landlordPanLast4}`}</p>
                  <LineProofs line={r} target={{ rentClaimId: r.id }} declared={r.monthlyRent} show={show} checklist={rentHead.proofChecklist} actions={actions} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {fromPay.length > 0 && <p className="text-xs text-muted-foreground">Counted from the pay runs by itself, nothing to type: {fromPay.map((h) => h.name).join(', ')}.</p>}
    </div>
  )
}

// --- Editing ---

// (`details`: the answers by field id)
type ClaimRow = { key: number; id?: number; headId: number; description: string; amount: string; details: Record<number, string> }
type RentRow = { key: number; id?: number; from: string; to: string; rent: string; listed: boolean; name: string; address: string; pan: string; savedPan: string | null }

export function TaxDeclarationDrawer({
  view,
  who,
  byHr = false,
  pending,
  saved,
  error,
  onSave,
  onClose,
}: {
  view: DeclarationView
  // whose it is, for the title ("My declaration" / an employee's name)
  who: string
  // HR entering a paper form: what HR confirms is that they hold the employee's signed form
  byHr?: boolean
  pending: boolean
  saved: boolean
  error: unknown
  onSave: (input: DeclarationInput) => void
  onClose: () => void
}) {
  const year = view.taxYearFrom
  const lastMonth = new Date(Date.UTC(year.getUTCFullYear() + 1, 2, 1))
  const [claims, setClaims] = useState<ClaimRow[]>(() =>
    view.claims.map((c, i) => ({ key: i, id: c.id, headId: c.headId, description: c.description, amount: String(c.amount), details: Object.fromEntries(c.details.map((d) => [d.fieldId, d.value])) })),
  )
  // each save confirms the verification statement (the user, 2026-12-22)
  const [verified, setVerified] = useState(false)
  const [rents, setRents] = useState<RentRow[]>(() =>
    view.rents.map((r, i) => ({ key: i, id: r.id, from: toMonthInput(r.fromMonth), to: toMonthInput(r.toMonth), rent: String(r.monthlyRent), listed: r.inListedCity, name: r.landlordName, address: r.landlordAddress, pan: '', savedPan: r.landlordPanLast4 })),
  )
  const [nextKey, setNextKey] = useState(1000)
  const [initial] = useState(() => JSON.stringify({ claims, rents }))
  const typed = view.heads.filter((h) => h.kind === 'AMOUNT')
  const rentHead = view.heads.find((h) => h.kind === 'HOUSE_RENT')
  const setClaim = (key: number, patch: Partial<ClaimRow>) => setClaims(claims.map((c) => (c.key === key ? { ...c, ...patch } : c)))
  const setRent = (key: number, patch: Partial<RentRow>) => setRents(rents.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const add = <T,>(rows: T[], set: (rows: T[]) => void, row: (key: number) => T) => {
    set([...rows, row(nextKey)])
    setNextKey(nextKey + 1)
  }

  // the rent rows: whole months inside the tax year; above the limit of the settings the landlord's PAN is needed
  const months = rents.map((r) => ({ from: fromMonthInput(r.from), to: fromMonthInput(r.to) }))
  const monthsValid = months.every((m) => m.from && m.to && m.from >= year && m.to < nextTaxYear(year) && m.to >= m.from)
  const yearRent = rents.reduce((sum, r, i) => sum + (whole(r.rent) && months[i]!.from && months[i]!.to && months[i]!.to! >= months[i]!.from! ? Number(r.rent) * monthsIn(months[i]!.from!, months[i]!.to!) : 0), 0)
  const panNeeded = view.landlordPanAbove !== null && yearRent > view.landlordPanAbove
  const hasPan = (r: RentRow) => PAN.test(r.pan.trim()) || (r.pan.trim() === '' && !!r.savedPan)
  // a new or changed line answers its head's details as they are now; a line saved before a detail was added, left as it
  // is, stays as it is (the server's rule)
  const [savedRows] = useState(() => new Map(claims.map((c) => [c.id, JSON.stringify(c)])))
  const touched = (c: ClaimRow) => !c.id || savedRows.get(c.id) !== JSON.stringify(c)
  const problemsOf = (c: ClaimRow) =>
    new Map(touched(c) ? (view.heads.find((h) => h.id === c.headId)?.fields ?? []).flatMap((f) => { const problem = answerProblem(f, c.details[f.id] ?? '', year); return problem ? [[f.id, problem] as const] : [] }) : [])
  const claimsValid = claims.every((c) => c.description.trim().length >= 2 && whole(c.amount) && problemsOf(c).size === 0)
  const rentsValid = monthsValid && rents.every((r) => whole(r.rent) && r.name.trim().length >= 2 && r.address.trim().length >= 5 && (r.pan.trim() === '' || PAN.test(r.pan.trim())) && (!panNeeded || hasPan(r)))
  const dirty = JSON.stringify({ claims, rents }) !== initial
  const valid = claimsValid && rentsValid && verified
  const submit = () => {
    if (!valid || pending) return
    onSave({
      taxYearFrom: year,
      verified: true,
      claims: claims.map((c) => ({
        ...(c.id && { id: c.id }),
        headId: c.headId,
        description: c.description.trim(),
        amount: Number(c.amount),
        details: Object.entries(c.details).flatMap(([fieldId, value]) => (value.trim() ? [{ fieldId: Number(fieldId), value: value.trim() }] : [])),
      })),
      rents: rents.map((r, i) => ({
        ...(r.id && { id: r.id }),
        fromMonth: months[i]!.from!,
        toMonth: months[i]!.to!,
        monthlyRent: Number(r.rent),
        inListedCity: r.listed,
        landlordName: r.name.trim(),
        landlordAddress: r.address.trim(),
        // (left empty: the saved PAN stays)
        ...(r.pan.trim() && { landlordPan: r.pan.trim().toUpperCase() }),
      })),
    })
  }
  return (
    <FormDrawer
      onClose={onClose}
      closed={saved}
      dirty={dirty && !saved}
      width={640}
      title={who}
      description={`What is claimed against income tax for ${taxYearLabel(year)}. It counts in the monthly tax from the next pay run.`}
      footer={<><DrawerCancel /><Button disabled={!valid || !dirty || pending} onClick={submit}>{pending ? 'Saving…' : 'Save and confirm'}</Button></>}
    >
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={pending} className="space-y-5">
          {!typed.length && !rentHead && <p className="text-sm text-muted-foreground">Nothing can be declared for this tax year yet - HR has not set up the claim heads.</p>}
          {typed.map((h) => {
            const lines = claims.filter((c) => c.headId === h.id)
            const total = lines.reduce((sum, c) => sum + (whole(c.amount) ? Number(c.amount) : 0), 0)
            return (
              <section key={h.id} className="space-y-2">
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <h3 className="flex items-center gap-1.5 text-sm font-medium">{h.name}{h.help && <InfoTip label={`About ${h.name}`}>{h.help}</InfoTip>}{h.newRegimeToo && <span className="text-xs font-normal text-muted-foreground">counts in both regimes</span>}</h3>
                    <p className="text-xs text-muted-foreground tabular-nums">{inr(total)}{h.yearlyLimit !== null && ` of at most ${inr(h.yearlyLimit)}`}</p>
                  </div>
                  {h.yearlyLimit !== null && total > h.yearlyLimit && <p className="text-xs text-warning-ink">Above the limit - only {inr(h.yearlyLimit)} counts.</p>}
                </div>
                {lines.map((c, i) => {
                  const problems = problemsOf(c)
                  return (
                    <div key={c.key} className="space-y-2 rounded-xl bg-surface-2/40 p-2">
                      <div className="grid grid-cols-[minmax(0,1fr)_8rem_auto] gap-1.5">
                        <Input aria-label={`${h.name} line ${i + 1}: what it is`} placeholder="What it is, e.g. LIC premium" className="h-8" maxLength={120} value={c.description} onChange={(e) => setClaim(c.key, { description: e.target.value })} />
                        <Input aria-label={`${h.name} line ${i + 1}: amount for the year`} placeholder="₹ for the year" className="h-8 tabular-nums" inputMode="numeric" value={c.amount} onChange={(e) => setClaim(c.key, { amount: e.target.value })} />
                        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${h.name} line ${i + 1}`} onClick={() => setClaims(claims.filter((x) => x.key !== c.key))}><X aria-hidden /></Button>
                      </div>
                      {/* the details its head asks for (the user, 2026-12-22) */}
                      {h.fields.length > 0 && (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {h.fields.map((f) => {
                            const id = `claim-${c.key}-${f.id}`
                            const value = c.details[f.id] ?? ''
                            const set = (v: string) => setClaim(c.key, { details: { ...c.details, [f.id]: v } })
                            // (an empty compulsory one says so only through the disabled Save - no red before typing)
                            const problem = value.trim() ? problems.get(f.id) : undefined
                            return (
                              <div key={f.id} className="min-w-0 space-y-1">
                                <Label htmlFor={id} className="text-xs">{f.label}{!f.required && <span className="font-normal text-muted-foreground"> (optional)</span>}</Label>
                                {f.type === 'CHOICE' ? (
                                  <NativeSelect id={id} className="w-full [&_select]:h-8" value={value} onChange={(e) => set(e.target.value)}>
                                    <NativeSelectOption value="">Choose</NativeSelectOption>
                                    {f.choices.map((choice) => <NativeSelectOption key={choice} value={choice}>{choice}</NativeSelectOption>)}
                                  </NativeSelect>
                                ) : f.type === 'DATE' || f.type === 'PAID_ON' ? (
                                  <Input id={id} type="date" className="h-8" {...(f.type === 'PAID_ON' && { min: toDateInput(year), max: toDateInput(yearEndOf(year)) })} value={value} onChange={(e) => set(e.target.value)} />
                                ) : (
                                  <Input id={id} className="h-8" maxLength={200} {...(f.type === 'NUMBER' && { inputMode: 'decimal' as const })} value={value} onChange={(e) => set(e.target.value)} />
                                )}
                                {problem && <p className="text-xs text-warning-ink">{problem}</p>}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
                <Button type="button" variant="secondary" size="sm" className="gap-1.5" onClick={() => add(claims, setClaims, (key) => ({ key, headId: h.id, description: '', amount: '', details: {} }))}><Plus className="size-3.5" aria-hidden />Add a line</Button>
              </section>
            )
          })}
          {rentHead && (
            <section className="space-y-2">
              <div>
                <h3 className="flex items-center gap-1.5 text-sm font-medium">{rentHead.name}{rentHead.help && <InfoTip label={`About ${rentHead.name}`}>{rentHead.help}</InfoTip>}</h3>
                <p className="text-xs text-muted-foreground">One row for each stretch of months with the same rent and house. The exempt part is worked out each month from the rent, the allowance paid and the salary.</p>
                {panNeeded && <p className="text-xs text-warning-ink">The rent of the year is above {inr(view.landlordPanAbove!)} - the landlord’s PAN is needed.</p>}
              </div>
              {rents.map((r, i) => (
                <div key={r.key} className="space-y-2 rounded-xl bg-surface-2/40 p-2.5">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                    <div className="space-y-1"><Label htmlFor={`rent-from-${r.key}`}>From</Label><Input id={`rent-from-${r.key}`} type="month" className="h-8" min={toMonthInput(year)} max={toMonthInput(lastMonth)} value={r.from} onChange={(e) => setRent(r.key, { from: e.target.value })} /></div>
                    <div className="space-y-1"><Label htmlFor={`rent-to-${r.key}`}>To</Label><Input id={`rent-to-${r.key}`} type="month" className="h-8" min={toMonthInput(year)} max={toMonthInput(lastMonth)} value={r.to} onChange={(e) => setRent(r.key, { to: e.target.value })} /></div>
                    <div className="space-y-1"><Label htmlFor={`rent-amount-${r.key}`}>Rent a month (₹)</Label><Input id={`rent-amount-${r.key}`} className="h-8 tabular-nums" inputMode="numeric" value={r.rent} onChange={(e) => setRent(r.key, { rent: e.target.value })} /></div>
                    <Button type="button" size="icon-sm" variant="ghost" className="self-end" aria-label={`Remove rent row ${i + 1}`} onClick={() => setRents(rents.filter((x) => x.key !== r.key))}><X aria-hidden /></Button>
                  </div>
                  <label className="flex items-center gap-2 text-sm"><Checkbox checked={r.listed} onCheckedChange={(value) => setRent(r.key, { listed: value === true })} />The house is in one of the listed cities</label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-1"><Label htmlFor={`rent-name-${r.key}`}>Landlord’s name</Label><Input id={`rent-name-${r.key}`} className="h-8" maxLength={120} value={r.name} onChange={(e) => setRent(r.key, { name: e.target.value })} /></div>
                    <div className="space-y-1">
                      <Label htmlFor={`rent-pan-${r.key}`}>Landlord’s PAN{panNeeded ? '' : ' (if any)'}</Label>
                      <Input id={`rent-pan-${r.key}`} className="h-8 uppercase placeholder:normal-case" maxLength={10} placeholder={r.savedPan ? `••••••${r.savedPan} saved - type to replace` : 'ABCDE1234F'} value={r.pan} onChange={(e) => setRent(r.key, { pan: e.target.value })} />
                    </div>
                  </div>
                  <div className="space-y-1"><Label htmlFor={`rent-address-${r.key}`}>Landlord’s address</Label><Textarea id={`rent-address-${r.key}`} rows={2} maxLength={500} value={r.address} onChange={(e) => setRent(r.key, { address: e.target.value })} /></div>
                </div>
              ))}
              {/* rent declared before the rule's figures exist would only hold the pay - so it waits for them */}
              {!view.ready.rent && <p className="text-xs text-warning-ink">House rent cannot be declared for this tax year yet - the house-rent figures have to be entered on Payroll › Statutory settings first.</p>}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="gap-1.5"
                disabled={rents.length >= 12 || !view.ready.rent}
                onClick={() => add(rents, setRents, (key) => ({ key, from: rents.length ? '' : toMonthInput(year), to: rents.length ? '' : toMonthInput(lastMonth), rent: '', listed: false, name: rents.at(-1)?.name ?? '', address: rents.at(-1)?.address ?? '', pan: '', savedPan: null }))}
              >
                <Plus className="size-3.5" aria-hidden />Add rent
              </Button>
            </section>
          )}
          {/* every save confirms the statement (the user, 2026-12-22) */}
          <label className="flex items-start gap-2 rounded-xl bg-gold-soft/60 p-3 text-sm">
            <Checkbox className="mt-0.5" checked={verified} onCheckedChange={(on) => setVerified(on === true)} />
            <span>{byHr ? VERIFY_BY_HR : VERIFY_BY_EMPLOYEE}</span>
          </label>
        </fieldset>
        <FormError error={error} />
      </form>
    </FormDrawer>
  )
}
