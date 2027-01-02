import { ArrowRight, Lock, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'
import { Pill } from '@/components/Pill'
import { STAGE_TITLE } from '@/lib/form-values'
import type { client } from '@/lib/orpc'
import { formatMoney } from '@/lib/utils'

// A candidate's salary revision (the user, 2027-01-02): the pay of each stage now and as asked, the reason, and a warning
// when it is outside the approved vacancy's range - what its approvers read before deciding. Who may not see the amounts
// gets `pay: null` from the API. Change it together with SalaryRevisionSkeleton.
type Revision = Awaited<ReturnType<typeof client.candidates.salaryRevisions.get>>
type Pay = NonNullable<Revision['pay']>['after'][number]

const TITLE = { TRAINEE: 'Pay during training', ...STAGE_TITLE }

export function CandidateSalaryRevision({ revision, candidateLink }: { revision: Revision; candidateLink?: string | null }) {
  const { pay, currency } = revision
  const money = (amount: number | null | undefined) => (amount == null ? '—' : formatMoney(amount, currency))
  return (
    <div className="space-y-3 text-sm">
      <p className="text-xs text-muted-foreground">
        {revision.designation} · {revision.company}
        {candidateLink && <> · <Link to={candidateLink} className="font-medium text-foreground underline underline-offset-4">Open candidate</Link></>}
      </p>
      <blockquote className="border-l-2 border-gold pl-3">
        <p className="text-xs text-muted-foreground">Reason</p>
        <p className="break-words whitespace-pre-line">{revision.reason}</p>
      </blockquote>
      {revision.outsideRange && (
        <p className="flex items-start gap-2 rounded-xl bg-warning/10 px-3 py-2 text-warning-ink">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            The new pay is outside the pay range approved for this vacancy
            {pay?.range && <span className="tabular-nums"> ({formatMoney(pay.range.min, pay.range.currency)} – {formatMoney(pay.range.max, pay.range.currency)} a year)</span>}.
          </span>
        </p>
      )}
      {!pay && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Lock aria-hidden className="size-3.5" /> The amounts show to HR and to whoever is deciding the request now.
        </p>
      )}
      {pay?.after.map((after) => <StageChange key={after.stage} before={pay.before.find((b) => b.stage === after.stage)} after={after} money={money} />)}
      {/* a stage the offer had and the revision leaves out */}
      {pay?.before.filter((b) => !pay.after.some((a) => a.stage === b.stage)).map((b) => (
        <p key={b.stage} className="rounded-2xl border px-3 py-2">
          {TITLE[b.stage]}: <span className="text-muted-foreground line-through decoration-border tabular-nums">{money(b.annualCtc)}</span> - removed
        </p>
      ))}
    </div>
  )
}

function StageChange({ before, after, money }: { before: Pay | undefined; after: Pay; money: (amount: number | null | undefined) => string }) {
  const percent = before?.annualCtc ? Math.round(((after.annualCtc - before.annualCtc) / before.annualCtc) * 1000) / 10 : null
  const names = [...new Set([...after.lines, ...(before?.lines ?? [])].map((l) => l.name))]
  const amount = (pay: Pay | undefined, name: string) => pay?.lines.find((l) => l.name === name)?.monthlyAmount
  const perfChanged = (before?.performancePayAnnual ?? 0) !== (after.performancePayAnnual ?? 0)
  return (
    <section className="space-y-2 rounded-2xl border p-3">
      <h4 className="text-xs font-semibold text-muted-foreground">{TITLE[after.stage]}</h4>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-xs text-muted-foreground">Fixed CTC / year</span>
        {percent !== 0 && <>
          <span className="text-muted-foreground line-through decoration-border tabular-nums">{before ? money(before.annualCtc) : 'Not set'}</span>
          <ArrowRight aria-label="becomes" className="size-3.5 text-gold" />
        </>}
        <span className="text-base font-semibold tabular-nums">{money(after.annualCtc)}</span>
        {percent === 0 ? <Pill tone="neutral">No change</Pill> : percent !== null && <Pill tone={percent > 0 ? 'positive' : 'negative'}>{`${percent > 0 ? '+' : ''}${percent}%`}</Pill>}
      </div>
      {(perfChanged || !!after.performancePayAnnual) && (
        <p className="text-xs text-muted-foreground">
          Performance pay / year: {perfChanged && <><span className="line-through decoration-border tabular-nums">{money(before?.performancePayAnnual)}</span> → </>}
          <span className="text-foreground tabular-nums">{money(after.performancePayAnnual)}</span>
        </p>
      )}
      {names.length > 0 && (
        <table className="w-full text-xs [&_td+td]:pl-3">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 text-left font-medium">Monthly</th>
              <th className="py-1 text-right font-medium">Now</th>
              <th className="py-1 text-right font-medium">New</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {names.map((name) => (
              <tr key={name} className="border-t border-dashed">
                <td className="py-1">{name}</td>
                <td className="py-1 text-right text-muted-foreground">{money(amount(before, name))}</td>
                <td className="py-1 text-right font-medium">{money(amount(after, name))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
