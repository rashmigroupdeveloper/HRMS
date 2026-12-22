import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { FormError } from '@/components/FormError'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { client, orpc } from '@/lib/orpc'
import { Copy } from 'lucide-react'
import { downloadFile, formatDate, formatMoney, fromDateInput } from '@/lib/utils'
import { MONTH_YEAR, REVIEW, taxYearLabel, type ReviewStatus } from './tax-labels'

// HR's review of an employee's declaration against the proofs (payroll stage 7, the tax year part 2): each line accepted
// in full, in part (the amount that counts - a rent row: the rent a month - with the reason), rejected (with the reason)
// or left to review. After the proof period only what is accepted here counts in the monthly tax.

type PersonView = Awaited<ReturnType<typeof client.payroll.taxDeclarations.get>>
// (`answers`: the details the line gave, "Policy number POL-1 · Paid on 5 Jun 2026" - the user, 2026-12-22)
type Row = { key: string; kind: 'claim' | 'rent'; id: number; title: string; detail: string; answers: string; declared: number; unit: string; proofs: PersonView['claims'][number]['proofs']; status: ReviewStatus; amount: string; note: string }
const inr = (amount: number) => formatMoney(amount, 'INR')
const STATUSES = Object.keys(REVIEW) as ReviewStatus[]

export function TaxReviewDrawer({ view, saved, close }: { view: PersonView; saved: (data: PersonView) => void; close: () => void }) {
  const headName = (id: number) => view.heads.find((h) => h.id === id)?.name ?? ''
  const answersOf = (c: PersonView['claims'][number]) =>
    (view.heads.find((h) => h.id === c.headId)?.fields ?? [])
      .flatMap((f) => {
        const value = c.details.find((d) => d.fieldId === f.id)?.value
        return value ? [`${f.label} ${f.type === 'DATE' || f.type === 'PAID_ON' ? formatDate(fromDateInput(value)) : value}`] : []
      })
      .join(' · ')
  const [rows, setRows] = useState<Row[]>(() => [
    ...view.claims.map((c): Row => ({ key: `c${c.id}`, kind: 'claim', id: c.id, title: c.description, detail: headName(c.headId), answers: answersOf(c), declared: c.amount, unit: 'for the year', proofs: c.proofs, status: c.review.status, amount: c.review.status === 'PARTLY' ? String(c.review.acceptedAmount ?? '') : '', note: c.review.note ?? '' })),
    ...view.rents.map((r): Row => ({ key: `r${r.id}`, kind: 'rent', id: r.id, title: `Rent, ${MONTH_YEAR.format(r.fromMonth)} – ${MONTH_YEAR.format(r.toMonth)}`, detail: `${r.landlordName}${r.inListedCity ? ' · listed city' : ''}`, answers: '', declared: r.monthlyRent, unit: 'a month', proofs: r.proofs, status: r.review.status, amount: r.review.status === 'PARTLY' ? String(r.review.acceptedAmount ?? '') : '', note: r.review.note ?? '' })),
  ])
  const [initial] = useState(() => new Map(rows.map((r) => [r.key, JSON.stringify([r.status, r.amount, r.note])])))
  const [fileError, setFileError] = useState<string | null>(null)
  const save = useMutation({ ...orpc.payroll.taxDeclarations.review.mutationOptions(), onSuccess: saved })
  const set = (key: string, patch: Partial<Row>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const changed = rows.filter((r) => JSON.stringify([r.status, r.amount, r.note]) !== initial.get(r.key))
  const ok = (r: Row) =>
    (r.status !== 'PARTLY' || (/^\d+$/.test(r.amount.trim()) && Number(r.amount) > 0 && Number(r.amount) < r.declared)) && ((r.status !== 'PARTLY' && r.status !== 'REJECTED') || r.note.trim().length >= 3)
  const valid = changed.length > 0 && changed.every(ok)
  const decision = (r: Row) => ({ id: r.id, status: r.status, ...(r.status === 'PARTLY' && { acceptedAmount: Number(r.amount) }), ...((r.status === 'PARTLY' || r.status === 'REJECTED') && { note: r.note.trim() }) })
  const submit = () => {
    if (!valid || save.isPending) return
    save.mutate({ employeeCode: view.employee.employeeCode, taxYearFrom: view.taxYearFrom, claims: changed.filter((r) => r.kind === 'claim').map(decision), rents: changed.filter((r) => r.kind === 'rent').map(decision) })
  }
  return (
    <FormDrawer
      onClose={close}
      closed={save.isSuccess}
      dirty={changed.length > 0 && !save.isSuccess}
      width={640}
      title={`Review · ${view.employee.name}`}
      description={`The declaration of ${taxYearLabel(view.taxYearFrom)} against its proofs. After the proof period only what is accepted here counts in the monthly tax.`}
      footer={<><DrawerCancel /><Button disabled={!valid || save.isPending} onClick={submit}>{save.isPending ? 'Saving…' : 'Save the review'}</Button></>}
    >
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={save.isPending} className="space-y-3">
          {!rows.length && <p className="text-sm text-muted-foreground">Nothing is declared - there is nothing to review.</p>}
          {rows.map((r) => (
            <div key={r.key} className="space-y-2 rounded-xl bg-surface-2/40 p-2.5 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className="min-w-0 font-medium break-words">{r.title}<span className="ml-1.5 text-xs font-normal text-muted-foreground">{r.detail}</span></p>
                <p className="shrink-0 tabular-nums">{inr(r.declared)} <span className="text-xs text-muted-foreground">{r.unit}</span></p>
              </div>
              {r.answers && <p className="text-xs break-words text-muted-foreground">{r.answers}</p>}
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {r.proofs.length ? r.proofs.map((proof) => (
                  <span key={proof.id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-card px-2 py-0.5">
                    <button type="button" className="truncate underline underline-offset-2" title={proof.confirmedChecklist.length ? `Ticked: ${proof.confirmedChecklist.join('; ')}` : undefined} onClick={() => void downloadFile(() => client.payroll.taxDeclarations.downloadProof({ id: proof.id }), setFileError)}>{proof.fileName}</button>
                    {(proof.sameFile.ownLines > 0 || proof.sameFile.otherEmployees > 0) && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-warning-ink">
                        <Copy className="size-3" aria-hidden />
                        {[proof.sameFile.ownLines > 0 && 'also on another line', proof.sameFile.otherEmployees > 0 && `also from ${proof.sameFile.otherEmployees} other ${proof.sameFile.otherEmployees === 1 ? 'employee' : 'employees'}`].filter(Boolean).join(', ')}
                      </span>
                    )}
                  </span>
                )) : <span className="text-muted-foreground">No proof attached</span>}
              </div>
              <div className="grid gap-2 sm:grid-cols-[11rem_9rem_minmax(0,1fr)]">
                <NativeSelect aria-label={`${r.title}: decision`} className="w-full [&_select]:h-8" value={r.status} onChange={(e) => set(r.key, { status: e.target.value as ReviewStatus })}>
                  {STATUSES.map((status) => <NativeSelectOption key={status} value={status}>{REVIEW[status][0]}</NativeSelectOption>)}
                </NativeSelect>
                {r.status === 'PARTLY' ? <Input aria-label={`${r.title}: accepted amount`} placeholder={`Accepted ₹ ${r.unit}`} className="h-8 tabular-nums" inputMode="numeric" value={r.amount} onChange={(e) => set(r.key, { amount: e.target.value })} /> : <span />}
                {(r.status === 'PARTLY' || r.status === 'REJECTED') && <Input aria-label={`${r.title}: reason`} placeholder="Why (the employee sees it)" className="h-8" maxLength={500} value={r.note} onChange={(e) => set(r.key, { note: e.target.value })} />}
              </div>
              {r.status === 'PARTLY' && r.amount.trim() !== '' && !ok({ ...r, note: 'ok!' }) && <p className="text-xs text-warning-ink">Accepted in part is more than 0 and less than {inr(r.declared)} - choose “Accepted” for the whole amount.</p>}
            </div>
          ))}
        </fieldset>
        {fileError && <p role="alert" className="text-sm text-negative-ink">{fileError}</p>}
        <FormError error={save.error} />
      </form>
    </FormDrawer>
  )
}
