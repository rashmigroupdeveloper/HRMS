import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Search } from 'lucide-react'
import { useNavigate } from 'react-router'
import { FormDialog } from '@/components/FormDialog'
import { DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useAccess } from '@/hooks/useAccess'
import { SETUP_PARTS } from '@/pages/attendance/components/labels'
import { organizationTabs } from '@/pages/organization/components/organization-tabs'
import { salariesTabs } from '@/pages/salaries/components/salaries-labels'
import { cn } from '@/lib/utils'

type Page = { label: string; to: string }
type Result = Page & { section: string; keywords: string }
type Props = { pages: Page[]; workspace: string; team: boolean }

const synonyms: Record<string, string> = {
  'My attendance': 'missed punch regularize regularise correction on duty od comp off',
  'My regularizations': 'regularize regularise regularisation missed punch on duty od outdoor',
  'Team attendance': 'muster punches shifts',
  Attendance: 'muster punches shifts team',
  Leave: 'balances time off vacation',
  Employees: 'employee records directory find colleague',
  People: 'directory find colleague',
  Workforce: 'headcount mis oumis company department',
  'Guest house': 'bookings charges accommodation',
  Canteen: 'meal food deductions usage',
  'Roles & access': 'login accounts permissions password reset',
  'Approval rules': 'approval chains routing',
  'Loans & advances': 'loan repayment instalments',
  'My equipment': 'assets laptop',
  'My exit': 'resignation notice',
  'Exits & handovers': 'clearance separation resignation',
  'Probation reviews': 'training confirmation evaluation',
  'Salary payments': 'bank batches transfers',
  'Statutory deposits': 'pf esic tds challans',
  History: 'audit change log',
  'Department heads': 'hod appointments',
  'Cost centres': 'cost center sap',
  'Attendance month lock': 'month lock close attendance unlock',
  'Attendance month': 'cycle start day',
}

const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

function useDestinations({ pages, team }: Props) {
  const { can } = useAccess()
  const results: Result[] = []
  const ess = pages.some(page => page.to === '/ess')
  const root = ess ? '/ess' : '/manage'
  const add = (label: string, to: string, section: string, keywords = '') => {
    results.push({ label, to, section, keywords: keywords + ' ' + (synonyms[label] ?? '') })
  }
  // Start from the actual menu. Subpages can narrow its permissions further.
  for (const { label, to } of pages) {
    add(label, to, 'Pages')
    const sub = (name: string, suffix: string, keywords?: string) => add(name, to + suffix, label, keywords)
    switch (to) {
      case '/ess/leave':
        sub('Apply for leave', '?apply=1', 'request time off vacation')
        add('Holidays', '/ess/holidays', label, 'calendar')
        if (team) add('Team leave', '/ess/team-leave', label, 'balances')
        break
      case '/ess/pay-career':
        sub('Payslips', '?view=payslips', 'salary slip pay slip download')
        sub('Income tax', '?view=tax', 'tds regime tax sheet')
        add('IT declaration', '/ess/it-declaration', label, 'income tax declaration investments 80c 80d rent hra proofs')
        sub('Statutory deposits', '?view=deposits')
        break
      case '/ess/employees':
        sub('Org chart', '?view=chart', 'organisation organization reporting manager hierarchy')
        break
      case '/manage/employees':
        sub('Joiners & leavers', '?view=movements', 'joining leaving movement')
        sub('Probation', '?view=probation', 'confirmation due')
        if (can('EMPLOYEE_DOCUMENTS')) sub('Documents', '?view=documents', 'verification uploads')
        break
      case '/manage/pay-career':
        if (can('EMPLOYEES')) sub('Change register', '?view=register', 'job salary history')
        if (can('JOB_CHANGE_REQUEST', 'WRITE') || can('SALARY_CHANGE_REQUEST', 'WRITE'))
          sub('Raise a change', '?view=raise', 'transfer increment job salary')
        break
      case '/manage/team-leave':
        sub('Team leave balances', '?part=balances')
        break
      case '/manage/organization':
        for (const [key, name] of organizationTabs(can('ORGANIZATION'), can('HOD_APPOINTMENTS'))) sub(name, '?part=' + key)
        break
      case '/manage/salaries':
        for (const [key, name] of salariesTabs(can('SALARIES'), can('SALARY_SETUP')).slice(1)) sub(name, '?tab=' + key, 'pay ctc breakup')
        break
      case '/manage/attendance-setup':
        for (const [key, name] of SETUP_PARTS) sub(name, '?part=' + key)
        break
      case '/manage/onboarding':
        add('Approved vacancies', '/manage/approved-vacancies', label, 'hiring position vacancy')
        sub('Candidates needing HR review', '?approval=attention', 'recruitment hiring')
        sub('Approved hiring terms', '?approval=ready', 'offer letter loi')
        break
      case '/manage/payroll':
        // the attendance month lock moved here (its own area, 2026-12-17); the rest of Payroll needs Payroll
        if (can('PAYROLL_MONTH_LOCK')) sub('Attendance month lock', '?tab=lock')
        if (!can('PAYROLL')) break
        sub('Payroll readiness', '/readiness', 'missing data checks')
        sub('Income tax', '/income-tax', 'declarations proofs tds')
        sub('Statutory settings', '/statutory', 'rates slabs')
        if (can('SALARY')) {
          sub('Plant headcount & salary', '/plant-report')
          sub('CTC statements', '/ctc-statements')
        }
        break
    }
    if (to === root + '/approvals') {
      sub('My requests', '?tab=mine', 'track status')
      sub('Hiring approvals', '?tab=hiring', 'candidate loi offer')
      sub('Team requests', '?tab=team')
      sub('Decided by me', '?tab=decided', 'approval history')
      if (ess || can('APPROVAL_CHAINS')) sub('Delegation', '?tab=delegations')
      if (can('APPROVAL_CHAINS', 'WRITE')) sub('Held requests', '?tab=held', 'blocked approvals')
    }
  }
  if (ess) add('My profile', '/ess/me', 'Account', 'photo personal details')
  add('Change password', '/change-password', 'Account')
  return results
}

export function WorkspaceSearch(props: Props) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k' || event.defaultPrevented ||
        event.altKey || event.shiftKey || event.isComposing || document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]') ||
        (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest('input,textarea,select')))) return
      event.preventDefault()
      trigger.current?.focus()
      setOpen(true)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  return <>
    <button ref={trigger} type="button" aria-haspopup="dialog" aria-label="Find a page or task" title="Find a page or task (Ctrl or ⌘ K)"
      aria-keyshortcuts="Control+k Meta+k" onClick={() => setOpen(true)}
      className="nav-control flex h-10 shrink-0 items-center gap-2 rounded-full bg-card px-3 text-sm font-medium shadow-card hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring">
      <Search aria-hidden className="size-4" /><span className="hidden md:inline xl:hidden 2xl:inline">Search</span>
    </button>
    {open && <SearchPanel {...props} close={() => setOpen(false)} />}
  </>
}

function SearchPanel({ close, ...props }: Props & { close: () => void }) {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const term = normalize(query)
  const words = term.split(' ')
  const matches = useDestinations(props).filter(r => {
    const text = normalize(r.label + ' ' + r.section + ' ' + r.keywords)
    return words.every(word => text.includes(word))
  })
  if (term) {
    const rank = (r: Result) => normalize(r.label).startsWith(term) ? 0 : normalize(r.label).includes(term) ? 1 : 2
    matches.sort((a, b) => rank(a) - rank(b))
  }
  const active = Math.min(index, matches.length - 1)
  const visit = (result: Result) => {
    close()
    void navigate(result.to)
  }
  return <FormDialog onOpenChange={close} className="top-[max(1rem,12dvh)]! max-h-[80dvh] translate-y-0! gap-3 overflow-y-auto rounded-3xl p-0 sm:max-w-xl">
    <div className="px-5 pt-4 pr-12">
      <DialogTitle>Find a page or task</DialogTitle>
      <DialogDescription className="truncate text-xs">{props.workspace}</DialogDescription>
    </div>
    <div className="mx-4 flex items-center gap-2 rounded-2xl bg-surface-2 px-3 focus-within:ring-2 focus-within:ring-ring">
      <Search aria-hidden className="size-4 shrink-0" />
      <input autoFocus type="text" role="combobox" aria-expanded="true" aria-controls="workspace-results"
        aria-label="Search pages and tasks" aria-autocomplete="list" autoComplete="off"
        aria-activedescendant={active >= 0 ? 'destination-' + active : undefined}
        placeholder="Search by task or page name" value={query} className="h-11 w-full min-w-0 bg-transparent text-base outline-none"
        onChange={e => { setQuery(e.target.value); setIndex(0); list.current?.scrollTo(0, 0) }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing || !matches.length) return
          if (e.key === 'Enter') visit(matches[active]!)
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          const next = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
          setIndex(next)
          list.current?.children[next]?.scrollIntoView({ block: 'nearest' })
        }} />
    </div>
    <div className="flex justify-between gap-2 px-5 text-xs text-muted-foreground">
      <span role="status">{matches.length} {matches.length === 1 ? 'result' : 'results'}</span>
      <span className="hidden sm:block">↑ ↓ to move · Enter to open · Esc to close</span>
    </div>
    <div ref={list} role="listbox" id="workspace-results" aria-label="Workspace destinations"
      className="max-h-[min(46dvh,24rem)] overflow-y-auto overscroll-contain px-2 pb-2">
      {matches.map((r, i) => <div role="option" id={'destination-' + i} key={r.to} aria-selected={active === i}
        onClick={() => visit(r)} className={cn('flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded-2xl px-3 py-2',
          active === i ? 'bg-hero text-hero-foreground' : 'hover:bg-surface-2')}>
        <span className="font-medium">{r.label}</span>
        <span className="flex items-center gap-2 text-right text-xs opacity-80">{r.section}<ArrowUpRight aria-hidden className="size-4 shrink-0" /></span>
      </div>)}
    </div>
    {!matches.length && <p className="px-5 pb-6 text-sm">No matches in this workspace. Try another term or switch workspace.</p>}
  </FormDialog>
}
