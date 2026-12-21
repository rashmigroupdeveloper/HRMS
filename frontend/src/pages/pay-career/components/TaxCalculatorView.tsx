import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Calculator, RotateCcw } from 'lucide-react'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { SegmentedControl } from '@/components/SegmentedControl'
import { TaxCalculatorSkeleton } from '@/components/skeletons/pay-career/TaxCalculatorSkeleton'
import { TaxSheet } from '@/components/TaxSheet'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { client, orpc } from '@/lib/orpc'
import { cn, formatMoney, todayDay } from '@/lib/utils'
import { REGIME_NAME, nextTaxYear, taxYearLabel, taxYearOf, type Regime } from '@/pages/payroll/components/tax-labels'
import {
  CALC_AUTO,
  CALC_BREAKUP,
  CALC_BREAKUP_COLUMNS,
  CALC_CLAIMS,
  CALC_CLAIMS_INFO,
  CALC_CTC,
  CALC_DEDUCTION,
  CALC_INFO,
  CALC_INPUTS,
  CALC_LOWER,
  CALC_METRO,
  CALC_NO_RENT_RULE,
  CALC_RENT,
  CALC_RESET,
  CALC_ROWS,
  CALC_SHEET,
  CALC_STRUCTURE,
  CALC_TAKE_HOME,
  CALC_TAKE_HOME_INFO,
  CALC_TITLE,
} from './tax-calculator-labels'

// Pay & career › Tax calculator (self-service, the user 2026-12-21): a what-if on one's own facts - a yearly CTC split by
// a salary structure and the claims one would make, worked out by the pay run's own tax rule for a whole tax year in both
// regimes (payroll.taxDeclarations.calculate). Opens with one's own CTC, structure and declaration; nothing is saved.

type Result = Awaited<ReturnType<typeof client.payroll.taxDeclarations.calculate>>
type Inputs = Result['inputs']
type Form = { ctc: string; structureId: string; rent: string; metro: boolean; claims: Record<number, string> }
const REGIMES: Regime[] = ['NEW', 'OLD']
const inr = (amount: number) => formatMoney(amount, 'INR')
const rupee = (amount: number) => inr(Math.round(amount))
// a whole-rupee field: digits only (commas and spaces typed are dropped); empty = nothing
const digits = (text: string) => text.replace(/[^\d]/g, '')
const asNumber = (text: string) => (text === '' ? null : Number(text))

export function TaxCalculatorView() {
  const current = taxYearOf(todayDay())
  const [which, setWhich] = useState<'current' | 'next'>('current')
  const taxYearFrom = which === 'current' ? current : nextTaxYear(current)
  return (
    <section className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 className="flex items-center gap-1.5 text-2xl tracking-tight">
          {CALC_TITLE}
          <InfoTip label="How the calculator works">{CALC_INFO}</InfoTip>
        </h2>
        <SegmentedControl
          label="Tax year"
          tone="hero"
          value={which}
          onChange={setWhich}
          options={[{ value: 'current', label: taxYearLabel(current) }, { value: 'next', label: taxYearLabel(nextTaxYear(current)) }]}
        />
      </div>
      {/* a new tax year starts again from one's own figures of that year */}
      <CalculatorForm key={which} taxYearFrom={taxYearFrom} />
    </section>
  )
}

function CalculatorForm({ taxYearFrom }: { taxYearFrom: Date }) {
  // one's own figures: the answer to the bare tax year (also what "Start again from mine" brings back)
  const ownQuery = useQuery(orpc.payroll.taxDeclarations.calculate.queryOptions({ input: { taxYearFrom } }))
  const ownForm = useMemo(() => (ownQuery.data ? formOf(ownQuery.data.inputs) : null), [ownQuery.data])
  // what is typed, as text (null = nothing typed: one's own figures)
  const [edited, setEdited] = useState<Form | null>(null)
  // worked out only on Calculate (the user, 2026-12-21: never while typing) - the last answer stays on screen until the
  // next one, and a refusal (a CTC too low for the structure) is shown above it, never in place of the form
  const [result, setResult] = useState<Result | null>(null)
  const calc = useMutation({ ...orpc.payroll.taxDeclarations.calculate.mutationOptions(), onSuccess: setResult })
  const structures = useQuery(orpc.organization.salaryStructures.list.queryOptions())
  const form = edited ?? ownForm
  const data = result ?? ownQuery.data

  if (!form || !data) return ownQuery.error ? <FormError error={ownQuery.error} /> : <TaxCalculatorSkeleton label="Working out your tax" />
  const calculate = () => {
    const ctc = asNumber(form.ctc)
    const rent = asNumber(form.rent)
    if (!ctc || !form.structureId) return
    calc.mutate({
      taxYearFrom,
      annualCtc: ctc,
      structureId: Number(form.structureId),
      claims: Object.entries(form.claims).flatMap(([headId, amount]) => (asNumber(amount) ? [{ headId: Number(headId), amount: Number(amount) }] : [])),
      rent: rent ? { monthlyRent: rent, inListedCity: form.metro } : null,
    })
  }
  const set = (part: Partial<Form>) => setEdited({ ...form, ...part })
  const amountHeads = data.heads.filter((h) => h.kind === 'AMOUNT')
  const autoHeads = data.heads.filter((h) => h.kind === 'PAYROLL_ONLY')
  const rentHead = data.heads.some((h) => h.kind === 'HOUSE_RENT')
  const regimes = data.regimes
  const [a, b] = [regimes?.NEW.sheet, regimes?.OLD.sheet]
  const lower: Regime = a && b && b.yearTax < a.yearTax ? 'OLD' : 'NEW'
  const mine = JSON.stringify(form) === JSON.stringify(ownForm)
  // the figures on screen differ from those the answer is for
  const changed = !same(form, formOf(data.inputs))

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,23rem)_minmax(0,1fr)]">
      {/* --- the figures --- */}
      <form noValidate onSubmit={(e) => { e.preventDefault(); calculate() }} className="surface-card p-4 shadow-card sm:p-5 space-y-4 lg:sticky lg:top-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-lg tracking-tight">{CALC_INPUTS}</h3>
          {!mine && (
            <Button type="button" variant="ghost" size="sm" className="gap-1.5 rounded-full" onClick={() => { setEdited(null); setResult(null); calc.reset() }}>
              <RotateCcw aria-hidden className="size-3.5" />
              {CALC_RESET}
            </Button>
          )}
        </div>
        <label className="block space-y-1.5">
          <span className="text-xs text-muted-foreground">{CALC_CTC}</span>
          <Input inputMode="numeric" value={form.ctc ? Number(form.ctc).toLocaleString('en-IN') : ''} onChange={(e) => set({ ctc: digits(e.target.value).slice(0, 10) })} placeholder="15,00,000" className="tabular-nums" />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs text-muted-foreground">{CALC_STRUCTURE}</span>
          <NativeSelect className="w-full [&_select]:w-full" value={form.structureId} onChange={(e) => set({ structureId: e.target.value })}>
            {!form.structureId && <NativeSelectOption value="">Choose a structure</NativeSelectOption>}
            {structures.data?.map((s) => (
              <NativeSelectOption key={s.id} value={String(s.id)}>
                {s.name}{s.id === data.own.structureId ? ' (mine)' : ''}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        {rentHead && (
          <div className="space-y-1.5">
            <label className="block space-y-1.5">
              <span className="text-xs text-muted-foreground">{CALC_RENT}</span>
              <Input inputMode="numeric" value={form.rent ? Number(form.rent).toLocaleString('en-IN') : ''} onChange={(e) => set({ rent: digits(e.target.value).slice(0, 9) })} placeholder="0" className="tabular-nums" />
            </label>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox checked={form.metro} onCheckedChange={(on) => set({ metro: on === true })} />
              {CALC_METRO}
            </label>
            {form.rent && data.breakup && !data.rentCounted && <p className="text-xs text-warning-ink">{CALC_NO_RENT_RULE}</p>}
          </div>
        )}
        {amountHeads.length > 0 && (
          <div className="space-y-2">
            <h4 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              {CALC_CLAIMS}
              <InfoTip label="About the claims">{CALC_CLAIMS_INFO}</InfoTip>
            </h4>
            {amountHeads.map((h) => (
              <label key={h.id} className="grid grid-cols-[minmax(0,1fr)_6.5rem] items-center gap-2">
                <span className="min-w-0 text-xs break-words">
                  {h.name}
                  <span className="block text-muted-foreground">
                    {h.yearlyLimit !== null ? `up to ${inr(h.yearlyLimit)}` : 'no limit'}
                    {h.newRegimeToo ? ' · both regimes' : ''}
                  </span>
                </span>
                <Input
                  aria-label={h.name}
                  inputMode="numeric"
                  value={form.claims[h.id] ? Number(form.claims[h.id]).toLocaleString('en-IN') : ''}
                  onChange={(e) => set({ claims: { ...form.claims, [h.id]: digits(e.target.value).slice(0, 9) } })}
                  placeholder="0"
                  className="h-8 text-right tabular-nums"
                />
              </label>
            ))}
          </div>
        )}
        {autoHeads.length > 0 && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {CALC_AUTO}
            <InfoTip label="Claims counted by themselves">{autoHeads.map((h) => h.name).join(' · ')}</InfoTip>
          </p>
        )}
        <div className="flex items-center justify-between gap-3 border-t pt-3">
          <p className="text-xs text-muted-foreground">{changed ? 'Changed - press Calculate' : ''}</p>
          <Button type="submit" className="rounded-full" disabled={!form.ctc || !form.structureId || calc.isPending}>
            <Calculator aria-hidden className="size-4" />
            {calc.isPending ? 'Calculating…' : 'Calculate'}
          </Button>
        </div>
      </form>

      {/* --- the answer --- */}
      <div className="min-w-0 space-y-4">
        <FormError error={calc.error} />
        <div className={cn('space-y-4 transition-opacity', (changed || calc.isPending) && 'opacity-60')}>
        {!data.breakup || !regimes ? (
          <p className="surface-card p-4 shadow-card sm:p-5 text-sm text-muted-foreground">{!form.ctc ? 'Type a CTC to work out the tax.' : 'Choose a salary structure to split the CTC.'}</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {REGIMES.map((r) => {
                const result = regimes[r]
                return (
                  <section key={r} className="surface-card p-4 shadow-card sm:p-5 space-y-2">
                    <div className="flex h-6 items-center justify-between gap-2">
                      <h3 className="text-sm text-muted-foreground">{REGIME_NAME[r]}</h3>
                      {r === lower && a && b && a.yearTax !== b.yearTax && <Pill tone="gold">{CALC_LOWER}</Pill>}
                    </div>
                    {result.sheet && result.monthly && result.yearly ? (
                      <>
                        <p className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums"><span className="text-3xl tracking-tight">{rupee(result.monthly.takeHome)}</span><span className="text-xs text-muted-foreground">take-home a month</span></p>
                        <dl className="grid grid-cols-2 gap-2 border-t pt-2 text-xs tabular-nums">
                          <div><dt className="text-muted-foreground">Tax for the year</dt><dd className="text-sm font-medium">{rupee(result.sheet.yearTax)}</dd></div>
                          <div><dt className="text-muted-foreground">TDS a month</dt><dd className="text-sm font-medium">{rupee(result.sheet.monthly)}</dd></div>
                          <div><dt className="text-muted-foreground">Take-home a year</dt><dd className="text-sm font-medium">{rupee(result.yearly.takeHome)}</dd></div>
                          <div><dt className="text-muted-foreground">Taxable income</dt><dd className="text-sm font-medium">{rupee(result.sheet.taxableIncome)}</dd></div>
                        </dl>
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground">{result.problem}</p>
                    )}
                  </section>
                )
              })}
            </div>

            <section className="surface-card p-4 shadow-card sm:p-5 space-y-2">
              <h3 className="text-lg tracking-tight">{CALC_BREAKUP}{data.breakup.structure && <span className="ml-2 text-xs text-muted-foreground">{data.breakup.structure.name}</span>}</h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px] text-sm tabular-nums">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      {CALC_BREAKUP_COLUMNS.map((c, i) => <th key={c} className={cn('py-1.5 pr-2 font-medium', i > 0 && 'text-right')}>{c}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {data.breakup.lines.filter((l) => l.kind === 'EARNING').map((l) => (
                      <tr key={l.salaryComponentId} className="border-t">
                        <th scope="row" className="py-1.5 pr-2 text-left font-normal">{l.name}</th>
                        <td className="py-1.5 pr-2 text-right">{inr(l.monthlyAmount)}</td>
                        <td className="py-1.5 pr-2 text-right">{inr(l.monthlyAmount * 12)}</td>
                        <td className="py-1.5 text-right">{l.taxable ? 'Yes' : 'No'}</td>
                      </tr>
                    ))}
                    <tr className="border-t font-medium">
                      <th scope="row" className="py-1.5 pr-2 text-left">{CALC_ROWS.gross}</th>
                      <td className="py-1.5 pr-2 text-right">{inr(data.breakup.gross)}</td>
                      <td className="py-1.5 pr-2 text-right">{inr(data.breakup.gross * 12)}</td>
                      <td />
                    </tr>
                    {data.breakup.lines.filter((l) => l.kind !== 'EARNING').map((l) => (
                      <tr key={l.salaryComponentId} className="border-t text-muted-foreground">
                        <th scope="row" className="py-1.5 pr-2 text-left font-normal">{l.name}</th>
                        <td className="py-1.5 pr-2 text-right">{inr(l.monthlyAmount)}</td>
                        <td className="py-1.5 pr-2 text-right">{inr(l.monthlyAmount * 12)}</td>
                        <td className="py-1.5 text-right">No</td>
                      </tr>
                    ))}
                    <tr className="border-t font-medium">
                      <th scope="row" className="py-1.5 pr-2 text-left">CTC</th>
                      <td className="py-1.5 pr-2 text-right">{inr(data.breakup.monthlyCtc)}</td>
                      <td className="py-1.5 pr-2 text-right">{inr(data.inputs.annualCtc ?? 0)}</td>
                      <td />
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <TakeHome regimes={regimes} />

            <section className="surface-card p-4 shadow-card sm:p-5 space-y-3">
              <h3 className="text-lg tracking-tight">{CALC_SHEET}</h3>
              <TaxSheet sheets={{ NEW: regimes.NEW.sheet ? { sheet: regimes.NEW.sheet, problem: null } : { sheet: null, problem: regimes.NEW.problem ?? '' }, OLD: regimes.OLD.sheet ? { sheet: regimes.OLD.sheet, problem: null } : { sheet: null, problem: regimes.OLD.problem ?? '' } }} regime={lower} mark={CALC_LOWER} whatIf />
            </section>
          </>
        )}
        </div>
      </div>
    </div>
  )
}

// the same figures, whatever the order of the claims and with empty claims left out
const same = (x: Form, y: Form) => {
  const claims = (f: Form) => Object.entries(f.claims).filter(([, v]) => v !== '' && v !== '0').sort(([p], [q]) => Number(p) - Number(q))
  return x.ctc === y.ctc && x.structureId === y.structureId && (x.rent || '0') === (y.rent || '0') && (!x.rent || x.rent === '0' || x.metro === y.metro) && JSON.stringify(claims(x)) === JSON.stringify(claims(y))
}

const formOf = (inputs: Inputs): Form => ({
  ctc: inputs.annualCtc === null ? '' : String(inputs.annualCtc),
  structureId: inputs.structureId === null ? '' : String(inputs.structureId),
  rent: inputs.rent ? String(inputs.rent.monthlyRent) : '',
  metro: inputs.rent?.inListedCity ?? false,
  claims: Object.fromEntries(inputs.claims.map((c) => [c.headId, String(c.amount)])),
})

// Gross to take-home for both regimes, a month (April) and the year
function TakeHome({ regimes }: { regimes: NonNullable<Result['regimes']> }) {
  const shown = REGIMES.filter((r) => regimes[r].monthly)
  if (!shown.length) return null
  const roles = [...new Set(shown.flatMap((r) => regimes[r].yearly!.deductions.map((d) => d.role)))]
  const cell = (amount: number, minus = false) => (minus && amount ? `−\u00a0${rupee(amount)}` : rupee(amount))
  return (
    <section className="surface-card p-4 shadow-card sm:p-5 space-y-2">
      <h3 className="flex items-center gap-1.5 text-lg tracking-tight">
        {CALC_TAKE_HOME}
        <InfoTip label="About these figures">{CALC_TAKE_HOME_INFO}</InfoTip>
      </h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm tabular-nums">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th />
              {shown.map((r) => <th key={r} colSpan={2} className="px-2 pt-1 text-right font-medium">{REGIME_NAME[r]}</th>)}
            </tr>
            <tr className="text-xs text-muted-foreground">
              <th className="py-1 pr-2 text-left font-medium">Per</th>
              {shown.flatMap((r) => [<th key={`${r}m`} className="px-2 py-1 text-right font-medium">Month</th>, <th key={`${r}y`} className="px-2 py-1 text-right font-medium">Year</th>])}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t">
              <th scope="row" className="py-1.5 pr-2 text-left font-normal">{CALC_ROWS.gross}</th>
              {shown.flatMap((r) => [<td key={`${r}m`} className="px-2 py-1.5 text-right">{cell(regimes[r].monthly!.gross)}</td>, <td key={`${r}y`} className="px-2 py-1.5 text-right">{cell(regimes[r].yearly!.gross)}</td>])}
            </tr>
            {roles.map((role) => (
              <tr key={role} className="border-t">
                <th scope="row" className="py-1.5 pr-2 text-left font-normal">{CALC_DEDUCTION[role] ?? role}</th>
                {shown.flatMap((r) => [
                  <td key={`${r}m`} className="px-2 py-1.5 text-right">{cell(regimes[r].monthly!.deductions.find((d) => d.role === role)?.amount ?? 0, true)}</td>,
                  <td key={`${r}y`} className="px-2 py-1.5 text-right">{cell(regimes[r].yearly!.deductions.find((d) => d.role === role)?.amount ?? 0, true)}</td>,
                ])}
              </tr>
            ))}
            <tr className="border-t">
              <th scope="row" className="py-1.5 pr-2 text-left font-normal">{CALC_ROWS.tds}</th>
              {shown.flatMap((r) => [<td key={`${r}m`} className="px-2 py-1.5 text-right">{cell(regimes[r].monthly!.tds, true)}</td>, <td key={`${r}y`} className="px-2 py-1.5 text-right">{cell(regimes[r].yearly!.tax, true)}</td>])}
            </tr>
            <tr className="border-t font-medium">
              <th scope="row" className="py-1.5 pr-2 text-left">{CALC_ROWS.takeHome}</th>
              {shown.flatMap((r) => [<td key={`${r}m`} className="px-2 py-1.5 text-right">{cell(regimes[r].monthly!.takeHome)}</td>, <td key={`${r}y`} className="px-2 py-1.5 text-right">{cell(regimes[r].yearly!.takeHome)}</td>])}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}
