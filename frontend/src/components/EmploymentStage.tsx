import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Milestone, PenLine } from 'lucide-react'
import { useState } from 'react'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { PairsSkeleton } from '@/components/skeletons/common/PairsSkeleton'
import { type StageKind, StagePayFields } from '@/components/StagePayFields'
import { Button } from '@/components/ui/button'
import { client, orpc } from '@/lib/orpc'
import { STAGE_TITLE, type StagePayValues, stagePaysInput, stagePayValuesOf } from '@/lib/form-values'
import { errorMessage, formatDate, formatMoney } from '@/lib/utils'
import { InfoCard } from './ProfileCards'

// Employment stages (approved by the user 2026-12-12): Trainee -> Probation -> Confirmed, each move a review's decision;
// the planned pay of the stages still ahead (from the offer) pre-fills that review. On the profile's Salary tab and in
// self-service - one's own, or Employee · Salary View; HR with Salary Edit changes the planned pay (never their own).
type StagePay = Awaited<ReturnType<typeof client.employees.stagePay>>
const STAGE_NAME: Record<StagePay['stage'], string> = { TRAINEE: 'Trainee', PROBATION: 'On probation', CONFIRMED: 'Confirmed' }
// the rows of the most common card - someone on probation - for its loading placeholder (change both together)
const DATE_LABELS = ['Stage', 'Probation ends (planned)']

// the card's title with its explanation - the same while it loads
const TITLE = (
  <span className="flex items-center gap-1.5">
    Employment stage
    <InfoTip label="About employment stages">
      Trainee, then probation, then confirmed. Each move is decided in a training or probation review - never by the date
      alone. The planned pay of the stages ahead comes from the offer and only fills in that review.
    </InfoTip>
  </span>
)

// `kind`: the employee's joining type, employment type and workforce - the salary structure of the planned pay
export function EmploymentStage({ employeeCode, salary, kind, hidePay = false }: { hidePay?: boolean; employeeCode: string; salary: { annualCtc: number; currency: string } | null; kind: StageKind }) {
  const q = useQuery(orpc.employees.stagePay.queryOptions({ input: { employeeCode } }))
  const [editing, setEditing] = useState(false)
  if (q.isPending) {
    return (
      <InfoCard icon={Milestone} title={TITLE}>
        <PairsSkeleton labels={DATE_LABELS} label="Loading the employment stage" />
      </InfoCard>
    )
  }
  if (q.error) return <p className="text-sm text-negative-ink">{errorMessage(q.error)}</p>
  const s = q.data
  const dates: [string, string][] = [
    ['Stage', STAGE_NAME[s.stage]],
    ...(s.trainingEndDate ? [['Training ends (planned)', formatDate(s.trainingEndDate)] as [string, string]] : []),
    ...(s.probationStartDate ? [['Probation started', formatDate(s.probationStartDate)] as [string, string]] : []),
    ...(s.probationEndDate && s.stage !== 'CONFIRMED' ? [['Probation ends (planned)', formatDate(s.probationEndDate)] as [string, string]] : []),
    ...(s.confirmationDate ? [['Confirmed on', formatDate(s.confirmationDate)] as [string, string]] : []),
  ]
  return (
    <InfoCard
      icon={Milestone}
      title={TITLE}
      aside={
        !hidePay && s.canChange ? (
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
            <PenLine /> Planned pay
          </Button>
        ) : undefined
      }
    >
      {/* the same rows as its loading placeholder (PairsSkeleton) */}
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
        {dates.map(([label, value]) => (
          <div key={label} className="flex min-w-0 items-center gap-2">
            <dt className="shrink-0 text-muted-foreground">{label}</dt>
            <dd className={label === 'Stage' ? 'font-medium' : 'tabular-nums'}>{value}</dd>
          </div>
        ))}
      </dl>
      {!hidePay && s.stages.length > 0 && (
        <dl className="mt-3 space-y-1 border-t border-dashed pt-2 text-sm">
          {s.stages.map((p) => (
            <div key={p.stage} className="flex flex-wrap justify-between gap-x-3">
              <dt className="text-xs text-muted-foreground">{STAGE_TITLE[p.stage as 'PROBATION' | 'CONFIRMED']} (planned)</dt>
              <dd className="tabular-nums">
                {formatMoney(p.annualCtc, p.currency)} a year
                {p.performancePayAnnual ? ` + ${formatMoney(p.performancePayAnnual, p.currency)}` : ''}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {!hidePay && editing && <PlannedPayDrawer employeeCode={employeeCode} data={s} salary={salary} kind={kind} onClose={() => setEditing(false)} />}
    </InfoCard>
  )
}

function PlannedPayDrawer({ employeeCode, data, salary, kind, onClose }: { employeeCode: string; data: StagePay; salary: { annualCtc: number; currency: string } | null; kind: StageKind; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [initial] = useState<StagePayValues>(() => stagePayValuesOf(data.stages.map((p) => ({ ...p, stage: p.stage }))))
  const [values, setValues] = useState(initial)
  const components = useQuery(orpc.organization.salaryComponents.list.queryOptions())
  const save = useMutation(
    orpc.employees.saveStagePay.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: orpc.employees.stagePay.key() })
        onClose()
      },
    }),
  )
  const key = (v: StagePayValues) => JSON.stringify(stagePaysInput(v, data.stagesAhead))
  const dirty = key(values) !== key(initial)
  const currency = data.stages[0]?.currency ?? salary?.currency ?? 'INR'
  return (
    <FormDrawer
      title="Planned pay of the stages ahead"
      description={employeeCode}
      width={640}
      dirty={dirty}
      onClose={onClose}
      footer={
        <>
          <DrawerCancel />
          <Button
            variant="gold"
            disabled={!dirty || save.isPending}
            onClick={() =>
              save.mutate({
                employeeCode,
                stages: stagePaysInput(values, data.stagesAhead).map((s) => ({ stage: s.stage, annualCtc: s.annualCtc, performancePayAnnual: s.performancePayAnnual, lines: s.salaryLines })),
              })
            }
          >
            <Check /> {save.isPending ? 'Saving…' : 'Save planned pay'}
          </Button>
        </>
      }
    >
      <FormError error={save.error ?? components.error} />
      <StagePayFields
        stages={data.stagesAhead}
        values={values}
        onChange={setValues}
        components={components.data ?? []}
        currency={currency}
        firstAnnual={salary?.annualCtc ?? 0}
        // a trainee's stages ahead are Permanent (the move out of training makes them so)
        kind={{ ...kind, employmentType: data.stage === 'TRAINEE' ? 'PERMANENT' : kind.employmentType }}
        disabled={save.isPending}
      />
    </FormDrawer>
  )
}
