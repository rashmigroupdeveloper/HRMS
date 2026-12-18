import { ArrowUpRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { CompanyLogo } from '@/components/CompanyLogo'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { type client } from '@/lib/orpc'
import { cn, formatDate } from '@/lib/utils'
import { COMPANIES_HINT, COMPANIES_TITLE, COMPANY_COLUMNS, HERO_FIGURE, HERO_STATES, MONTH_FIGURES_HINT, NO_RUN, monthLabel, runState } from './payroll-labels'

type Run = Awaited<ReturnType<typeof client.payroll.list>>['items'][number]
type Company = Awaited<ReturnType<typeof client.payroll.setup>>['companies'][number]

// The pay month in focus on the Payroll page (redesigned 2026-12-18 in the Workforce page's language): the attendance
// month that ended last. Its companies (payroll.setup - India payroll, whole company in the role's scope), their regular
// runs of the month (payroll.list), and - when the board is there - each company's people on the rolls (by legal company).
// Only counts and states: amounts stay on the run's page (Salary access). Keep PayrollDeskSkeleton in step.
export type PayMonth = { month: Date; from: Date; to: Date; companies: Company[]; runs: Run[]; onRolls: Map<number, number> | null }

const count = (n: number) => n.toLocaleString('en-IN')
// the order a company's month is shown in: what needs doing first, then what waits, then what is done, then no run
const ORDER = (run: Run | undefined) => (!run ? 5 : run.status === 'DRAFT' && !run.computedAt ? 0 : run.status === 'DRAFT' ? 1 : run.status === 'IN_APPROVAL' ? 2 : 3)

// The pay month's dark card - the page's one focal block: how many companies with people are final, and every company's
// month as a bar (final, in approval, draft, not started) with the counts; "Open next run" goes to the run that needs
// someone first. With no run yet it still says the month and "0 of N".
export function PayrollHero({ month, from, to, companies, runs, onRolls, className }: PayMonth & { className?: string }) {
  const staffed = onRolls ? companies.filter((c) => (onRolls.get(c.id) ?? 0) > 0 || runs.some((r) => r.company.id === c.id)).length : companies.length
  const counts = [
    runs.filter((r) => r.status === 'FINALISED').length,
    runs.filter((r) => r.status === 'IN_APPROVAL').length,
    runs.filter((r) => r.status === 'DRAFT').length,
    Math.max(0, staffed - runs.length),
  ]
  const fill = ['bg-hero-foreground', 'bg-gold', 'bg-hero-foreground/35', 'bg-hero-foreground/10']
  const people = runs.reduce((n, r) => n + r.people, 0)
  const next = [...runs].sort((a, b) => ORDER(a) - ORDER(b))[0]
  return (
    <section aria-labelledby="pay-month-title" className={cn('crextio-dark-surface flex min-w-0 flex-col justify-between gap-4 p-5 text-hero-foreground', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="pay-month-title" className="flex items-center gap-2 text-xl font-medium tracking-tight">
            {monthLabel(month)}
            <InfoTip label="About the pay month" dark>
              {MONTH_FIGURES_HINT}
            </InfoTip>
          </h2>
          <p className="mt-0.5 text-xs text-hero-muted tabular-nums">
            {formatDate(from)} – {formatDate(to)}
          </p>
        </div>
        {next && (
          <Link
            to={`/manage/payroll/${next.id}`}
            aria-label={`Open the run that needs someone first: ${next.company.code} payroll for ${monthLabel(month)}`}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-hero-foreground px-4 text-sm font-medium text-hero outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-gold motion-reduce:hover:translate-y-0"
          >
            Open {next.company.code} run
            <ArrowUpRight className="size-4" aria-hidden />
          </Link>
        )}
      </div>
      <div>
        <p className="text-xs font-medium text-hero-muted">{HERO_FIGURE}</p>
        <p className="crextio-display mt-1">
          {count(counts[0]!)}
          <span className="text-2xl font-normal text-hero-muted"> of {count(staffed)}</span>
        </p>
      </div>
      <div className="space-y-3">
        <div className="flex h-2 gap-1 overflow-hidden rounded-full bg-hero-foreground/5" role="img" aria-label={HERO_STATES.map((label, i) => `${counts[i]} ${label}`).join(', ')}>
          {counts.map((n, i) => n > 0 && <span key={HERO_STATES[i]} className={cn('home-grow min-w-2 rounded-full', fill[i])} style={{ flex: n }} />)}
        </div>
        <dl className="grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-4">
          {HERO_STATES.map((label, i) => (
            <div key={label} className="flex min-w-0 flex-col">
              <dt className="order-2 mt-1 flex items-center gap-1.5 truncate text-xs text-hero-muted">
                <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', fill[i], i === 3 && 'ring-1 ring-hero-foreground/30')} />
                {label}
              </dt>
              <dd className="order-1 text-2xl leading-none font-light tabular-nums">
                {i === 1 && counts[1]! > 0 ? (
                  <Link to="/manage/approvals" aria-label={`${counts[1]} waiting for approval - open approvals`} className="underline decoration-hero-foreground/30 decoration-dotted underline-offset-4 outline-none hover:decoration-gold focus-visible:ring-2 focus-visible:ring-gold">
                    {count(counts[1]!)}
                  </Link>
                ) : (
                  count(counts[i]!)
                )}
              </dd>
            </div>
          ))}
        </dl>
        {people > 0 && <p className="text-xs text-hero-muted tabular-nums">{count(people)} people in this month’s runs</p>}
      </div>
    </section>
  )
}

// Each company of the month: on the rolls, in its run, the run's state, and Open / Create. Companies with nobody on the
// rolls and no run are folded away (shown on request).
export function PayrollCompanies({ month, companies, runs, onRolls, canCreate, onCreate, className }: PayMonth & { canCreate: boolean; onCreate: (companyId: number) => void; className?: string }) {
  const [everyone, setEveryone] = useState(false)
  const rows = companies
    .map((company) => ({ company, run: runs.find((r) => r.company.id === company.id), people: onRolls?.get(company.id) ?? null }))
    .sort((a, b) => ORDER(a.run) - ORDER(b.run) || (b.people ?? 0) - (a.people ?? 0) || a.company.code.localeCompare(b.company.code))
  const empty = (r: (typeof rows)[number]) => !r.run && r.people === 0
  const folded = rows.filter(empty).length
  const shown = everyone ? rows : rows.filter((r) => !empty(r))
  return (
    <section id="companies" aria-labelledby="companies-title" className={cn('home-panel min-w-0 p-5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="companies-title" className="flex items-center gap-2 text-xl font-medium tracking-tight">
          {COMPANIES_TITLE}
          <span className="text-sm font-normal text-muted-foreground tabular-nums">{count(rows.length - folded)}</span>
          <InfoTip label="About the companies">{COMPANIES_HINT}</InfoTip>
        </h2>
      </div>
      {!companies.length ? (
        <p className="py-6 text-sm text-muted-foreground">No India-payroll company is covered in full by your role.</p>
      ) : (
        <table className="mt-3 w-full table-fixed text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="pb-2 font-normal">{COMPANY_COLUMNS[0]}</th>
              <th className="hidden w-28 pb-2 text-right font-normal sm:table-cell">{COMPANY_COLUMNS[1]}</th>
              <th className="hidden w-28 pb-2 text-right font-normal sm:table-cell">{COMPANY_COLUMNS[2]}</th>
              <th className="hidden w-36 pb-2 pl-3 text-right font-normal sm:table-cell">{COMPANY_COLUMNS[3]}</th>
              <th className="w-11 pb-2"><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {shown.map(({ company, run, people }) => (
              <tr key={company.id} className="group transition-colors hover:bg-surface-2/50">
                <td className="py-1.5 pr-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <CompanyLogo companyId={company.id} code={company.code} className="brand-mark hidden h-8 w-14 rounded-lg sm:grid" />
                    <div className="min-w-0">
                      <p className="line-clamp-2 font-medium sm:truncate">{company.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {company.code}
                        {people !== null && <span className="sm:hidden"> · {count(people)} on the rolls</span>}
                      </p>
                      <span className="mt-1 block sm:hidden">{run ? <Pill tone={runState(run).tone}>{runState(run).label}</Pill> : <Pill tone="neutral">{NO_RUN}</Pill>}</span>
                    </div>
                  </div>
                </td>
                <td className="hidden py-1.5 text-right tabular-nums sm:table-cell">{people === null ? '—' : count(people)}</td>
                <td className="hidden py-1.5 text-right tabular-nums sm:table-cell">{run ? count(run.people) : <span className="text-muted-foreground">—</span>}</td>
                <td className="hidden py-1.5 pl-3 text-right sm:table-cell">{run ? <Pill tone={runState(run).tone}>{runState(run).label}</Pill> : <Pill tone="neutral">{NO_RUN}</Pill>}</td>
                <td className="py-1.5 pl-2 text-right">
                  {run ? (
                    <Link to={`/manage/payroll/${run.id}`} aria-label={`Open ${company.code} payroll for ${monthLabel(month)}`} className="inline-grid size-9 place-items-center rounded-full text-muted-foreground outline-none transition-colors group-hover:text-foreground hover:bg-card focus-visible:ring-2 focus-visible:ring-ring">
                      <ArrowUpRight className="size-4" aria-hidden />
                    </Link>
                  ) : (
                    canCreate &&
                    company.canCreate && (
                      <button type="button" onClick={() => onCreate(company.id)} aria-label={`Create ${company.code} payroll for ${monthLabel(month)}`} className="inline-grid size-9 place-items-center rounded-full bg-surface-2 outline-none transition-colors hover:bg-card focus-visible:ring-2 focus-visible:ring-ring">
                        <Plus className="size-4" aria-hidden />
                      </button>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {folded > 0 && (
        <button type="button" onClick={() => setEveryone((v) => !v)} className="mt-2 flex min-h-9 items-center text-xs underline underline-offset-4">
          {everyone ? 'Fold the companies with nobody on the rolls' : `${folded} more ${folded === 1 ? 'company' : 'companies'} with nobody on the rolls`}
        </button>
      )}
    </section>
  )
}
