import { TaxYearOverview } from './TaxYearOverview'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'
import { FormError } from '@/components/FormError'
import { SegmentedControl } from '@/components/SegmentedControl'
import { MyTaxSkeleton } from '@/components/skeletons/pay-career/MyTaxSkeleton'
import { TaxSheet } from '@/components/TaxSheet'
import { Button } from '@/components/ui/button'
import { orpc } from '@/lib/orpc'
import { formatDate, formatDoneBy, formatMoney, todayDay } from '@/lib/utils'
import { DECLARATION_CARD, DECLARATION_NOTE, MY_TAX_NOTE, MY_TAX_TITLE, REGIME_CARD, REGIME_NAME, REVIEW, SHEET_CARD, nextTaxYear, taxYearLabel, taxYearOf } from '@/pages/payroll/components/tax-labels'

// "Income tax" of Pay & career in self-service (payroll stage 7, the tax year): one's regime for the tax year - chosen
// here while the period HR opened is running - a summary of what one declares against income tax (the declaration
// itself, its details and proofs are the IT declaration page - the user, 2026-12-22), and how the monthly tax is worked
// out, both regimes side by side. For the current tax year or the next one.
export function MyTaxView() {
  const current = taxYearOf(todayDay())
  const [which, setWhich] = useState<'current' | 'next'>('current')
  const taxYearFrom = which === 'current' ? current : nextTaxYear(current)
  const queryClient = useQueryClient()
  const options = orpc.payroll.taxDeclarations.mine.queryOptions({ input: { taxYearFrom } })
  const query = useQuery(options)
  // (both answer with the view as it is now)
  const choose = useMutation({ ...orpc.payroll.taxDeclarations.chooseRegime.mutationOptions(), onSuccess: (data) => queryClient.setQueryData(options.queryKey, data) })
  const view = query.data
  const typed = view ? view.claims.reduce((sum, c) => sum + c.amount, 0) : 0
  const toReview = view ? [...view.claims, ...view.rents].filter((line) => line.review.status === 'PENDING').length : 0
  const other = view?.regime === 'OLD' ? 'NEW' : 'OLD'
  return (
    <section className="income-tax min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h2 className="text-2xl tracking-tight">{MY_TAX_TITLE}</h2>
          <p className="text-xs text-muted-foreground">{MY_TAX_NOTE}</p>
        </div>
        <SegmentedControl
          label="Tax year" tone="hero"
          value={which}
          onChange={(value) => { if (!choose.isPending) { choose.reset(); setWhich(value) } }}
          options={[{ value: 'current', label: taxYearLabel(current) }, { value: 'next', label: taxYearLabel(nextTaxYear(current)) }]}
        />
      </div>
      <FormError error={query.error ?? choose.error} />
      {query.isPending ? (
        <MyTaxSkeleton label="Loading your income tax" />
      ) : view ? (
        <div key={which} className="ess-reveal space-y-4">
          <TaxYearOverview sheets={view.sheets} regime={view.regime} />
          <div className={view.sheets && (view.sheets.NEW.sheet || view.sheets.OLD.sheet) ? 'tax-content' : 'tax-content tax-no-sheet'}>
            <div className="min-w-0 space-y-3">
              <div className="tax-regime surface-card space-y-3">
                <h3 className="text-sm text-muted-foreground">{REGIME_CARD}</h3>
                <p className="text-2xl tracking-tight">{REGIME_NAME[view.regime]}</p>
                <p className="text-xs break-words text-muted-foreground">
                  {view.regimeChoice
                    ? view.regimeChoice.byEmployee
                      ? `Chosen by you, ${formatDoneBy(view.regimeChoice.at, null)}`
                      : `Set by HR, ${formatDoneBy(view.regimeChoice.at, view.regimeChoice.by)}${view.regimeChoice.note ? ` - ${view.regimeChoice.note}` : ''}`
                    : 'Default regime. You have not selected a regime for this year.'}
                </p>
                {view.canDeclare &&
                  (view.choice.open && other === 'OLD' && !view.ready.oldRegime ? (
                    // (choosing it before its figures exist would only get the pay held)
                    <p className="text-xs text-muted-foreground">The old regime cannot be chosen for this tax year yet - HR has to enter its figures first.</p>
                  ) : view.choice.open ? (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1">
                      <Button variant="secondary" size="sm" className="rounded-full" disabled={choose.isPending} onClick={() => choose.mutate({ taxYearFrom, regime: other })}>
                        {choose.isPending ? 'Saving…' : `Switch to the ${REGIME_NAME[other].toLowerCase()}`}
                      </Button>
                      <p className="text-xs text-muted-foreground">You can change it until {formatDate(view.choice.to)}.</p>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {view.choice.from ? `The period for choosing was ${formatDate(view.choice.from)} to ${formatDate(view.choice.to)} - ask HR if it has to change.` : 'HR has not opened the period for choosing yet.'}
                    </p>
                  ))}
              </div>
              {/* a summary - the declaration, its details and proofs are the IT declaration page (the user, 2026-12-22) */}
              <div className="tax-declaration surface-card space-y-3">
                <h3 className="text-lg tracking-tight">{DECLARATION_CARD}</h3>
                <p className="text-sm tabular-nums">
                  {view.claims.length || view.rents.length
                    ? [view.claims.length > 0 && `${view.claims.length} ${view.claims.length === 1 ? 'line' : 'lines'}, ${formatMoney(typed, 'INR')}`, view.rents.length > 0 && 'rent declared'].filter(Boolean).join(' · ')
                    : 'Nothing declared yet'}
                  {view.proof.locked && toReview > 0 && <span className="text-muted-foreground"> · {toReview} {REVIEW.PENDING[0].toLowerCase()}</span>}
                </p>
                <Button variant="secondary" size="sm" className="gap-1.5 rounded-full" render={<Link to="/ess/it-declaration" />}>Open IT declaration<ArrowRight className="size-3.5" aria-hidden /></Button>
                <p className="text-xs text-muted-foreground">
                  {view.proof.due
                    ? `The proof period ended on ${formatDate(view.proof.to)} - only what HR accepted counts in your tax now.`
                    : view.proof.open
                      ? `Proof period until ${formatDate(view.proof.to)} - attach your proofs on the IT declaration page.`
                      : DECLARATION_NOTE}
                </p>
              </div>
            </div>
            {view.sheets && (view.sheets.NEW.sheet || view.sheets.OLD.sheet) && (
              <div className="tax-comparison surface-card min-w-0 space-y-3">
                <h3 className="text-lg tracking-tight">{SHEET_CARD}</h3>
                <TaxSheet sheets={view.sheets} regime={view.regime} separateCalendar />
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  )
}
