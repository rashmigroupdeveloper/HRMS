import { useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { SegmentedControl } from '@/components/SegmentedControl'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { isUnpaid } from './held'
import { HeldBy, HeldWhat } from './HeldPerson'
import { count } from './payroll-month'
import { Initials, RangePager } from './RunPanel'
import type { RunView } from './run-steps'
import { isNamed, usePaged } from './usePaged'
import { useRunHeld } from './useRunHeld'

const PAGE = 25
const COLUMNS = ['Employee', 'What is held', 'Why', ''] as const
const WIDTHS = ['27%', '20%', '40%', '13%'] as const
const ONLY = [{ value: '', label: 'All held' }, { value: 'UNPAID', label: 'Still to pay' }, { value: 'SALARY', label: 'Whole salary' }, { value: 'PAYMENT', label: 'Only the payment' }] as const
type Only = (typeof ONLY)[number]['value']

// Everyone HR holds back in a run (2027-01-02) - what the People tab shows under "Held by HR": what is held, why, by whom and
// what may be done, narrowed to the whole salaries, the payments only, or those of an approved month still to pay (in the
// page's address, `held` - the run's strip and its card open it narrowed). `search`: the tab's own; `onOpen`: the person's
// details, with the whole reason.
export function RunHeldList({ run, search = '', onOpen }: { run: RunView; search?: string; onOpen?: (personId: number) => void }) {
  const held = useRunHeld(run)
  const [params, setParams] = useSearchParams()
  const only = ONLY.find((o) => o.value === params.get('held'))?.value ?? ''
  const setOnly = (next: Only) => setParams((old) => { const now = new URLSearchParams(old); if (next) now.set('held', next); else now.delete('held'); return now }, { replace: true })
  const everyone = run.heldPeople
  const is = (which: Only) => everyone.filter((p) => (which === 'UNPAID' ? isUnpaid(p) : !which || p.what === which))
  const options = ONLY.map((o) => ({ ...o, n: is(o.value).length })).filter((o) => !o.value || o.value === only || (o.n > 0 && o.n < everyone.length))
  const { rows, pager } = usePaged(is(only).filter((p) => isNamed(p, search)), PAGE, `${only}:${search}`)
  const name = (p: (typeof everyone)[number]) => {
    const who = p.name || p.employeeCode
    return onOpen ? <button type="button" className="line-clamp-2 max-w-full rounded text-left text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onOpen(p.personId)}>{who}</button> : <span className="line-clamp-2 text-sm font-medium">{who}</span>
  }
  return (
    <div className="space-y-3" data-list>
      {options.length > 1 && <SegmentedControl label="Held" value={only} options={options.map((o) => ({ value: o.value, label: `${o.label} ${count(o.n)}` }))} onChange={setOnly} />}
      <FormError error={held.error} />
      {!rows.length ? (
        <EmptyState className="py-6" title={everyone.length ? 'Nobody matches' : 'Nobody is held'} hint={everyone.length ? 'Try another name or filter.' : 'Everyone in this run is paid with it.'} />
      ) : (
        <>
          <ul aria-label="People held" className="divide-y divide-foreground/8 md:hidden">
            {rows.map((p) => (
              <li key={p.personId} className="flex items-start gap-3 py-3">
                <Initials name={p.name || p.employeeCode} />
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
                <TableRow>{COLUMNS.map((h, i) => <TableHead key={h} style={{ width: WIDTHS[i] }}>{h || <span className="sr-only">What may be done</span>}</TableHead>)}</TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => (
                  <TableRow key={p.personId} className="[&>td]:align-top">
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
      {held.dialog}
    </div>
  )
}
