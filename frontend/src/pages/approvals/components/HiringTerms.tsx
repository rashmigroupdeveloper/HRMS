import { ReplacementComparison } from '@/pages/onboarding/components/ReplacementComparison'
import { Check, FileText } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { client } from '@/lib/orpc'
import { formatDate, formatDateTime, openPdf } from '@/lib/utils'
import { hiringMoney, type HiringReview } from './hiring-review'

const months = (value: number | null) => value === null ? 'Not set' : `${value} ${value === 1 ? 'month' : 'months'}`

// The same terms are reviewed individually and in a selected batch.
export function HiringTerms({ row }: { row: HiringReview }) {
  const [loiError, setLoiError] = useState<string | null>(null)
  // the monthly breakup's sum, to the paisa (the user, 2026-12-13)
  const monthlyTotal = Math.round(row.pay.lines.reduce((sum, l) => sum + l.monthly, 0) * 100) / 100
  const terms = [
    ['Work location', row.terms.location ?? 'Not set'], ['Offer valid until', formatDate(row.terms.validUntil)],
    ...(row.terms.trainingMonths !== null ? [['Training', months(row.terms.trainingMonths)], ['Notice · training', months(row.terms.noticeTraining)]] : []),
    ['Probation', months(row.terms.probationMonths)], ['Contract ends', formatDate(row.terms.contractEnd)],
    ['Notice · probation', months(row.terms.noticeProbation)], ['Notice · confirmed', months(row.terms.noticeConfirmed)],
  ]
  return <>
    {/* the LOI the review was sent with (the user, 2026-12-13: every reviewer may open it) */}
    {row.loi&&<div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm"><FileText className="size-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1 break-words"><span className="text-xs text-muted-foreground">Letter of Intent · </span>{row.loi.name}</span><Button variant="secondary" size="sm" onClick={()=>{setLoiError(null);void openPdf(()=>client.candidates.recruitment.loiPreview({requestId:row.requestId}),setLoiError)}}>View LOI</Button>{loiError&&<p className="w-full text-xs text-negative-ink">{loiError}</p>}</div>}
    {row.approvedPosition&&<p className="text-xs text-muted-foreground">{row.approvedPosition.title} · {row.approvedPosition.reference} · {row.hiringReason==='REPLACEMENT'?'Replacement':'New position'}</p>}
    {row.replacementComparison&&<ReplacementComparison comparison={row.replacementComparison}/>}
    <section><h3 className="mb-3 text-sm font-semibold">Employment terms</h3><dl className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-3">{terms.map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-sm">{value}</dd></div>)}</dl></section>
    <details className="border-y border-border/60 py-3"><summary className="min-h-9 cursor-pointer content-center text-sm font-medium">Compensation breakdown</summary>{row.pay.lines.length ? <dl className="mt-3 space-y-2">{row.pay.lines.map(l => <div key={l.name} className="flex justify-between gap-4 text-sm"><dt className="min-w-0 break-words">{l.name}<span className="ml-1 text-xs text-muted-foreground">/ month</span></dt><dd className="shrink-0 tabular-nums">{hiringMoney(l.monthly, row.pay.currency)}</dd></div>)}<div className="flex justify-between gap-4 border-t border-border/60 pt-2 text-sm font-semibold"><dt>Total<span className="ml-1 text-xs font-normal text-muted-foreground">/ month</span></dt><dd className="shrink-0 tabular-nums">{hiringMoney(monthlyTotal, row.pay.currency)}</dd></div></dl> : <p className="mt-2 text-xs text-muted-foreground">Only annual CTC is recorded for this proposal.</p>}</details>
    {row.pay.stages.length > 0 && <section><h3 className="mb-2 text-sm font-semibold">Pay at each stage</h3><dl className="space-y-1.5">{[{ label: row.terms.trainingMonths !== null ? 'During training' : 'During probation', annual: row.pay.annual, performance: row.pay.performance }, ...row.pay.stages.map(s => ({ label: s.stage === 'PROBATION' ? 'During probation' : 'After confirmation', annual: s.annual, performance: s.performance }))].map(s => <div key={s.label} className="flex justify-between gap-4 text-sm"><dt>{s.label}</dt><dd className="shrink-0 tabular-nums">{hiringMoney(s.annual, row.pay.currency)} a year{s.performance ? ` + ${hiringMoney(s.performance, row.pay.currency)}` : ''}</dd></div>)}</dl></section>}
    <section><h3 className="text-sm font-semibold">Prior sign-offs</h3>{row.decisions.length ? <ol className="mt-2 space-y-2">{row.decisions.map((d, i) => <li key={i} className="flex gap-2 text-xs"><Check className="mt-0.5 size-3.5 shrink-0 text-positive-ink" aria-hidden /><div><p className="font-medium">{d.stages.join(' + ')} · {d.actorName}</p><p className="mt-0.5 text-muted-foreground">{formatDateTime(new Date(d.at))}</p></div></li>)}</ol> : <p className="mt-1 text-xs text-muted-foreground">You are the first reviewer after HR submission.</p>}</section>
  </>
}
