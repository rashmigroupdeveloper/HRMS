import { PlayCircle } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { SegmentedControl } from '@/components/SegmentedControl'
import { Checkbox } from '@/components/ui/checkbox'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { isUnpaid } from './held'
import { HeldBy, HeldWhat } from './HeldPerson'
import { count, plural } from './payroll-month'
import { Initials, PickAction, PickBar, RangePager } from './RunPanel'
import type { RunView } from './run-steps'
import { isNamed, usePaged } from './usePaged'
import { useRunHeld } from './useRunHeld'

const PAGE = 25
const COLUMNS = ['Employee', 'What is held', 'Why', ''] as const
const WIDTHS = ['27%', '20%', '40%', '13%'] as const
// with a tick before each
const PICK_WIDTHS = ['5%', '25%', '19%', '38%', '13%'] as const
const ONLY = [{ value: '', label: 'All held' }, { value: 'UNPAID', label: 'Still to pay' }, { value: 'SALARY', label: 'Whole salary' }, { value: 'PAYMENT', label: 'Only the payment' }] as const
type Only = (typeof ONLY)[number]['value']

// Everyone HR holds back in a run (2027-01-02) - what the People tab shows under "Held by HR": what is held, why, by whom and
// what may be done, narrowed to the whole salaries, the payments only, or those of an approved month still to pay (in the
// page's address, `held` - the run's strip and its card open it narrowed). In a draft several are released at once: ticked
// one by one or all on show, on every page; what is ticked stays ticked while another name or kind is looked for. Released
// together or not at all - never one's own, which has no tick. `search`: the tab's own; `onOpen`: the person's details, with
// the whole reason.
export function RunHeldList({ run, search = '', onOpen }: { run: RunView; search?: string; onOpen?: (personId: number) => void }) {
  const held = useRunHeld(run)
  const [params, setParams] = useSearchParams()
  const only = ONLY.find((o) => o.value === params.get('held'))?.value ?? ''
  const setOnly = (next: Only) => setParams((old) => { const now = new URLSearchParams(old); if (next) now.set('held', next); else now.delete('held'); return now }, { replace: true })
  const everyone = run.heldPeople
  const is = (which: Only) => everyone.filter((p) => (which === 'UNPAID' ? isUnpaid(p) : !which || p.what === which))
  const options = ONLY.map((o) => ({ ...o, n: is(o.value).length })).filter((o) => !o.value || o.value === only || (o.n > 0 && o.n < everyone.length))
  const shown = is(only).filter((p) => isNamed(p, search))
  const { rows, pager } = usePaged(shown, PAGE, `${only}:${search}`)
  const [ticked, setTicked] = useState<Set<number>>(new Set())
  const [asking, setAsking] = useState(false)
  // (one alone has its button; who is not held any more is not picked any more)
  const picks = everyone.filter(held.mayRelease).length > 1
  const picked = everyone.filter((p) => ticked.has(p.personId) && held.mayRelease(p))
  const pickable = shown.filter(held.mayRelease)
  const allPicked = pickable.length > 0 && pickable.every((p) => ticked.has(p.personId))
  const pick = (people: typeof everyone, on: boolean) => setTicked((old) => { const next = new Set(old); for (const p of people) { if (on) next.add(p.personId); else next.delete(p.personId) } return next })
  const elsewhere = picked.length - rows.filter((p) => picked.includes(p)).length
  const pickLabel = pickable.length > rows.length ? `Pick all ${count(pickable.length)}, on every page` : 'Pick everyone shown'
  const tick = (p: (typeof everyone)[number]) => held.mayRelease(p) && <Checkbox aria-label={`Pick ${p.name || p.employeeCode}`} checked={ticked.has(p.personId)} onCheckedChange={(on) => pick([p], on === true)} />
  const name = (p: (typeof everyone)[number]) => {
    const who = p.name || p.employeeCode
    return onOpen ? <button type="button" className="line-clamp-2 max-w-full rounded text-left text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onOpen(p.personId)}>{who}</button> : <span className="line-clamp-2 text-sm font-medium">{who}</span>
  }
  return (
    <div className="space-y-3" data-list>
      {options.length > 1 && <SegmentedControl label="Held" value={only} options={options.map((o) => ({ value: o.value, label: `${o.label} ${count(o.n)}` }))} onChange={setOnly} />}
      {!asking && <FormError error={held.error} />}
      {!rows.length ? (
        <EmptyState className="py-6" title={everyone.length ? 'Nobody matches' : 'Nobody is held'} hint={everyone.length ? 'Try another name or filter.' : 'Everyone in this run is paid with it.'} />
      ) : (
        <>
          {picks && pickable.length > 0 && <label className="flex min-h-11 w-fit items-center gap-3 pr-2 text-sm md:hidden"><Checkbox checked={allPicked} onCheckedChange={(on) => pick(pickable, on === true)} />{pickLabel}</label>}
          <ul aria-label="People held" className="divide-y divide-foreground/8 md:hidden">
            {rows.map((p) => (
              <li key={p.personId} className="flex items-start gap-3 py-3">
                {picks && held.mayRelease(p) ? <label className="-mt-2.5 -mr-3 -ml-3 flex size-11 shrink-0 items-center justify-center">{tick(p)}</label> : <Initials name={p.name || p.employeeCode} />}
                <div className="min-w-0 flex-1 text-xs text-muted-foreground">
                  {name(p)}
                  <span className="block">{p.employeeCode}</span>
                  <HeldWhat run={run} person={p} />
                  <span className="line-clamp-3 break-words" title={p.reason}>{p.reason}</span>
                  <HeldBy person={p} />
                </div>
                {held.button(p)}
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
            <Table aria-label="People held" className="table-fixed text-[13px]">
              <TableHeader>
                <TableRow>
                  {picks && <TableHead style={{ width: PICK_WIDTHS[0] }}><Checkbox aria-label={pickLabel} title={pickLabel} disabled={!pickable.length} checked={allPicked} onCheckedChange={(on) => pick(pickable, on === true)} /></TableHead>}
                  {COLUMNS.map((h, i) => <TableHead key={h} style={{ width: picks ? PICK_WIDTHS[i + 1] : WIDTHS[i] }}>{h || <span className="sr-only">What may be done</span>}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => (
                  <TableRow key={p.personId} className="[&>td]:align-top">
                    {picks && <TableCell><span className="flex h-9 items-center">{tick(p)}</span></TableCell>}
                    <TableCell className="whitespace-normal">
                      <span className="flex items-start gap-3">
                        <Initials name={p.name || p.employeeCode} />
                        <span className="min-w-0">{name(p)}<span className="block text-xs text-muted-foreground">{p.employeeCode}</span></span>
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-normal"><HeldWhat run={run} person={p} /></TableCell>
                    <TableCell className="text-xs break-words whitespace-normal text-muted-foreground"><span className="line-clamp-3 text-[13px] text-foreground" title={p.reason}>{p.reason}</span><HeldBy person={p} /></TableCell>
                    <TableCell className="text-right">{held.button(p)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
      <RangePager label="Held people pages" {...pager} />
      <PickBar n={picked.length} note={elsewhere > 0 ? `${count(elsewhere)} not on this page` : undefined} onClear={() => setTicked(new Set())}>
        <PickAction onClick={() => { held.forget(); setAsking(true) }}><PlayCircle className="size-4" aria-hidden />Release</PickAction>
      </PickBar>
      {asking && picked.length > 0 && (
        <ConfirmDialog
          title={`Release ${plural(picked.length, 'held person', 'held people')}?`}
          description={releaseWords(picked, run.kind === 'REGULAR')}
          confirm={held.releasing ? 'Releasing…' : `Release ${count(picked.length)}`}
          cancel="Cancel"
          tone="gold"
          pending={held.releasing}
          feedback={<FormError error={held.error} />}
          onConfirm={() => held.release(picked, () => { setAsking(false); setTicked(new Set()) })}
          onClose={() => { if (!held.releasing) setAsking(false) }}
        />
      )}
      {held.dialog}
    </div>
  )
}

// what releasing them does, by what is held
function releaseWords(people: RunView['heldPeople'], monthly: boolean) {
  const whole = people.filter((p) => p.what === 'SALARY').length
  const payments = people.length - whole
  return [
    whole > 0 && `${plural(whole, 'whole salary', 'whole salaries')}: the next “Work out pay” pays this month, and any approved month they were held out of.`,
    payments > 0 && `${plural(payments, 'payment', 'payments')}: paid with the rest of the run.`,
    monthly && 'The same hold in a later draft ends too.',
  ].filter(Boolean).join(' ')
}
