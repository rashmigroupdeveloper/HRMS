import { InfoTip } from '@/components/InfoTip'
import { SalaryBreakupFields } from '@/components/SalaryBreakupFields'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatMoney, monthlyOf } from '@/lib/utils'
import { STAGE_TITLE, type StageKey, type StagePayValue, type StagePayValues } from '@/lib/form-values'

// Employment stages (approved by the user 2026-12-12): the editor of the planned pay of the stages after the one an offer
// starts at, or an employee's stages still ahead (values and helpers in lib/form-values.ts). The stage before the first
// shown is `firstAnnual`: the offer's own pay, or the employee's salary in force.
type Component = Parameters<typeof SalaryBreakupFields>[0]['components'][number]

export function StagePayFields({
  stages,
  values,
  onChange,
  components,
  currency,
  firstAnnual,
  disabled,
}: {
  stages: StageKey[]
  values: StagePayValues
  onChange: (values: StagePayValues) => void
  components: Component[]
  currency: string
  // the fixed CTC of the stage before the first shown
  firstAnnual: number
  disabled?: boolean
}) {
  const set = (stage: StageKey, change: Partial<StagePayValue>) => onChange({ ...values, [stage]: { ...values[stage], ...change } })
  return (
    <div className="space-y-4">
      {stages.map((stage, index) => {
        const value = values[stage]
        const annual = Number(value.annualCtc) || 0
        // the stage before: the first's, or the probation pay typed above
        const previous = index === 0 ? firstAnnual : Number(values[stages[index - 1]!].annualCtc) || firstAnnual
        const tooLow = annual > 0 && annual < previous
        return (
          <div key={stage} className="space-y-3 rounded-xl border border-border/70 p-3">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              {STAGE_TITLE[stage]}
              <InfoTip label={`About ${STAGE_TITLE[stage].toLowerCase()}`}>
                Optional - leave it empty if it is not decided. It is printed on the letter where the template asks for it, and
                pre-fills the {stage === 'PROBATION' ? 'training' : 'probation'} review; it is never paid by itself. It cannot be
                less than the stage before.
              </InfoTip>
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`stage-${stage}-ctc`}>Annual CTC (fixed)</Label>
                <Input
                  id={`stage-${stage}-ctc`}
                  inputMode="numeric"
                  value={value.annualCtc}
                  disabled={disabled}
                  placeholder="optional"
                  aria-invalid={tooLow || undefined}
                  onChange={(e) => set(stage, { annualCtc: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                />
                {annual > 0 && !tooLow && <p className="text-xs text-muted-foreground">{formatMoney(monthlyOf(annual), currency)} a month</p>}
                {tooLow && <p className="text-xs text-negative-ink">At least {formatMoney(previous, currency)} - the stage before</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`stage-${stage}-perf`}>Performance pay per year</Label>
                <Input
                  id={`stage-${stage}-perf`}
                  inputMode="numeric"
                  value={value.performancePayAnnual}
                  disabled={disabled || !annual}
                  placeholder="optional"
                  onChange={(e) => set(stage, { performancePayAnnual: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                />
              </div>
            </div>
            {annual > 0 && (
              <SalaryBreakupFields
                components={components}
                values={value.breakup}
                onChange={(breakup) => set(stage, { breakup })}
                annualCtc={annual}
                currency={currency}
                onUseTotal={(total) => set(stage, { annualCtc: String(total) })}
                disabled={disabled}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
