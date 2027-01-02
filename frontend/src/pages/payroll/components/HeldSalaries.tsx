import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { orpc } from '@/lib/orpc'
import { cn } from '@/lib/utils'
import { type HeldItem, isReleased, mayPay } from './held'
import { ListDialog } from './ListDialog'
import { PayHeldDialog } from './PayHeldDialog'
import { HELD_HINT, HELD_TITLE } from './payroll-labels'
import { count, shortMonth } from './payroll-month'
import { Initials } from './RunPanel'

const FEW = 5
const short = (month: Date) => `${shortMonth(month)} ${month.getUTCFullYear()}`

// what happens to it now, and the run where it does
function next(item: HeldItem): { words: string; runId: number | null } {
  if (item.paidBy && item.state === 'APART') return { words: 'In a run of its own', runId: item.paidBy.id }
  if (item.paidBy && item.state === 'SETTLED') return { words: 'With the final settlement', runId: item.paidBy.id }
  if (item.paidBy) return { words: `With ${short(item.paidBy.payMonth)}`, runId: item.paidBy.id }
  if (isReleased(item)) return { words: `Released in ${short(item.nextDraft!.payMonth)}`, runId: item.nextDraft!.runId }
  return { words: item.reason, runId: null }
}

// Whose whole salary HR held back in an approved month and nobody has paid yet (the user, 2026-12-31), oldest month first,
// each with its way out: pay it now or with the next month. Whatever pay month is on the page - so nobody is forgotten -
// and only while someone waits: nothing is drawn while it loads or when nobody does. The card names a few and never grows
// (the user, 2027-01-02: "think of the worst case - 100 held"); everyone is in its dialog. `companyId`: only that company.
export function HeldSalaries({ companyId, enabled, className }: { companyId?: number; enabled: boolean; className?: string }) {
  const held = useQuery({ ...orpc.payroll.held.list.queryOptions({ input: { companyId } }), enabled })
  const [all, setAll] = useState(false)
  const [paying, setPaying] = useState<HeldItem | null>(null)
  const items = held.data?.items ?? []
  const row = (i: HeldItem, full?: boolean) => {
    const { words, runId } = next(i)
    return (
      <span className="flex min-h-12 items-center gap-3 px-2 py-1.5">
        <Initials name={i.name || i.employeeCode} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm leading-5 font-medium">{i.name || i.employeeCode}</span>
          <span className="block truncate text-xs text-muted-foreground tabular-nums">
            {full && `${i.employeeCode} · `}{i.company.code} · <Link to={`/manage/payroll/${i.runId}`} className="underline-offset-4 hover:underline">{short(i.payMonth)}</Link>
          </span>
          <span className={cn('block text-xs text-muted-foreground', full ? 'line-clamp-2 break-words' : 'truncate')} title={`Held: ${i.reason}`}>
            {runId ? <Link to={`/manage/payroll/${runId}`} className="text-foreground underline underline-offset-4">{words}</Link> : words}
          </span>
        </span>
        {mayPay(i) && (
          <button type="button" aria-label={`Pay ${i.name || i.employeeCode} for ${short(i.payMonth)}`} onClick={() => { setAll(false); setPaying(i) }} className="inline-flex h-9 shrink-0 items-center rounded-full bg-surface-2 px-4 text-xs font-medium outline-none transition-colors hover:bg-hero hover:text-hero-foreground focus-visible:ring-2 focus-visible:ring-ring">
            Pay
          </button>
        )}
      </span>
    )
  }
  if (!items.length && !held.error) return null
  return (
    <section aria-labelledby="held-title" className={cn('home-panel min-w-0 px-3 py-4', className)}>
      <h2 id="held-title" className="flex items-center gap-1 px-2 text-lg font-medium tracking-tight">
        {HELD_TITLE}
        {items.length > 0 && <span className="ml-1 text-sm font-normal text-muted-foreground tabular-nums">{count(items.length)}</span>}
        <InfoTip label="About held salaries">{HELD_HINT}</InfoTip>
      </h2>
      <FormError error={held.error} />
      <ul className="mt-2">
        {items.slice(0, FEW).map((i) => <li key={`${i.runId}-${i.personId}`}>{row(i)}</li>)}
      </ul>
      {items.length > FEW && (
        <button type="button" aria-haspopup="dialog" onClick={() => setAll(true)} className="mt-1 ml-2 flex min-h-9 items-center rounded-full text-xs text-muted-foreground underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          See all {count(items.length)}
        </button>
      )}
      {all && <ListDialog title={`${HELD_TITLE} (${count(items.length)})`} items={items} keyOf={(i) => `${i.runId}-${i.personId}`} row={(i) => row(i, true)} close={() => setAll(false)} />}
      {paying && <PayHeldDialog item={paying} items={items} close={() => setPaying(null)} />}
    </section>
  )
}
