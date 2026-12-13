import { useState } from 'react'
import type { TaxSheets } from '@/components/TaxSheet'
import { formatMoney } from '@/lib/utils'
import { MONTH_KIND, MONTH_SHORT, MONTH_YEAR, REGIME_NAME, SHEET_ESTIMATE, SHEET_FINAL, type Regime } from '@/pages/payroll/components/tax-labels'

const money = (value: number) => formatMoney(value, 'INR')

export function TaxYearOverview({ sheets, regime }: { sheets: TaxSheets | null | undefined; regime: Regime }) {
  const [picked, setPicked] = useState<number | null>(null)
  const own = sheets?.[regime]
  const sheet = own?.sheet
  if (!sheet) return (
    <div className="tax-total" role="status">
      <p>{REGIME_NAME[regime]}</p>
      <h3>Calculation unavailable</h3>
      <p>{own?.problem || 'Payroll has not provided a tax calculation for this year yet.'}</p>
    </div>
  )

  const months = sheet.months
  const selected = months.find(m => m.month.getTime() === picked) ?? months.find(m => m.kind === 'THIS') ??
    months.filter(m => m.kind === 'PAID').at(-1) ?? months[0]
  // An off-cycle payment can have recorded TDS even while regular pay is estimated.
  const estimate = (m: typeof months[number]) =>
    sheet.monthsLeft && (m.kind === 'THIS' || m.kind === 'ESTIMATE') ? sheet.monthly : null
  const peak = Math.max(1, ...months.flatMap(m => [m.tds ?? 0, estimate(m) ?? 0]))
  const height = (value: number) => value > 0 ? Math.max(3, value / peak * 100) + '%' : '0%'
  const detail = (m: typeof months[number]) => {
    const next = estimate(m)
    const amounts = [
      m.tds !== null ? `deducted ${money(m.tds)}` : null,
      next !== null ? `${m.kind === 'THIS' ? 'next estimate' : 'estimate'} ${money(next)}` : null,
    ].filter(Boolean)
    return `${MONTH_YEAR.format(m.month)} · ${amounts.join(' · ') || MONTH_KIND[m.kind]}`
  }

  return (
    <div className="tax-top">
      <section className="tax-total">
        <p>{REGIME_NAME[regime]} · {sheet.monthsLeft ? 'Estimated annual tax' : 'Annual tax'}</p>
        <h3>{money(sheet.yearTax)}</h3>
        <dl>
          <div><dt>Deducted</dt><dd>{money(sheet.deducted)}</dd></div>
          <div><dt>Remaining</dt><dd>{money(sheet.remaining)}</dd></div>
        </dl>
        <p>{sheet.monthsLeft ? `${money(sheet.monthly)} estimated per month · ${sheet.monthsLeft} ${sheet.monthsLeft === 1 ? 'month' : 'months'} left` : SHEET_FINAL}</p>
      </section>
      {selected && (
        <section className="tax-calendar surface-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3>Monthly TDS</h3>
            <p aria-live="polite" className="text-sm tabular-nums">{detail(selected)}</p>
          </div>
          <div className="tax-months" role="group" aria-label="Monthly tax deductions">
            {months.map(m => {
              const next = estimate(m)
              return (
                <button type="button" key={m.month.getTime()} aria-label={detail(m)} title={detail(m)}
                  data-kind={m.kind} aria-pressed={m === selected} onClick={() => setPicked(m.month.getTime())}>
                  <span aria-hidden>
                    {m.tds !== null && <i data-recorded style={{ height: height(m.tds) }} />}
                    {next !== null && <i style={{ height: height(next) }} />}
                  </span>
                  {MONTH_SHORT.format(m.month)}
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
            <span className="flex items-center gap-2"><i className="size-2.5 rounded-full bg-foreground" />Deducted</span>
            <span className="flex items-center gap-2"><i className="size-2.5 rounded-full bg-gold" />Estimated</span>
          </div>
          {sheet.monthsLeft > 0 && <p className="text-xs text-muted-foreground">{SHEET_ESTIMATE}</p>}
        </section>
      )}
    </div>
  )
}
