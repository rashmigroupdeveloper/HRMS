import { Lock } from 'lucide-react'
import type { CSSProperties } from 'react'
import { InfoTip } from '@/components/InfoTip'
import { cn, formatMoney } from '@/lib/utils'
import { NET_PAY, PAY_HINT, PAY_RULE_NOTE, PAY_RULE_OFFCYCLE_NOTE, RUN_MONEY_LABELS, SALARY_HIDDEN_NOTE } from './payroll-labels'
import type { RunView } from './run-steps'

// What the run pays (2027-01-02): the net pay, large, and one bar for where the money goes - the earned gross split into net
// pay and deductions, and beside it what the company pays on top. Without Salary access one line says so. Keep
// RunPaySkeleton in step.
export function RunPay({ run }: { run: RunView }) {
  if (run.salaryHidden) {
    return (
      <p className="flex items-center gap-2 px-2 text-sm text-muted-foreground">
        <Lock aria-hidden className="size-4 shrink-0" />
        {SALARY_HIDDEN_NOTE}
      </p>
    )
  }
  const money = (value: number | null) => (value === null ? '—' : formatMoney(value, 'INR'))
  const known = run.netPay !== null && run.earnedGross !== null
  const parts = [
    { key: 'net', value: run.netPay },
    { key: 'cut', value: run.deductions },
    { key: 'top', value: run.employerContributions },
  ]
  const whole = parts.reduce((n, p) => n + Math.max(0, p.value ?? 0), 0)
  const amounts = [run.earnedGross, run.deductions, run.employerContributions]
  // crores with paise: the net pay a size smaller, and above the rest on a tablet
  const net = money(run.netPay)
  const long = net.length > 13
  return (
    <section aria-label="Pay summary" className={cn('home-panel grid items-center gap-y-4 px-5 py-4', long ? 'gap-x-6 lg:grid-cols-[auto_minmax(0,1fr)]' : 'gap-x-10 md:grid-cols-[auto_minmax(0,1fr)]')}>
      <div className="min-w-0">
        <h2 className="flex items-center gap-1 text-sm">
          <i aria-hidden className="run-key" data-part="net" />
          {NET_PAY}
          <InfoTip label="About the pay" className="-my-1.5">
            {PAY_HINT} {run.kind === 'BONUS' || run.kind === 'SUPPLEMENTARY' ? PAY_RULE_OFFCYCLE_NOTE : PAY_RULE_NOTE}
          </InfoTip>
        </h2>
        <p className="run-net break-words tabular-nums" data-long={long || undefined}>{net}</p>
      </div>
      <div className="min-w-0">
        <div aria-hidden className="run-bar" data-empty={!known || whole === 0 || undefined}>
          {known && whole > 0 ? parts.map((p) => !!p.value && p.value > 0 && <i key={p.key} data-part={p.key} style={{ '--share': Math.max((p.value * 100) / whole, 1) } as CSSProperties} />) : <i />}
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-[repeat(3,auto)]">
          {RUN_MONEY_LABELS.map((label, i) => (
            <div key={label} className="min-w-0">
              <dt className="flex items-center text-xs text-muted-foreground">
                {i > 0 && <i aria-hidden className="run-key" data-part={i === 1 ? 'cut' : 'top'} />}
                <span className="truncate">{label}</span>
              </dt>
              <dd className="mt-0.5 text-base font-medium tabular-nums">{money(amounts[i] ?? null)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
