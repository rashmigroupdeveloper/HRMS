import { Wallet } from 'lucide-react'
import type { client } from '@/lib/orpc'
import { cn, formatDate, formatMoney, sumMoney } from '@/lib/utils'
import { InrEquivalent } from './InrEquivalent'
import { Chip, InfoCard } from './ProfileCards'
import { WageRuleNote } from './WageRuleNote'

type EmployeeProfile = Awaited<ReturnType<typeof client.employees.getByCode>>

// The salary in effect: the CTC figures as tiles, then the monthly breakup (earnings, then employer contributions) -
// shared by the profile and the Pay & career page (2026-11-21). `tiles={false}`: the breakup only, its day in the card's
// header (the Pay & career page shows the CTC in its own header)
// `wageRule`: under the breakup, the Labour Codes' wage rule note (B1 - the profile's Salary tab, for HR)
export function SalaryCard({ s, tiles: showTiles = true, wageRule = false }: { s: NonNullable<EmployeeProfile['salary']>; tiles?: boolean; wageRule?: boolean }) {
  const money = (amount: number) => formatMoney(amount, s.currency)
  const earnings = s.lines.filter((l) => l.salaryComponent.kind === 'EARNING')
  const employer = s.lines.filter((l) => l.salaryComponent.kind === 'EMPLOYER_CONTRIBUTION')
  const gross = sumMoney(earnings.map((l) => l.monthlyAmount))
  const total = sumMoney(s.lines.map((l) => l.monthlyAmount))
  const tiles: [string, string, boolean?][] = [
    ['Fixed CTC / year', money(s.annualCtc)],
    ['Performance pay / year', s.performancePayAnnual ? money(s.performancePayAnnual) : '—'],
    ['Total CTC / year', money(s.annualCtc + (s.performancePayAnnual ?? 0)), true],
    ['Effective from', formatDate(s.effectiveFrom)],
  ]
  const group = (title: string, lines: typeof s.lines) =>
    lines.length > 0 && (
      <>
        <tr>
          <td colSpan={3} className="pt-3 pb-1 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            {title}
          </td>
        </tr>
        {lines.map((l) => (
          <tr key={l.salaryComponent.id} className="border-b border-dashed border-border/80">
            <td className="py-1.5">{l.salaryComponent.name}</td>
            <td className="py-1.5 text-right">{money(l.monthlyAmount)}</td>
            <td className="py-1.5 text-right text-muted-foreground">{money(sumMoney([l.monthlyAmount * 12]))}</td>
          </tr>
        ))}
      </>
    )
  return (
    <div className="space-y-4">
      {showTiles && (
      <section className="grid grid-cols-2 gap-2 rounded-3xl bg-card p-3 shadow-card lg:grid-cols-4">
        {tiles.map(([label, value, strong], index) => (
          <div key={label} className={cn('rounded-2xl px-3.5 py-3', strong ? 'bg-gold/25' : 'bg-surface-2/70')}>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className={cn('mt-0.5 text-lg tracking-tight tabular-nums', strong ? 'font-semibold' : 'font-medium', value === '—' && 'text-muted-foreground')}>{value}</p>
            {index === 0 && <InrEquivalent amount={s.annualCtc} currency={s.currency} tip />}
            {index === 1 && s.performancePayAnnual ? <InrEquivalent amount={s.performancePayAnnual} currency={s.currency} /> : null}
            {index === 2 && <InrEquivalent amount={s.annualCtc + (s.performancePayAnnual ?? 0)} currency={s.currency} />}
          </div>
        ))}
      </section>
      )}
      {s.lines.length > 0 && (
        <InfoCard
          icon={Wallet}
          title="Monthly breakup"
          aside={
            <span className="flex flex-wrap justify-end gap-1.5">
              {/* the structure it was worked out by, when recorded (2026-12-19) */}
              {s.salaryStructure && <Chip>{s.salaryStructure.name}</Chip>}
              <Chip>{showTiles ? `${s.lines.length} components` : `From ${formatDate(s.effectiveFrom)}`}</Chip>
            </span>
          }
        >
          <table className="w-full text-sm tabular-nums [&_td+td]:pl-3">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-1 text-left font-medium">Component</th>
                <th className="py-1 text-right font-medium">Monthly</th>
                <th className="py-1 text-right font-medium">Annual</th>
              </tr>
            </thead>
            <tbody>
              {group('Earnings', earnings)}
              {earnings.length > 0 && (
                <tr className="text-muted-foreground">
                  <td className="py-1.5">Monthly gross</td>
                  <td className="py-1.5 text-right">{money(gross)}</td>
                  <td className="py-1.5 text-right">{money(sumMoney([gross * 12]))}</td>
                </tr>
              )}
              {group('Employer contributions', employer)}
              <tr className="font-semibold">
                <td className="pt-3">Total (fixed CTC)</td>
                <td className="pt-3 text-right">{money(total)}</td>
                {/* the agreed annual CTC: 12 x the monthly total can be a few paise off it (2026-11-24) */}
                <td className="pt-3 text-right">
                  {money(s.annualCtc)}
                  <InrEquivalent amount={s.annualCtc} currency={s.currency} className="justify-end" />
                </td>
              </tr>
            </tbody>
          </table>
          {s.note && <p className="mt-3 border-t border-dashed border-border/80 pt-2.5 text-xs text-muted-foreground">{s.note}</p>}
          {wageRule && <WageRuleNote lines={s.lines.map((l) => ({ salaryComponentId: l.salaryComponent.id, monthlyAmount: l.monthlyAmount }))} on={s.effectiveFrom} currency={s.currency} className="mt-3" />}
        </InfoCard>
      )}
    </div>
  )
}
