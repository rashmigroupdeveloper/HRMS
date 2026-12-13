import { TaxYearOverview } from './TaxYearOverview'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { FormError } from '@/components/FormError'
import { SegmentedControl } from '@/components/SegmentedControl'
import { MyTaxSkeleton } from '@/components/skeletons/pay-career/MyTaxSkeleton'
import { TaxDeclarationDrawer, TaxDeclarationSummary } from '@/components/TaxDeclaration'
import { TaxSheet } from '@/components/TaxSheet'
import { Button } from '@/components/ui/button'
import { orpc } from '@/lib/orpc'
import { formatDate, formatDoneBy, todayDay } from '@/lib/utils'
import { DECLARATION_CARD, DECLARATION_NOTE, MY_TAX_NOTE, MY_TAX_TITLE, REGIME_CARD, REGIME_NAME, SHEET_CARD, nextTaxYear, taxYearLabel, taxYearOf } from '@/pages/payroll/components/tax-labels'

// "Income tax" of Pay & career in self-service (payroll stage 7, the tax year): one's regime for the tax year - chosen
// here while the period HR opened is running - what one declares against income tax (typed claims, rent), and how the
// monthly tax is worked out, both regimes side by side. For the current tax year or the next one.
export function MyTaxView() {
  const current = taxYearOf(todayDay())
  const [which, setWhich] = useState<'current' | 'next'>('current')
  const taxYearFrom = which === 'current' ? current : nextTaxYear(current)
  const [editing, setEditing] = useState(false)
  const queryClient = useQueryClient()
  const options = orpc.payroll.taxDeclarations.mine.queryOptions({ input: { taxYearFrom } })
  const query = useQuery(options)
  // (both answer with the view as it is now)
  const choose = useMutation({ ...orpc.payroll.taxDeclarations.chooseRegime.mutationOptions(), onSuccess: (data) => queryClient.setQueryData(options.queryKey, data) })
  const save = useMutation({ ...orpc.payroll.taxDeclarations.saveMine.mutationOptions(), onSuccess: (data) => queryClient.setQueryData(options.queryKey, data) })
  // proofs (part 2): attached and removed inside the proof period
  const attach = useMutation({ ...orpc.payroll.taxDeclarations.uploadProof.mutationOptions(), onSuccess: (data) => queryClient.setQueryData(options.queryKey, data as typeof query.data) })
  const detach = useMutation({ ...orpc.payroll.taxDeclarations.deleteProof.mutationOptions(), onSuccess: () => queryClient.invalidateQueries({ queryKey: options.queryKey }) })
  const view = query.data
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
          onChange={(value) => { if (!choose.isPending && !attach.isPending && !detach.isPending) { choose.reset(); setWhich(value) } }}
          options={[{ value: 'current', label: taxYearLabel(current) }, { value: 'next', label: taxYearLabel(nextTaxYear(current)) }]}
        />
      </div>
      <FormError error={query.error ?? choose.error ?? attach.error ?? detach.error} />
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
              <div className="tax-declaration surface-card space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-lg tracking-tight">{DECLARATION_CARD}</h3>
                  {view.canDeclare && !view.proof.locked && view.heads.some((h) => h.kind !== 'PAYROLL_ONLY') && <Button variant="secondary" size="sm" className="gap-1.5 rounded-full" onClick={() => { save.reset(); setEditing(true) }}><Pencil className="size-3.5" aria-hidden />Edit declaration</Button>}
                </div>
                <TaxDeclarationSummary
                  view={view}
                  actions={view.proof.open ? { attach: (line, file) => attach.mutate({ ...line, file }), remove: (id) => detach.mutate({ id }), removable: (line) => line.review.status === 'PENDING', busy: attach.isPending || detach.isPending } : {}}
                />
                <p className="text-xs text-muted-foreground">
                  {view.proof.due
                    ? `The proof period ended on ${formatDate(view.proof.to)} - only what HR accepted counts in your tax now.`
                    : view.proof.open
                      ? `Proof period until ${formatDate(view.proof.to)}: attach a proof (PDF, JPG or PNG) to each line. Your declaration is locked - ask HR to correct a line. After that day only what HR accepted counts.`
                      : view.proof.from
                        ? `${DECLARATION_NOTE} Proofs are attached from ${formatDate(view.proof.from)} to ${formatDate(view.proof.to)}.`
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
      {editing && view && (
        <TaxDeclarationDrawer view={view} who="My declaration" pending={save.isPending} saved={save.isSuccess} error={save.error} onSave={(input) => save.mutate(input)} onClose={() => setEditing(false)} />
      )}
    </section>
  )
}
