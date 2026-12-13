import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileText } from 'lucide-react'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { PayslipListSkeleton } from '@/components/skeletons/pay-career/PayslipListSkeleton'
import { Button } from '@/components/ui/button'
import { client, orpc } from '@/lib/orpc'
import { formatDate, openPdf } from '@/lib/utils'

// the section's heading and note - the skeleton draws the list only (they stay real while it loads)
const PAYSLIPS_TITLE = 'Payslips'
const PAYSLIPS_NOTE = 'Each month’s payslip shows here once HR releases it.'
const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

// "Payslips" of Pay & career in self-service (payroll stage 6): one's own payslips, newest month first - a month just
// released shows "Being made" until the payslip is ready (a few minutes). Opens the PDF as it was made; it shows the full
// bank account number and PAN, so it is never e-mailed - only a link is.
export function MyPayslipsView() {
  const query = useQuery(orpc.payroll.payslips.mine.queryOptions())
  const [error, setError] = useState<string | null>(null)
  const [year, setYear] = useState<number | null>(null)
  const [month, setMonth] = useState<number | null>(null)
  const items = query.data ?? []
  const years = [...new Set(items.map(p => p.payMonth.getUTCFullYear()))]
  const activeYear = year !== null && years.includes(year) ? year : years[0]
  const inYear = items.filter(p => p.payMonth.getUTCFullYear() === activeYear)
  const visible = month === null ? (year === null ? items : inYear) : inYear.filter(p => p.payMonth.getUTCMonth() === month)
  return (
    <section className="space-y-3 surface-card p-3 shadow-card sm:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-base font-medium">{PAYSLIPS_TITLE}</h2>
        <p className="text-xs text-muted-foreground">{PAYSLIPS_NOTE}</p>
      </div>
      <FormError error={query.error} />
      {query.isPending ? (
        <PayslipListSkeleton label="Loading your payslips" />
      ) : items.length === 0 ? (
        !query.error && <EmptyState className="py-6" title="No payslips yet" hint="A month’s payslip shows here once its pay run is approved and HR releases the payslips." />
      ) : (
        <>
          <div className="rounded-3xl bg-hero p-4 text-hero-foreground">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {years.map(y => (
                  <button type="button" key={y} aria-pressed={activeYear === y} onClick={() => { setYear(y); setMonth(null) }}
                    className="rounded-full bg-white/10 px-4 py-2 text-sm aria-pressed:bg-gold aria-pressed:text-gold-foreground">{y}</button>
                ))}
              </div>
              <span className="text-sm">{inYear.filter(p => p.id !== null).length} of {inYear.length} ready in {activeYear}</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 xl:grid-cols-12">
              {Array.from({ length: 12 }, (_, i) => {
                const slips = inYear.filter(p => p.payMonth.getUTCMonth() === i)
                const ready = slips.some(p => p.id !== null)
                const label = new Date(Date.UTC(activeYear, i)).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })
                return (
                  <button key={i} type="button" aria-pressed={month === i} disabled={!slips.length} onClick={() => setMonth(month === i ? null : i)}
                    className="ess-month flex flex-col items-center gap-2 rounded-2xl bg-white/10 py-3 text-sm enabled:hover:bg-white/20 disabled:opacity-40 aria-pressed:bg-gold aria-pressed:text-gold-foreground">
                    {label}<span aria-hidden className={month === i ? 'size-1.5 rounded-full bg-hero' : ready ? 'size-1.5 rounded-full bg-gold' : 'size-1.5 rounded-full border'} />
                    <span className="sr-only">{!slips.length ? 'Unavailable' : ready ? 'Ready' : 'Being made'}</span>
                  </button>
                )
              })}
            </div>
          </div>
          {(month !== null || year !== null) && <Button variant="secondary" size="sm" onClick={() => { setYear(null); setMonth(null) }}>Show all payslips</Button>}
          <ul key={month} className="ess-reveal divide-y">
            {visible.map((p) => {
              const details = `${formatDate(p.payFrom)} – ${formatDate(p.payTo)} · ${p.company.name} · ${p.employeeCode}`
              // one line a row on every screen (the period first; the rest cut short on a phone, whole on hover)
              return (
                <li key={p.personId} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="font-medium">{MONTH.format(p.payMonth)}</p>
                    <p className="truncate text-xs text-muted-foreground tabular-nums" title={details}>{details}</p>
                  </div>
                  {p.id !== null ? (
                    <Button variant="secondary" size="sm" className="min-h-9 shrink-0 gap-1.5 rounded-full" onClick={() => void openPdf(() => client.payroll.payslips.downloadMine({ id: p.id! }), setError)}>
                      <FileText className="size-4" aria-hidden />Open
                    </Button>
                  ) : (
                    <span className="shrink-0 text-xs text-muted-foreground" title="Ready in a few minutes">Being made</span>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}
      {error && <p role="alert" className="text-xs text-negative-ink">{error}</p>}
    </section>
  )
}
