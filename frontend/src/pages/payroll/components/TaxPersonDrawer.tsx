import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardCheck, Pencil } from 'lucide-react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { TaxPersonSkeleton } from '@/components/skeletons/payroll/TaxPersonSkeleton'
import { TaxDeclarationDrawer, TaxDeclarationSummary } from '@/components/TaxDeclaration'
import { TaxSheet } from '@/components/TaxSheet'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { type client, orpc } from '@/lib/orpc'
import { formatDate, formatDoneBy } from '@/lib/utils'
import { TaxReviewDrawer } from './TaxReviewDrawer'
import { PERSON_DECLARATION, REGIME_CARD, REGIME_NAME, SHEET_CARD, SHEET_HIDDEN_NOTE, taxYearLabel, type Regime } from './tax-labels'

type PersonView = Awaited<ReturnType<typeof client.payroll.taxDeclarations.get>>

// One person's income tax of a tax year in Payroll › Income tax (payroll stage 7): their regime, what they declared and -
// with Salary View over the company - the tax sheet. With Payroll Edit over the whole company (never one's own): set the
// regime with a reason, or enter a paper declaration for them.
export function TaxPersonDrawer({ employeeCode, taxYearFrom, close }: { employeeCode: string; taxYearFrom: Date; close: () => void }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'regime' | 'review'>('view')
  const queryClient = useQueryClient()
  const options = orpc.payroll.taxDeclarations.get.queryOptions({ input: { employeeCode, taxYearFrom } })
  const query = useQuery(options)
  const done = (data: PersonView) => {
    queryClient.setQueryData(options.queryKey, data)
    void queryClient.invalidateQueries({ queryKey: orpc.payroll.taxDeclarations.list.key() })
  }
  const save = useMutation({ ...orpc.payroll.taxDeclarations.save.mutationOptions(), onSuccess: done })
  // proofs (part 2): HR attaches a paper proof for the employee, or removes one
  const attach = useMutation({ ...orpc.payroll.taxDeclarations.uploadProof.mutationOptions(), onSuccess: (data) => done(data as PersonView) })
  const detach = useMutation({ ...orpc.payroll.taxDeclarations.deleteProof.mutationOptions(), onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.payroll.taxDeclarations.key() }) })
  const view = query.data
  if (mode === 'edit' && view) {
    return (
      <TaxDeclarationDrawer
        view={view}
        who={`${view.employee.name} · ${view.employee.employeeCode}`}
        byHr
        pending={save.isPending}
        saved={save.isSuccess}
        error={save.error}
        onSave={(input) => save.mutate({ employeeCode, ...input })}
        onClose={() => { save.reset(); setMode('view') }}
      />
    )
  }
  if (mode === 'review' && view) return <TaxReviewDrawer view={view} saved={done} close={() => setMode('view')} />
  const lines = view ? view.claims.length + view.rents.length : 0
  return (
    <FormDrawer onClose={close} width={640} title={view ? `${view.employee.name} · ${view.employee.employeeCode}` : employeeCode} description={`Income tax, ${taxYearLabel(taxYearFrom)}`}>
      <FormError error={query.error ?? attach.error ?? detach.error} />
      {query.isPending ? (
        <TaxPersonSkeleton label="Loading the declaration" />
      ) : view && (
        <div className="space-y-4 text-sm">
          <section className="space-y-1.5">
            <h3 className="text-xs font-medium text-muted-foreground">{REGIME_CARD}</h3>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-lg leading-6">{REGIME_NAME[view.regime]}</p>
              {view.canEdit && <Button variant="secondary" size="sm" className="rounded-full" onClick={() => setMode('regime')}>Set the regime</Button>}
            </div>
            <p className="text-xs break-words text-muted-foreground">
              {view.regimeChoice
                ? `${view.regimeChoice.byEmployee ? 'Chosen by the employee' : 'Set by HR'}, ${formatDoneBy(view.regimeChoice.at, view.regimeChoice.byEmployee ? null : view.regimeChoice.by)}${view.regimeChoice.note ? ` - ${view.regimeChoice.note}` : ''}`
                : 'No choice made - the new regime applies.'}
            </p>
          </section>
          <section className="space-y-2">
            <div className="flex h-8 items-center justify-between gap-3">
              <h3 className="text-xs font-medium text-muted-foreground">{PERSON_DECLARATION}</h3>
              <div className="flex gap-1.5">
                {view.canEdit && lines > 0 && <Button variant="secondary" size="sm" className="gap-1.5 rounded-full" onClick={() => setMode('review')}><ClipboardCheck className="size-3.5" aria-hidden />Review</Button>}
                {view.canEdit && view.heads.some((h) => h.kind !== 'PAYROLL_ONLY') && <Button variant="secondary" size="sm" className="gap-1.5 rounded-full" onClick={() => { save.reset(); setMode('edit') }}><Pencil className="size-3.5" aria-hidden />Edit</Button>}
              </div>
            </div>
            <TaxDeclarationSummary view={view} actions={view.canEdit ? { attach: (line, file, confirmed) => attach.mutate({ employeeCode, ...line, file, confirmed }), remove: (id) => detach.mutate({ id }), busy: attach.isPending || detach.isPending } : {}} />
            {/* who confirmed the declaration last, and the age that decides the senior limits (the user, 2026-12-22) */}
            <p className="text-xs break-words text-muted-foreground">
              {view.verification ? `Confirmed ${view.verification.byEmployee ? 'by the employee' : 'from the signed paper form'}, ${formatDoneBy(view.verification.at, view.verification.byEmployee ? null : view.verification.by)}` : lines > 0 ? 'Not confirmed - saved before the confirmation was asked for.' : null}
              {view.age.atYearEnd !== null && `${view.verification || lines > 0 ? ' · ' : ''}Age on 31 March: ${view.age.atYearEnd}`}
            </p>
            {view.proof.from && <p className="text-xs text-muted-foreground">Proof period {formatDate(view.proof.from)} to {formatDate(view.proof.to)}{view.proof.due ? ' - over: only what is accepted counts now.' : view.proof.open ? ' - running: what is declared still counts until its last day.' : '.'}</p>}
          </section>
          <section className="space-y-2">
            <h3 className="text-xs font-medium text-muted-foreground">{SHEET_CARD}</h3>
            {view.sheets ? <TaxSheet sheets={view.sheets} regime={view.regime} /> : <p className="text-xs text-muted-foreground">{SHEET_HIDDEN_NOTE}</p>}
          </section>
        </div>
      )}
      {mode === 'regime' && view && <RegimeDialog employeeCode={employeeCode} taxYearFrom={taxYearFrom} current={view.regime} oldReady={view.ready.oldRegime} name={view.employee.name} saved={done} close={() => setMode('view')} />}
    </FormDrawer>
  )
}

// HR sets or changes someone's regime, with the reason (outside the choice period too)
function RegimeDialog({ employeeCode, taxYearFrom, current, oldReady, name, saved, close }: { employeeCode: string; taxYearFrom: Date; current: Regime; oldReady: boolean; name: string; saved: (data: PersonView) => void; close: () => void }) {
  const [regime, setRegime] = useState<Regime>(current === 'OLD' ? 'NEW' : 'OLD')
  const [note, setNote] = useState('')
  const save = useMutation({ ...orpc.payroll.taxDeclarations.setRegime.mutationOptions(), onSuccess: (data) => { saved(data); close() } })
  // (the old regime before its figures of the tax year exist would only get the pay held)
  const blocked = regime === 'OLD' && !oldReady
  const valid = note.trim().length >= 3 && !blocked
  return (
    <FormDialog onOpenChange={() => { if (!save.isPending) close() }} dirty={!!note.trim() && !save.isSuccess} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Set the tax regime</DialogTitle>
        <DialogDescription>{name}, {taxYearLabel(taxYearFrom)}. It counts from the next “Work out pay”; approved months do not change.</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid && !save.isPending) save.mutate({ employeeCode, taxYearFrom, regime, note: note.trim() }) }}>
        <fieldset disabled={save.isPending} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="tax-regime">Regime</Label>
            <NativeSelect id="tax-regime" className="w-full [&_select]:h-9" value={regime} onChange={(e) => setRegime(e.target.value as Regime)}>
              {(Object.keys(REGIME_NAME) as Regime[]).map((r) => <NativeSelectOption key={r} value={r}>{REGIME_NAME[r]}{r === current ? ' (now)' : ''}</NativeSelectOption>)}
            </NativeSelect>
            {blocked && <p className="text-xs text-warning-ink">The old regime cannot be set for this tax year yet - its standard deduction, rebate and slabs have to be entered on Payroll › Statutory settings first.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tax-regime-note">Why</Label>
            <Textarea id="tax-regime-note" rows={2} placeholder="e.g. Asked on a paper form on 12 June" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </fieldset>
        <FormError error={save.error} />
        <DialogFooter><DialogCancel disabled={save.isPending} /><Button type="submit" disabled={!valid || save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button></DialogFooter>
      </form>
    </FormDialog>
  )
}
