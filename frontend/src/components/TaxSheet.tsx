import { Pill } from '@/components/Pill'
import type { client } from '@/lib/orpc'
import { cn, formatMoney } from '@/lib/utils'
import { MONTH_KIND, MONTH_SHORT, MONTH_YEAR, REGIME_NAME, SHEET_ESTIMATE, SHEET_FINAL, SHEET_ROWS, type Regime } from '@/pages/payroll/components/tax-labels'

// How the year's income tax is worked out, for both regimes side by side (payroll stage 7, the tax year): the same figures
// the pay run uses - income, standard deduction, each claim head as it counts, the tax, what was deducted and what each
// coming month takes. Used on one's own Pay & career › Income tax and in HR's Payroll › Income tax (Salary View).

export type TaxSheets = NonNullable<Awaited<ReturnType<typeof client.payroll.taxDeclarations.mine>>['sheets']>
type Sheet = NonNullable<TaxSheets[Regime]['sheet']>

const inr = (amount: number) => formatMoney(amount, 'INR')
const REGIMES: Regime[] = ['NEW', 'OLD']

// `mark`: the words under the highlighted regime's heading ("in force"; the tax calculator marks the lower tax); `whatIf`:
// the tax calculator's whole year at one salary - nothing deducted yet, so its "deducted" and "still to deduct" rows go
// and the month row reads "each month"
export function TaxSheet({ sheets, regime, separateCalendar = false, mark = 'in force', whatIf = false }: { sheets: TaxSheets; regime: Regime; separateCalendar?: boolean; mark?: string; whatIf?: boolean }) {
  const own = sheets[regime].sheet
  // every head that counts in either regime, in the order the settings list them
  const heads = [...new Map(REGIMES.flatMap((r) => sheets[r].sheet?.heads ?? []).map((h) => [h.headId, h])).values()]
  const rows: { key: string; label: string; hint?: string; value: (s: Sheet) => string; strong?: boolean }[] = [
    { key: 'income', label: SHEET_ROWS.income, value: (s) => inr(s.income) },
    { key: 'standard', label: SHEET_ROWS.standardDeduction, value: (s) => `−\u00a0${inr(s.standardDeduction)}` },
    ...heads.map((h) => ({
      key: `head-${h.headId}`,
      label: h.name,
      ...(h.limit !== null && { hint: `up to ${inr(h.limit)}` }),
      value: (s: Sheet) => {
        const mine = s.heads.find((x) => x.headId === h.headId)
        return mine ? `−\u00a0${inr(mine.counted)}` : 'not counted'
      },
    })),
    { key: 'taxable', label: SHEET_ROWS.taxableIncome, value: (s) => inr(s.taxableIncome), strong: true },
    { key: 'slabs', label: SHEET_ROWS.slabTax, value: (s) => inr(s.slabTax) },
    { key: 'rebate', label: SHEET_ROWS.rebate, value: (s) => (s.rebate ? `−\u00a0${inr(s.rebate)}` : inr(0)) },
    { key: 'cess', label: SHEET_ROWS.cess, value: (s) => inr(s.cess) },
    { key: 'year', label: SHEET_ROWS.yearTax, value: (s) => inr(s.yearTax), strong: true },
    ...(whatIf
      ? []
      : [
          { key: 'deducted', label: SHEET_ROWS.deducted, value: (s: Sheet) => inr(s.deducted) },
          { key: 'remaining', label: SHEET_ROWS.remaining, value: (s: Sheet) => inr(s.remaining) },
        ]),
    { key: 'monthly', label: whatIf ? SHEET_ROWS.eachMonth : SHEET_ROWS.monthly, value: (s) => (s.monthsLeft ? `${inr(s.monthly)} × ${s.monthsLeft} ${s.monthsLeft === 1 ? 'month' : 'months'}` : '—'), strong: true },
  ]
  const [a, b] = [sheets.NEW.sheet, sheets.OLD.sheet]
  const lower = a && b && a.yearTax !== b.yearTax ? (a.yearTax < b.yearTax ? 'NEW' : 'OLD') : null
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[300px] table-fixed text-sm">
          <thead>
            <tr className="h-11 text-left text-xs text-muted-foreground">
              <th className="w-[44%] py-1.5 pr-2 font-medium">For the tax year</th>
              {REGIMES.map((r) => (
                <th key={r} className={cn('w-[28%] rounded-t-lg px-2 py-1.5 text-right font-medium', r === regime && 'bg-gold-soft text-foreground')}>
                  {REGIME_NAME[r]}
                  {r === regime && <span className="block text-[11px] font-normal">{mark}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {REGIMES.every((r) => !sheets[r].sheet) ? (
              <tr><td colSpan={3} className="py-3 text-muted-foreground">{sheets[regime].problem}</td></tr>
            ) : (
              rows.map((row) => (
                <tr key={row.key} className={cn('border-t', row.strong && 'font-medium')}>
                  <th scope="row" className="py-1.5 pr-2 text-left font-normal break-words">{row.label}{row.hint && <span className="ml-1.5 text-xs text-muted-foreground">{row.hint}</span>}</th>
                  {REGIMES.map((r) => {
                    const sheet = sheets[r].sheet
                    return <td key={r} className={cn('px-2 py-1.5 text-right', r === regime && 'bg-gold-soft/60', !sheet && 'text-xs text-muted-foreground')}>{sheet ? row.value(sheet) : row.key === 'income' ? sheets[r].problem : ''}</td>
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {lower && a && b && (
        <p className="text-sm">
          {whatIf ? 'With these figures, the' : 'With what is declared, the'} <span className="font-medium">{REGIME_NAME[lower].toLowerCase()}</span> gives {inr(Math.abs(a.yearTax - b.yearTax))} less tax for the year.
        </p>
      )}
      {own && (
        <>
          {!separateCalendar && !whatIf && <ul aria-label="The months of the tax year" className="flex flex-wrap gap-1.5">
            {own.months.map((m) => (
              <li key={m.month.getTime()}>
                <Pill tone={m.kind === 'PAID' ? 'positive' : m.kind === 'THIS' ? 'gold' : 'neutral'} className="py-0.5">
                  <span title={`${MONTH_YEAR.format(m.month)}: ${MONTH_KIND[m.kind]}`}>{MONTH_SHORT.format(m.month)}{m.kind === 'PAID' && m.tds !== null ? ` ${inr(m.tds)}` : m.kind === 'THIS' ? ' next' : m.kind === 'OPENING' ? ' earlier' : m.kind === 'NONE' ? ' –' : ''}</span>
                </Pill>
              </li>
            ))}
          </ul>}
          {!separateCalendar && !whatIf && <p className="text-xs text-muted-foreground">{own.monthsLeft ? SHEET_ESTIMATE : SHEET_FINAL} Green months show the tax deducted in them.</p>}
          {own.noPanMinApplied && <p className="text-xs text-warning-ink">Missing-PAN minimum TDS rate (s.206AA) applied because no PAN is recorded on file.</p>}
        </>
      )}
    </div>
  )
}
