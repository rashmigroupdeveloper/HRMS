import { Link } from 'react-router'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { cn } from '@/lib/utils'
import { isUnpaid } from './held'
import { HeldBy, HeldWhat } from './HeldPerson'
import { HELD_HINT, HELD_TITLE } from './payroll-labels'
import { count } from './payroll-month'
import { Initials, RowLink } from './RunPanel'
import type { RunView } from './run-steps'
import { useRunHeld } from './useRunHeld'

const FEW = 5

// Who HR holds back in this run, so nobody is missed (the user, 2026-12-31): up to five by name, with what is held, why, and
// what may be done. Of more it says how many of each, and opens the People tab's "Held by HR" list narrowed to them - it
// never grows with the run (the user, 2027-01-02: "think of the worst case - 100 held"). Drawn as the Payroll page's own
// card of held salaries (HeldSalaries).
export function RunHeld({ run, onReveal, className }: { run: RunView; onReveal: () => void; className?: string }) {
  const held = useRunHeld(run)
  const people = run.heldPeople
  if (!people.length) return null
  const all = '?tab=people&show=MANUAL_HOLD'
  const whole = people.filter((p) => p.what === 'SALARY').length
  const parts = [
    { key: 'UNPAID', n: people.filter(isUnpaid).length, words: 'whole salary still to pay', many: 'whole salaries still to pay' },
    { key: 'SALARY', n: whole, words: 'whole salary', many: 'whole salaries' },
    { key: 'PAYMENT', n: people.length - whole, words: 'only the payment', many: 'only the payment' },
  ].filter((p, i, list) => p.n > 0 && !(i === 1 && list[0]!.n === p.n))
  return (
    <section aria-labelledby="run-held-title" className={cn('home-panel min-w-0 px-3 py-4', className)}>
      <h2 id="run-held-title" className="flex items-center gap-1 px-2 text-lg font-medium tracking-tight">
        {HELD_TITLE}
        <span className="ml-1 text-sm font-normal text-muted-foreground tabular-nums">{count(people.length)}</span>
        <InfoTip label="About held salaries">{HELD_HINT}</InfoTip>
      </h2>
      {people.length > FEW ? (
        <ul className="mt-1">
          {parts.map((p) => (
            <li key={p.key} className="flex min-h-10 items-center px-2 text-sm">
              <RowLink to={parts.length > 1 ? `${all}&held=${p.key}` : all} onClick={onReveal}>
                <b className="font-medium tabular-nums">{count(p.n)}</b> {p.n === 1 ? p.words : p.many}
              </RowLink>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <ul className="mt-2 md:max-xl:grid md:max-xl:grid-cols-2 md:max-xl:gap-x-6">
            {people.map((p) => (
              <li key={p.personId} className="flex min-h-12 items-start gap-3 px-2 py-2 max-md:nth-[n+3]:hidden">
                <Initials name={p.name || p.employeeCode} />
                <span className="min-w-0 flex-1 text-xs text-muted-foreground">
                  <span className="line-clamp-2 text-sm leading-5 font-medium text-foreground" title={p.employeeCode}>{p.name || p.employeeCode}</span>
                  <HeldWhat run={run} person={p} />
                  <span className="line-clamp-2 break-words" title={p.reason}>{p.reason}</span>
                  <HeldBy person={p} />
                </span>
                {held.button(p)}
              </li>
            ))}
          </ul>
          {/* (a phone names two) */}
          {people.length > 2 && (
            <Link to={all} onClick={onReveal} className="mt-1 ml-2 flex min-h-9 w-fit items-center rounded-full text-xs text-muted-foreground underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:hidden">
              See all {count(people.length)}
            </Link>
          )}
        </>
      )}
      <FormError error={held.error} />
      {held.dialog}
    </section>
  )
}
