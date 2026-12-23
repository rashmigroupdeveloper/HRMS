import { useQuery } from '@tanstack/react-query'
import { ChevronDown, History } from 'lucide-react'
import { useId } from 'react'
import { InrEquivalent } from '@/components/InrEquivalent'
import { Pill } from '@/components/Pill'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { SALARY_REASON } from '@/lib/choices'
import { orpc, type client } from '@/lib/orpc'
import { cn, errorMessage, formatDate, formatMoney, toPaise } from '@/lib/utils'
import { InfoCard } from './ProfileCards'
import './salary-history.css'

type SalaryRevision = Awaited<ReturnType<typeof client.employees.salaryHistory>>[number]

const difference = (value: number, before: number) => (toPaise(value) - toPaise(before)) / 100
const signedMoney = (value: number, currency: string) => (value > 0 ? '+' : '') + formatMoney(value, currency)

export function SalaryHistory({ employeeCode }: { employeeCode: string }) {
  const history = useQuery(orpc.employees.salaryHistory.queryOptions({ input: { employeeCode } }))
  const rows = history.data ?? []
  const group = useId()

  return (
    <InfoCard icon={History} title="Salary history" className="salary-history">
      {history.isPending && (
        <div className="space-y-3" role="status" aria-label="Loading salary history">
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-12 rounded-xl" />
        </div>
      )}
      {history.error && (
        <div className="flex flex-wrap items-center justify-between gap-3" role="alert">
          <p className="text-sm text-negative-ink">{errorMessage(history.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => void history.refetch()}>Retry</Button>
        </div>
      )}
      {history.isSuccess && rows.length === 0 && <p className="py-3 text-sm text-muted-foreground">No salary records yet.</p>}
      {rows.length > 0 && (
        <>
          <div className="salary-columns" aria-hidden="true">
            <span>Effective from</span><span>Reason</span><span>Annual fixed CTC</span><span>Change in fixed CTC</span>
          </div>
          <ol className="salary-revisions" aria-label="Salary records, newest first">
            {rows.map((row, index) => <Revision key={row.id} group={group} row={row} previous={rows[index + 1]} />)}
          </ol>
        </>
      )}
    </InfoCard>
  )
}

function Revision({ group, row, previous }: { group: string; row: SalaryRevision; previous?: SalaryRevision }) {
  const comparable = previous?.currency === row.currency
  const delta = comparable ? difference(row.annualCtc, previous.annualCtc) : null
  const percent = comparable ? row.changePercent : null

  return (
    <li data-salary-state={row.inForce ? 'current' : row.upcoming ? 'upcoming' : 'past'}>
      <details name={group}>
        <summary>
          <time dateTime={row.effectiveFrom.toISOString().slice(0, 10)}>{formatDate(row.effectiveFrom)}</time>
          <span className="salary-reason">
            <span>{SALARY_REASON[row.reason]}</span>
            {row.inForce && <Pill tone="gold">Current</Pill>}
            {row.upcoming && <Pill tone="info">Upcoming</Pill>}
          </span>
          <span className="salary-value">
            <span className="salary-unit">Annual fixed CTC </span>{formatMoney(row.annualCtc, row.currency)}
            <InrEquivalent amount={row.annualCtc} currency={row.currency} />
          </span>
          <span className={cn('salary-delta', delta !== null && delta > 0 && 'text-positive-ink', delta !== null && delta < 0 && 'text-negative-ink')}>
            <span className="sr-only">Change in annual fixed CTC </span>
            {delta === null ? (previous ? 'Currency changed' : '—') : delta === 0 ? 'No change' : signedMoney(delta, row.currency)}
            {!!delta && !!percent && <span> ({percent > 0 ? '+' : ''}{percent}%)</span>}
          </span>
          <ChevronDown aria-hidden className="salary-chevron size-4" />
          <span className="sr-only">Monthly breakdown</span>
        </summary>
        <div className="salary-revision-details">
          {!!row.performancePayAnnual && (
            <p>Annual performance pay <b>{formatMoney(row.performancePayAnnual, row.currency)}</b> · Total annual CTC <b>{formatMoney(row.annualCtc + row.performancePayAnnual, row.currency)}</b></p>
          )}
          {(row.approvedBy || row.approvedAt) && (
            <p className="text-xs text-muted-foreground">Approved{row.approvedBy && ` by ${row.approvedBy.name}`}{row.approvedAt && ` on ${formatDate(row.approvedAt)}`}</p>
          )}
          {row.note && <p className="salary-revision-note whitespace-pre-wrap">{row.note}</p>}
          <MonthlyBreakup row={row} previous={previous} />
        </div>
      </details>
    </li>
  )
}

function MonthlyBreakup({ row, previous }: { row: SalaryRevision; previous?: SalaryRevision }) {
  const compare = previous?.currency === row.currency && !!previous.lines.length && row.lines.length > 0
  const currentLines = new Map(row.lines.map(line => [line.salaryComponent.id, line]))
  const previousLines = new Map(previous?.lines.map(line => [line.salaryComponent.id, line]))
  const components = new Map(previousLines)
  for (const [id, line] of currentLines) components.set(id, line)

  if (!row.lines.length) return <p className="text-sm text-muted-foreground">No monthly breakup was saved for this record.</p>

  return (
    <table className="salary-breakup-table">
      <caption>Monthly breakdown</caption>
      <thead>
        <tr>
          <th scope="col">Component</th>
          {compare && <th scope="col">{formatDate(previous.effectiveFrom)}</th>}
          <th scope="col">{compare ? formatDate(row.effectiveFrom) : 'Amount'}</th>
        </tr>
      </thead>
      <tbody>
        {[...(compare ? components : currentLines)].map(([id, line]) => {
          const before = previousLines.get(id)
          const after = currentLines.get(id)
          return (
            <tr key={id}>
              <th scope="row">{line.salaryComponent.name}</th>
              {compare && <td>{before ? formatMoney(before.monthlyAmount, previous.currency) : '—'}</td>}
              <td>{after ? formatMoney(after.monthlyAmount, row.currency) : '—'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
