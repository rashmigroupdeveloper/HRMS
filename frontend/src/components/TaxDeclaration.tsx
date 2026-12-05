import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { FormError } from '@/components/FormError'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { client } from '@/lib/orpc'
import { formatMoney } from '@/lib/utils'
import { MONTH_YEAR, fromMonthInput, monthsIn, nextTaxYear, taxYearLabel, toMonthInput } from '@/pages/payroll/components/tax-labels'

// What an employee declares against income tax for a tax year (payroll stage 7, the tax year): lines with amounts under
// the claim heads HR set up, and the rent paid with the landlord's details. Shown read-only (the summary) and edited in a
// drawer - by the employee in self-service, or by HR for them (Payroll › Income tax).

type View = Awaited<ReturnType<typeof client.payroll.taxDeclarations.mine>>
export type DeclarationView = Pick<View, 'taxYearFrom' | 'heads' | 'claims' | 'rents' | 'landlordPanAbove' | 'ready'>
export type DeclarationInput = Parameters<typeof client.payroll.taxDeclarations.saveMine>[0]

const inr = (amount: number) => formatMoney(amount, 'INR')
const whole = (text: string) => /^\d+$/.test(text.trim()) && Number(text) > 0
const PAN = /^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/

// --- Read-only ---

export function TaxDeclarationSummary({ view }: { view: DeclarationView }) {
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
              <p className="font-medium">{h.name}{h.newRegimeToo && <span className="ml-1.5 text-xs font-normal text-muted-foreground">both regimes</span>}</p>
              <p className="text-xs text-muted-foreground tabular-nums">{lines.length ? inr(total) : 'Nothing declared'}{h.yearlyLimit !== null && ` · counts up to ${inr(h.yearlyLimit)}`}</p>
            </div>
            {lines.length > 0 && (
              <ul className="divide-y rounded-xl bg-surface-2/40 px-3">
                {lines.map((c) => <li key={c.id} className="flex items-baseline justify-between gap-3 py-1.5"><span className="min-w-0 break-words">{c.description}</span><span className="shrink-0 tabular-nums">{inr(c.amount)}</span></li>)}
              </ul>
            )}
          </div>
        )
      })}
      {rentHead && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="font-medium">{rentHead.name}</p>
            {!view.rents.length && <p className="text-xs text-muted-foreground">Nothing declared</p>}
          </div>
          {view.rents.length > 0 && (
            <ul className="divide-y rounded-xl bg-surface-2/40 px-3">
              {view.rents.map((r) => (
                <li key={r.id} className="space-y-0.5 py-1.5">
                  <p className="flex items-baseline justify-between gap-3"><span>{MONTH_YEAR.format(r.fromMonth)} – {MONTH_YEAR.format(r.toMonth)}{r.inListedCity && ' · listed city'}</span><span className="shrink-0 tabular-nums">{inr(r.monthlyRent)} a month</span></p>
                  <p className="text-xs break-words text-muted-foreground">{r.landlordName}, {r.landlordAddress}{r.landlordPanLast4 && ` · PAN ••••••${r.landlordPanLast4}`}</p>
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

type ClaimRow = { key: number; id?: number; headId: number; description: string; amount: string }
type RentRow = { key: number; id?: number; from: string; to: string; rent: string; listed: boolean; name: string; address: string; pan: string; savedPan: string | null }

export function TaxDeclarationDrawer({
  view,
  who,
  pending,
  saved,
  error,
  onSave,
  onClose,
}: {
  view: DeclarationView
  // whose it is, for the title ("My declaration" / an employee's name)
  who: string
  pending: boolean
  saved: boolean
  error: unknown
  onSave: (input: DeclarationInput) => void
  onClose: () => void
}) {
  const year = view.taxYearFrom
  const lastMonth = new Date(Date.UTC(year.getUTCFullYear() + 1, 2, 1))
  const [claims, setClaims] = useState<ClaimRow[]>(() => view.claims.map((c, i) => ({ key: i, id: c.id, headId: c.headId, description: c.description, amount: String(c.amount) })))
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
  const claimsValid = claims.every((c) => c.description.trim().length >= 2 && whole(c.amount))
  const rentsValid = monthsValid && rents.every((r) => whole(r.rent) && r.name.trim().length >= 2 && r.address.trim().length >= 5 && (r.pan.trim() === '' || PAN.test(r.pan.trim())) && (!panNeeded || hasPan(r)))
  const dirty = JSON.stringify({ claims, rents }) !== initial
  const valid = claimsValid && rentsValid
  const submit = () => {
    if (!valid || pending) return
    onSave({
      taxYearFrom: year,
      claims: claims.map((c) => ({ ...(c.id && { id: c.id }), headId: c.headId, description: c.description.trim(), amount: Number(c.amount) })),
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
      footer={<><DrawerCancel /><Button disabled={!valid || !dirty || pending} onClick={submit}>{pending ? 'Saving…' : 'Save'}</Button></>}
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
                    <h3 className="text-sm font-medium">{h.name}{h.newRegimeToo && <span className="ml-1.5 text-xs font-normal text-muted-foreground">counts in both regimes</span>}</h3>
                    <p className="text-xs text-muted-foreground tabular-nums">{inr(total)}{h.yearlyLimit !== null && ` of at most ${inr(h.yearlyLimit)}`}</p>
                  </div>
                  {h.help && <p className="text-xs break-words text-muted-foreground">{h.help}</p>}
                  {h.yearlyLimit !== null && total > h.yearlyLimit && <p className="text-xs text-warning-ink">Above the limit - only {inr(h.yearlyLimit)} counts.</p>}
                </div>
                {lines.map((c, i) => (
                  <div key={c.key} className="grid grid-cols-[minmax(0,1fr)_8rem_auto] gap-1.5 rounded-xl bg-surface-2/40 p-2">
                    <Input aria-label={`${h.name} line ${i + 1}: what it is`} placeholder="What it is, e.g. LIC premium" className="h-8" maxLength={120} value={c.description} onChange={(e) => setClaim(c.key, { description: e.target.value })} />
                    <Input aria-label={`${h.name} line ${i + 1}: amount for the year`} placeholder="₹ for the year" className="h-8 tabular-nums" inputMode="numeric" value={c.amount} onChange={(e) => setClaim(c.key, { amount: e.target.value })} />
                    <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${h.name} line ${i + 1}`} onClick={() => setClaims(claims.filter((x) => x.key !== c.key))}><X aria-hidden /></Button>
                  </div>
                ))}
                <Button type="button" variant="secondary" size="sm" className="gap-1.5" onClick={() => add(claims, setClaims, (key) => ({ key, headId: h.id, description: '', amount: '' }))}><Plus className="size-3.5" aria-hidden />Add a line</Button>
              </section>
            )
          })}
          {rentHead && (
            <section className="space-y-2">
              <div>
                <h3 className="text-sm font-medium">{rentHead.name}</h3>
                {rentHead.help && <p className="text-xs break-words text-muted-foreground">{rentHead.help}</p>}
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
        </fieldset>
        <FormError error={error} />
      </form>
    </FormDrawer>
  )
}
