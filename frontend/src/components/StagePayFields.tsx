import { type Dispatch, type SetStateAction, useEffect } from 'react'
import { InfoTip } from '@/components/InfoTip'
import { SalaryBreakupFields } from '@/components/SalaryBreakupFields'
import { SalaryStructurePicker, SalaryStructureStatus } from '@/components/SalaryStructurePicker'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useStructureBreakup } from '@/hooks/useStructureBreakup'
import { formatMoney, monthlyOf } from '@/lib/utils'
import { STAGE_TITLE, type StageKey, type StagePayValue, type StagePayValues, UNSET_STAGE } from '@/lib/form-values'

// Employment stages (approved by the user 2026-12-12): the editor of the planned pay of the stages after the one an offer
// starts at, or an employee's stages still ahead (values and helpers in lib/form-values.ts). The stage before the first
// shown is `firstAnnual`: the offer's own pay, or the employee's salary in force.
// Each stage's breakup fills in from the salary structure, as the offer's own pay does (the user, 2026-12-13): a stage
// with no CTC yet follows the structure as its CTC is typed; a saved stage keeps its breakup until "Recalculate from CTC";
// any line can be changed.
type Component = Parameters<typeof SalaryBreakupFields>[0]['components'][number]
type Kind = Parameters<typeof useStructureBreakup>[0]
// the kind of employee the later stages' salary is for - the structure their breakup comes from (a trainee's later stages
// are Permanent: the move out of training makes them so)
export type StageKind = Pick<Kind, 'joiningType' | 'employmentType' | 'workforceCategory'>

export function StagePayFields({
  stages,
  values,
  onChange,
  components,
  currency,
  firstAnnual,
  kind,
  disabled,
  warnUnset,
  requiredStages,
  sameAsProbation,
}: {
  stages: StageKey[]
  values: StagePayValues
  // a state setter: each stage updates its own part
  onChange: Dispatch<SetStateAction<StagePayValues>>
  components: Component[]
  currency: string
  // the fixed CTC of the stage before the first shown
  firstAnnual: number
  kind: StageKind
  disabled?: boolean
  // an offer: a stage left empty says what that means (optional, with a warning - the user, 2026-12-13)
  warnUnset?: boolean
  // stages whose CTC must be typed (an offer's confirmed pay - the user, 2026-12-27)
  requiredStages?: StageKey[]
  // an offer (the user, 2026-12-28): one tick for "the confirmed pay is the probation pay" - `values` then already hold it
  sameAsProbation?: { checked: boolean; onChange: (checked: boolean) => void }
}) {
  return (
    <div className="space-y-4">
      {stages.map((stage, index) => (
        <div key={stage} className="space-y-3">
          {stage === 'CONFIRMED' && sameAsProbation && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-surface-2/60 p-3 text-sm">
              <Checkbox className="mt-0.5" checked={sameAsProbation.checked} disabled={disabled} onCheckedChange={(checked) => sameAsProbation.onChange(checked === true)} />
              <span>
                <span className="font-medium">Pay after confirmation is the same as during probation</span>
                {sameAsProbation.checked && (
                  <span className="block text-xs text-muted-foreground">
                    {Number(values.CONFIRMED.annualCtc) > 0
                      ? `${formatMoney(Number(values.CONFIRMED.annualCtc), currency)} a year${Number(values.CONFIRMED.performancePayAnnual) > 0 ? ` + ${formatMoney(Number(values.CONFIRMED.performancePayAnnual), currency)} performance pay` : ''}, with the same breakup`
                      : 'Enter the pay during probation first'}
                  </span>
                )}
              </span>
            </label>
          )}
          {!(stage === 'CONFIRMED' && sameAsProbation?.checked) && (
            <StageBlock
              stage={stage}
              value={values[stage]}
              // the stage before: the first's, or the probation pay typed above
              previous={index === 0 ? firstAnnual : Number(values[stages[index - 1]!].annualCtc) || firstAnnual}
              onChange={(change) => onChange((v) => ({ ...v, [stage]: { ...v[stage], ...change } }))}
              components={components}
              currency={currency}
              kind={kind}
              disabled={disabled}
              warnUnset={warnUnset}
              required={!!requiredStages?.includes(stage)}
            />
          )}
        </div>
      ))}
    </div>
  )
}

function StageBlock({
  stage,
  value,
  previous,
  onChange,
  components,
  currency,
  kind,
  disabled,
  warnUnset,
  required,
}: {
  stage: StageKey
  value: StagePayValue
  previous: number
  onChange: (change: Partial<StagePayValue>) => void
  components: Component[]
  currency: string
  kind: StageKind
  disabled?: boolean
  warnUnset?: boolean
  required?: boolean
}) {
  const annual = Number(value.annualCtc) || 0
  const tooLow = annual > 0 && annual < previous
  const structure = useStructureBreakup({
    annualCtc: annual,
    ...kind,
    start: value.breakup,
    // no CTC when the form opened: fill in from the structure as it is typed
    startFollowing: !value.annualCtc,
    disabled,
  })
  // the form holds what the structure worked out, or the lines as changed
  const shown = JSON.stringify(structure.breakup)
  useEffect(() => {
    if (shown !== JSON.stringify(value.breakup)) onChange({ breakup: structure.breakup })
  })
  return (
    <div className="space-y-3 rounded-xl border border-border/70 p-3">
      <p className="flex items-center gap-1.5 text-sm font-medium">
        {STAGE_TITLE[stage]}
        {required && <span className="text-negative-ink">*</span>}
        <InfoTip label={`About ${STAGE_TITLE[stage].toLowerCase()}`}>
          {required
            ? `Required. It is printed on the letter where the template asks for it, and pre-fills the ${stage === 'PROBATION' ? 'training' : 'probation'} review, which can work the breakup out again from the salary structure then; it is never paid by itself. It cannot be less than the stage before.`
            : `Optional - leave it empty if it is not decided. It is printed on the letter where the template asks for it, and pre-fills the ${stage === 'PROBATION' ? 'training' : 'probation'} review, which can work the breakup out again from the salary structure then; it is never paid by itself. It cannot be less than the stage before.`}
        </InfoTip>
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`stage-${stage}-ctc`}>Annual CTC (fixed){required && <span className="text-negative-ink"> *</span>}</Label>
          <Input
            id={`stage-${stage}-ctc`}
            inputMode="numeric"
            value={value.annualCtc}
            disabled={disabled}
            placeholder={required ? 'e.g. 840000' : 'optional'}
            required={required}
            aria-required={required || undefined}
            aria-invalid={tooLow || (required && !annual) || undefined}
            onChange={(e) => onChange({ annualCtc: e.target.value.replace(/\D/g, '').slice(0, 10) })}
          />
          {annual > 0 && !tooLow && <p className="text-xs text-muted-foreground">{formatMoney(monthlyOf(annual), currency)} a month</p>}
          {tooLow && <p className="text-xs text-negative-ink">At least {formatMoney(previous, currency)} - the stage before</p>}
          {required && !annual && !disabled && <p className="text-xs text-negative-ink">Enter {STAGE_TITLE[stage].toLowerCase()}</p>}
          {warnUnset && !required && !annual && <p className="text-xs text-warning-ink">{UNSET_STAGE[stage]}</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`stage-${stage}-perf`}>Performance pay per year</Label>
          <Input
            id={`stage-${stage}-perf`}
            inputMode="numeric"
            value={value.performancePayAnnual}
            disabled={disabled || !annual}
            placeholder="optional"
            onChange={(e) => onChange({ performancePayAnnual: e.target.value.replace(/\D/g, '').slice(0, 10) })}
          />
        </div>
      </div>
      {annual > 0 && (
        <>
          {!disabled && (
            <div className="space-y-1.5">
              <SalaryStructurePicker s={structure} id={`stage-${stage}-structure`} />
              <SalaryStructureStatus s={structure} needs="Choose the joining type, employment type and workforce" />
            </div>
          )}
          <SalaryBreakupFields
            components={components}
            values={structure.breakup}
            onChange={structure.change}
            // a saved stage with no breakup shows every line to type (or "Recalculate from CTC")
            hideEmpty={!!structure.result?.structure && Object.keys(structure.breakup).length > 0}
            annualCtc={annual}
            currency={currency}
            onUseTotal={(total) => onChange({ annualCtc: String(total) })}
            disabled={disabled}
          />
        </>
      )}
    </div>
  )
}
