import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MailWarning, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { SalaryBreakupFields } from '@/components/SalaryBreakupFields'
import { SalaryStructurePicker, SalaryStructureStatus } from '@/components/SalaryStructurePicker'
import { StagePayFields } from '@/components/StagePayFields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useStructureBreakup } from '@/hooks/useStructureBreakup'
import { breakupLines, stagePaysInput, type StagePayValues, stagePayValuesOf, stagesAfterFirst } from '@/lib/form-values'
import { type client, orpc } from '@/lib/orpc'
import { formatMoney, monthlyOf } from '@/lib/utils'
import type { Candidate } from './labels'
import { ApproverPicker, type Pick } from './RecruitmentApprovalPanel'

// Ask for new pay on an approved offer (the user, 2027-01-02): every stage's CTC and breakup with the offer's own editors,
// why, and who decides. Nothing changes on the offer until the last approval.
type Route = NonNullable<Awaited<ReturnType<typeof client.candidates.salaryRevisions.list>>['route']>

const digits = (text: string) => text.replace(/\D/g, '').slice(0, 10)

export function SalaryRevisionDrawer({ candidate: c, route, letterAgain, closesJoiningForm, onClose }: {
  candidate: Candidate
  route: Route
  // the letter the candidate must accept again once this is approved
  letterAgain: 'LOI' | 'OFFER' | null
  closesJoiningForm: boolean
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const trainee = c.employmentType === 'TRAINEE'
  const later = stagesAfterFirst(trainee)
  const [annualCtc, setAnnualCtc] = useState(String(c.annualCtc))
  const [performancePay, setPerformancePay] = useState(c.performancePayAnnual ? String(c.performancePayAnnual) : '')
  const [typedStages, setStages] = useState<StagePayValues>(() => stagePayValuesOf(c.stagePays))
  const [reason, setReason] = useState('')
  const [hrHead, setHrHead] = useState<Pick | null>(null)
  const [ceo, setCeo] = useState<Pick | null>(null)
  const [saved, setSaved] = useState(false)
  const annual = Number(annualCtc) || 0

  const all = useQuery(orpc.organization.salaryComponents.list.queryOptions())
  // retired components the offer still uses keep their line
  const used = [...c.salaryLines, ...c.stagePays.flatMap((s) => s.lines)].map((l) => l.salaryComponent)
  const active = all.data ?? []
  const components = [...active, ...used.filter((u, i) => !active.some((a) => a.id === u.id) && used.findIndex((x) => x.id === u.id) === i)]
  const structure = useStructureBreakup({
    annualCtc: annual,
    joiningType: c.joiningType,
    employmentType: c.employmentType,
    workforceCategory: c.workforceCategory,
    start: Object.fromEntries(c.salaryLines.map((l) => [l.salaryComponent.id, String(l.monthlyAmount)])),
    startFollowing: false,
  })

  // "confirmed pay = probation pay", as on the offer form: one tick, both move together
  const firstPay = { annualCtc, performancePayAnnual: performancePay, breakup: structure.breakup }
  const [samePay, setSamePay] = useState(() => {
    const confirmed = c.stagePays.find((s) => s.stage === 'CONFIRMED')
    const probation = trainee ? c.stagePays.find((s) => s.stage === 'PROBATION') : c
    return !!confirmed && !!probation && confirmed.annualCtc === probation.annualCtc && (confirmed.performancePayAnnual ?? 0) === (probation.performancePayAnnual ?? 0)
  })
  const stages: StagePayValues = samePay ? { ...typedStages, CONFIRMED: trainee ? typedStages.PROBATION : firstPay } : typedStages
  const content = JSON.stringify([annualCtc, performancePay, breakupLines(structure.breakup), stagePaysInput(stages, later)])
  // what the offer has, in the same words (kept from the first render)
  const [opened] = useState(content)
  const changed = content !== opened

  // the pay finally reached against the vacancy's range: allowed, every approver is warned
  const final = Number(stages.CONFIRMED.annualCtc) || annual
  const range = c.approvedPosition
  const outside = !!range && final > 0 && (final < range.annualCtcMin || final > range.annualCtcMax || range.currency !== c.ctcCurrency)
  const needsHrHead = !route[2]?.person
  const needsCeo = !route[3]?.person
  const ready = annual > 0 && Number(stages.CONFIRMED.annualCtc) > 0 && reason.trim().length >= 3 && changed && (!needsHrHead || hrHead) && (!needsCeo || ceo)

  const raise = useMutation(
    orpc.candidates.salaryRevisions.raise.mutationOptions({
      onSuccess: () => {
        setSaved(true)
        for (const key of [orpc.candidates.key(), orpc.approvals.key()]) void queryClient.invalidateQueries({ queryKey: key })
      },
    }),
  )
  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!ready) return
    raise.mutate({
      candidateId: c.id,
      expectedUpdatedAt: c.updatedAt,
      reason: reason.trim(),
      annualCtc: annual,
      performancePayAnnual: Number(performancePay) > 0 ? Number(performancePay) : null,
      salaryLines: breakupLines(structure.breakup),
      salaryStructureId: structure.usedId,
      stagePays: stagePaysInput(stages, later),
      hrHeadId: hrHead?.id,
      ceoId: ceo?.id,
    })
  }

  return (
    <FormDrawer
      title="Ask for a salary revision"
      description={`${c.firstName} ${c.lastName ?? ''} · the offer keeps its pay until every approver agrees`}
      width={720}
      dirty={changed || !!reason}
      busy={raise.isPending}
      closed={saved}
      onClose={onClose}
      footer={<><DrawerCancel disabled={raise.isPending} /><Button type="submit" form="salary-revision" variant="gold" disabled={!ready || raise.isPending}>{raise.isPending ? 'Sending…' : 'Send for approval'}</Button></>}
    >
      <form id="salary-revision" onSubmit={submit} className="space-y-4">
        {letterAgain && (
          <p className="flex items-start gap-2 rounded-xl bg-gold-soft px-3 py-2 text-sm">
            <MailWarning aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              Once approved, {letterAgain === 'LOI' ? 'the Letter of Intent' : 'the offer letter'} must be sent again with the new pay and accepted by the candidate.
              {closesJoiningForm && ' Their joining form stays closed until then.'}
            </span>
          </p>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="revision-reason">Reason <span className="text-negative-ink">*</span></Label>
          <Textarea id="revision-reason" required maxLength={500} rows={2} value={reason} placeholder="Why the pay should change - every approver reads this" onChange={(e) => setReason(e.target.value)} />
        </div>

        <section className="space-y-3 rounded-xl border border-border/70 p-3">
          <h3 className="text-sm font-medium">{trainee ? 'Pay during training' : 'Pay during probation'}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="revision-ctc">Annual CTC (fixed) <span className="text-negative-ink">*</span></Label>
              <Input id="revision-ctc" inputMode="numeric" required value={annualCtc} aria-invalid={!annual || undefined} onChange={(e) => { setAnnualCtc(digits(e.target.value)); structure.followIfUntouched() }} />
              <p className="text-xs text-muted-foreground tabular-nums">Now {formatMoney(c.annualCtc, c.ctcCurrency)}{annual > 0 && ` · new ${formatMoney(monthlyOf(annual), c.ctcCurrency)} a month`}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="revision-performance">Performance pay per year</Label>
              <Input id="revision-performance" inputMode="numeric" value={performancePay} placeholder="optional" onChange={(e) => setPerformancePay(digits(e.target.value))} />
            </div>
          </div>
          <div className="space-y-1.5">
            <SalaryStructurePicker s={structure} id="revision-structure" />
            <SalaryStructureStatus s={structure} needs="Type the annual CTC" />
          </div>
          <SalaryBreakupFields components={components} values={structure.breakup} onChange={structure.change} hideEmpty={!!structure.result?.structure && Object.keys(structure.breakup).length > 0} annualCtc={annual} currency={c.ctcCurrency} onUseTotal={(total) => setAnnualCtc(String(total))} />
        </section>

        <StagePayFields
          stages={later}
          values={stages}
          onChange={setStages}
          components={components}
          currency={c.ctcCurrency}
          firstAnnual={annual}
          kind={{ joiningType: c.joiningType, employmentType: trainee ? 'PERMANENT' : c.employmentType, workforceCategory: c.workforceCategory }}
          warnUnset
          requiredStages={['CONFIRMED']}
          sameAsProbation={{
            checked: samePay,
            // unticked: start from the pay it had, then type
            onChange: (checked) => { if (!checked) setStages(stages); setSamePay(checked) },
          }}
        />

        {outside && range && (
          <p role="status" className="flex items-start gap-2 rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning-ink">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>Outside the vacancy’s approved range of <span className="tabular-nums">{formatMoney(range.annualCtcMin, range.currency)} – {formatMoney(range.annualCtcMax, range.currency)}</span>. You can still send it; every approver is warned.</span>
          </p>
        )}

        <section className="space-y-2">
          <h3 className="text-sm font-medium">Who decides, in order</h3>
          <ol className="divide-y divide-dashed divide-border/80 rounded-2xl border px-3">
            {route.map((step, i) => (
              <li key={step.label} className="py-2 text-sm">
                {step.person ? (
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="text-xs text-muted-foreground">{i + 1}. {step.label}</span><span className="font-medium">{step.person.name}</span></span>
                ) : i >= 2 ? (
                  <ApproverPicker candidateId={c.id} kind={i === 2 ? 'hrHead' : 'ceo'} label={step.label} picked={i === 2 ? hrHead : ceo} onPick={i === 2 ? setHrHead : setCeo} />
                ) : (
                  <span className="text-negative-ink">{i + 1}. {step.label}: nobody can decide this step - correct the approved vacancy first.</span>
                )}
              </li>
            ))}
          </ol>
        </section>
        <FormError error={raise.error} />
      </form>
    </FormDrawer>
  )
}
