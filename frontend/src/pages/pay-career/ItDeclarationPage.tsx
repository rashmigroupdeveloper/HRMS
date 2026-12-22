import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { ArrowLeft, Pencil } from 'lucide-react'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { SegmentedControl } from '@/components/SegmentedControl'
import { ItDeclarationSkeleton } from '@/components/skeletons/pay-career/ItDeclarationSkeleton'
import { TaxDeclarationDrawer, TaxDeclarationSummary } from '@/components/TaxDeclaration'
import { Button } from '@/components/ui/button'
import { orpc } from '@/lib/orpc'
import { formatDate, formatDoneBy, formatMoney, todayDay } from '@/lib/utils'
import { DECLARATION_NOTE, IT_DECLARATION, IT_FACTS, IT_NOTE, IT_TITLE, REGIME_NAME, nextTaxYear, taxYearLabel, taxYearOf } from '@/pages/payroll/components/tax-labels'

const inr = (amount: number) => formatMoney(amount, 'INR')

// The IT declaration (/ess/it-declaration - the user, 2026-12-22: the declaration moved out of Pay & career › Income tax
// to a page of its own, and made "proper"): what one claims against income tax for the current tax year or the next -
// each line with the details its head asks for (policy number, insured person, paid on...), every save confirmed with
// the verification statement - and, in the proof period, the proofs with the head's checklist ticked. On top: the regime
// (chosen in Pay & career › Income tax), one's age (the senior citizens' limits go by the age on 31 March), the proof
// period and when the declaration was last confirmed. Self-service only; the tax sheet stays in Pay & career.
export function ItDeclarationPage() {
  const current = taxYearOf(todayDay())
  const [which, setWhich] = useState<'current' | 'next'>('current')
  const taxYearFrom = which === 'current' ? current : nextTaxYear(current)
  const [editing, setEditing] = useState(false)
  const queryClient = useQueryClient()
  // (without the tax sheets - they are worked out on Pay & career)
  const options = orpc.payroll.taxDeclarations.mine.queryOptions({ input: { taxYearFrom, sheets: false } })
  const query = useQuery(options)
  const saved = (data: NonNullable<typeof query.data>) => {
    queryClient.setQueryData(options.queryKey, data)
    // Pay & career's Income tax works its sheet out from the declaration
    void queryClient.invalidateQueries({ queryKey: orpc.payroll.taxDeclarations.mine.key() })
  }
  const save = useMutation({ ...orpc.payroll.taxDeclarations.saveMine.mutationOptions(), onSuccess: saved })
  const attach = useMutation({ ...orpc.payroll.taxDeclarations.uploadProof.mutationOptions(), onSuccess: (data) => saved(data as NonNullable<typeof query.data>) })
  const detach = useMutation({ ...orpc.payroll.taxDeclarations.deleteProof.mutationOptions(), onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.payroll.taxDeclarations.mine.key() }) })
  const view = query.data
  const busy = attach.isPending || detach.isPending
  const typed = view ? view.claims.reduce((sum, c) => sum + c.amount, 0) : 0
  const yearEnd = new Date(Date.UTC(taxYearFrom.getUTCFullYear() + 1, 2, 31))
  return (
    <div className="space-y-4">
      <Link to="/ess/pay-career?view=tax" className="-ml-1 inline-flex min-h-9 items-center gap-1.5 rounded-full px-1 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        <ArrowLeft className="size-4" aria-hidden />Pay &amp; career
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="page-title flex items-center gap-2">{IT_TITLE}<InfoTip label="About the IT declaration">{IT_NOTE}</InfoTip></h1>
        <SegmentedControl
          label="Tax year"
          tone="hero"
          value={which}
          onChange={(value) => { if (!busy) setWhich(value) }}
          options={[{ value: 'current', label: taxYearLabel(current) }, { value: 'next', label: taxYearLabel(nextTaxYear(current)) }]}
        />
      </div>
      <FormError error={query.error ?? attach.error ?? detach.error} />
      {query.isPending ? (
        <ItDeclarationSkeleton label="Loading your declaration" />
      ) : view ? (
        <div key={which} className="ess-reveal grid items-start gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
          <section aria-label="Where it stands" className="surface-card grid gap-4 p-4 shadow-card sm:grid-cols-2 sm:p-5 lg:grid-cols-1">
            <div className="space-y-0.5">
              <h2 className="text-xs text-muted-foreground">{IT_FACTS.regime}</h2>
              <p className="text-lg leading-7">{REGIME_NAME[view.regime]}</p>
              <p className="text-xs text-muted-foreground">
                {view.choice.open ? <>Change it until {formatDate(view.choice.to)} in <Link to="/ess/pay-career?view=tax" className="underline underline-offset-2 hover:text-foreground">Income tax</Link>.</> : view.regime === 'NEW' ? 'Most claims count only in the old regime.' : 'Every claim below counts.'}
              </p>
            </div>
            <div className="space-y-0.5">
              <h2 className="text-xs text-muted-foreground">{IT_FACTS.age}</h2>
              <p className="text-lg leading-7 tabular-nums">{view.age.today ?? '—'}</p>
              {view.age.atYearEnd !== null && <p className="text-xs text-muted-foreground">{view.age.atYearEnd} on {formatDate(yearEnd)}{view.age.atYearEnd >= 60 && ' - a senior citizen for this tax year'}</p>}
            </div>
            <div className="space-y-0.5">
              <h2 className="text-xs text-muted-foreground">{IT_FACTS.proof}</h2>
              <p className="text-lg leading-7">{view.proof.from ? `${formatDate(view.proof.from)} – ${formatDate(view.proof.to)}` : 'Not set yet'}</p>
              <p className="text-xs text-muted-foreground">
                {view.proof.due ? 'Over - only what HR accepted counts now.' : view.proof.open ? 'Attach a proof to each line. Your declaration is locked - ask HR to correct a line.' : view.proof.from ? 'You can change your declaration until it starts.' : 'Until HR sets it, what you declare counts as typed.'}
              </p>
            </div>
            <div className="space-y-0.5">
              <h2 className="text-xs text-muted-foreground">{IT_FACTS.confirmed}</h2>
              <p className="text-lg leading-7">{view.verification ? formatDate(view.verification.at) : 'Not yet'}</p>
              {view.verification && <p className="text-xs break-words text-muted-foreground">{view.verification.byEmployee ? formatDoneBy(view.verification.at, null) : `From your paper form, ${formatDoneBy(view.verification.at, view.verification.by)}`}</p>}
            </div>
          </section>
          <section aria-labelledby="it-declaration" className="surface-card min-w-0 space-y-4 p-4 shadow-card sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 id="it-declaration" className="text-lg tracking-tight">{IT_DECLARATION}</h2>
                <p className="text-xs text-muted-foreground tabular-nums">{view.claims.length ? `${view.claims.length} ${view.claims.length === 1 ? 'line' : 'lines'} · ${inr(typed)}` : 'Nothing typed yet'}{view.rents.length > 0 && ` · rent for ${view.rents.length === 1 ? 'one stretch' : `${view.rents.length} stretches`}`}</p>
              </div>
              {view.canDeclare && !view.proof.locked && view.heads.some((h) => h.kind !== 'PAYROLL_ONLY') && (
                <Button variant="gold" className="h-10 gap-1.5 rounded-full px-4" onClick={() => { save.reset(); setEditing(true) }}><Pencil className="size-4" aria-hidden />Edit declaration</Button>
              )}
            </div>
            <TaxDeclarationSummary
              view={view}
              actions={view.proof.open ? { attach: (line, file, confirmed) => attach.mutate({ ...line, file, confirmed }), remove: (id) => detach.mutate({ id }), removable: (line) => line.review.status === 'PENDING', busy } : {}}
            />
            <p className="border-t pt-3 text-xs text-muted-foreground">{DECLARATION_NOTE}</p>
          </section>
        </div>
      ) : null}
      {editing && view && (
        <TaxDeclarationDrawer view={view} who="My declaration" pending={save.isPending} saved={save.isSuccess} error={save.error} onSave={(input) => save.mutate(input)} onClose={() => setEditing(false)} />
      )}
    </div>
  )
}
