import { Link } from 'react-router'
import { formatDate } from '@/lib/utils'
import { type HeldPerson, heldWords } from './held'
import type { RunView } from './run-steps'

// What is held or what became of it, and where a held payment of an approved run is released
export function HeldWhat({ run, person }: { run: RunView; person: HeldPerson }) {
  const { words, runId } = heldWords(person)
  return (
    <>
      <span className="block text-foreground">{runId ? <Link to={`/manage/payroll/${runId}`} className="underline underline-offset-4">{words}</Link> : words}</span>
      {run.status === 'FINALISED' && person.what === 'PAYMENT' && <Link to={`/manage/salary-payments?company=${run.company.id}&run=${run.id}`} className="block text-foreground underline underline-offset-4">Release on Salary payments</Link>}
    </>
  )
}

export function HeldBy({ person: p }: { person: HeldPerson }) {
  return <span className="block tabular-nums">{[p.by?.name, p.at ? formatDate(p.at) : ''].filter(Boolean).join(' · ')}</span>
}
