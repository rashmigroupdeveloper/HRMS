import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { HomeMovementsSkeleton } from '@/components/skeletons/home/HomeWidgetsSkeleton'
import { orpc } from '@/lib/orpc'
import { InfoTip } from '@/components/InfoTip'
import { todayDay, toDateInput } from '@/lib/utils'
import { TILE } from './HomeParts'
import { MOVEMENTS_NOTE, MOVEMENTS_TITLE, MOVEMENT_TILES, addDays, daysBetween, inDays, shortDay } from './home-labels'

// Joiners and leavers on the role portal's home (2026-11-27, from main's HR dashboard "joiners / exits this month") - for
// Employees View, within its data access (employees.movements.list): this calendar month so far, and who joins or leaves
// in the next 30 days. A leaving date is what the employee record says, not a confirmed exit - so no attrition rate.
export function HomeMovements({ upcomingOnly = false }: { upcomingOnly?: boolean }) {
  const today = todayDay()
  const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))
  const month = useQuery({ ...orpc.employees.movements.list.queryOptions({ input: { from: first, to: today, pageSize: 1 } }), enabled: !upcomingOnly })
  const from = addDays(today, 1)
  const to = addDays(today, 30)
  const coming = useQuery(orpc.employees.movements.list.queryOptions({ input: { from, to, pageSize: upcomingOnly ? 6 : 2 } }))
  const href = '/manage/employees?view=movements' + (upcomingOnly ? `&from=${toDateInput(from)}&to=${toDateInput(to)}` : '')
  const empty = upcomingOnly && coming.data?.items.length === 0 && !coming.isError
  const pending = (!upcomingOnly && month.isPending) || coming.isPending
  const tiles = month.data ? [month.data.summary.joiners, month.data.summary.leavers] : []
  return (
    <section className={upcomingOnly ? TILE + ' brief-upcoming' : TILE}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="mr-auto text-xl leading-tight font-light tracking-tight">{upcomingOnly ? 'Upcoming changes' : MOVEMENTS_TITLE}</h2>
        <InfoTip label="About recorded leaving dates">{MOVEMENTS_NOTE}</InfoTip>
        <Link to={href} aria-label="Open joiners and leavers" className="grid size-9 place-items-center rounded-full bg-surface-2 outline-none hover:bg-surface-2/70 focus-visible:ring-2 focus-visible:ring-ring"><ArrowUpRight aria-hidden className="size-4" /></Link>
      </div>
      <FormError error={month.error ?? coming.error} />
      {pending && <HomeMovementsSkeleton upcomingOnly={upcomingOnly} />}
      {empty && <p className="mt-3 text-sm text-muted-foreground">No scheduled joins or departures in the next 30 days.</p>}
      {upcomingOnly && coming.data && !empty && <div className="mt-2">
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>Next 30 days</span>
          {([['JOINER', 'joining', coming.data.summary.joiners], ['LEAVER', 'leaving', coming.data.summary.leavers]] as const).map(([kind,label,count]) =>
            <Link key={kind} to={href+'&kind='+kind} className="rounded-full bg-surface-2 px-3 py-1.5 text-foreground hover:underline">{count} {label}</Link>)}
        </div>
        {Array.from(new Set(coming.data.items.map(item => toDateInput(item.date)))).map(day => {
          const rows = coming.data.items.filter(item => toDateInput(item.date) === day)
          const date = rows[0]!.date
          return <Link key={day} className="agenda-date" to={'/manage/employees?view=movements&from='+day+'&to='+day}>
            <span className="agenda-stamp"><strong>{date.getUTCDate()}</strong>{date.toLocaleDateString('en-IN',{month:'short',timeZone:'UTC'})}</span>
            <span className="min-w-0 flex-1">
              <span className="mb-1 block text-xs text-muted-foreground">{date.toLocaleDateString('en-IN',{weekday:'long',timeZone:'UTC'})} · {inDays(daysBetween(today,date))}</span>
              {rows.map(item=><span key={item.employeeCode+item.kind} className="flex items-center justify-between gap-3 py-0.5 text-sm">
                <span className="truncate">{item.name}{item.department && <span className="text-xs text-muted-foreground"> · {item.department.name}</span>}</span>
                <span className="text-xs">{item.kind==='JOINER'?'Joining':'Leaving'}</span>
              </span>)}
            </span>
            <ArrowUpRight className="size-4" />
          </Link>
        })}
        {coming.data.total>coming.data.items.length && <Link to={href} className="block py-2 text-sm underline">View all {coming.data.total} changes</Link>}
      </div>}
      {!upcomingOnly && !pending && !empty && (
        <>
          {!upcomingOnly && <dl className="mt-3 grid grid-cols-2 gap-2">
            {MOVEMENT_TILES.map((label, i) => (
              <div key={label} className="rounded-2xl bg-surface-2/60 px-3 py-2.5">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="mt-0.5 text-2xl font-light tabular-nums">{tiles[i] ?? '—'}</dd>
              </div>
            ))}
          </dl>}
          <h3 className="mt-3 text-sm font-medium">Next 30 days{coming.data?.items.length ? ` · ${coming.data.summary.joiners} joining, ${coming.data.summary.leavers} leaving` : ''}</h3>
          {coming.data?.items.length === 0 && <p className="py-2 text-sm text-muted-foreground">Nobody joins or leaves in the next 30 days.</p>}
          <ul className="divide-y divide-border/60">
            {coming.data?.items.slice(0, 2).map((m) => (
              <li key={`${m.employeeCode}-${m.kind}`} className="flex min-h-12 items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{m.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{shortDay(m.date)} · {inDays(daysBetween(today, m.date))}{m.department ? ` · ${m.department.name}` : ''}</p>
                </div>
                <Pill tone={m.kind === 'JOINER' ? 'positive' : 'neutral'}>{m.kind === 'JOINER' ? 'Joining' : 'Leaving'}</Pill>
              </li>
            ))}
          </ul>

        </>
      )}
    </section>
  )
}
