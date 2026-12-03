import { useQuery } from '@tanstack/react-query'
import { Factory } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { FormError } from '@/components/FormError'
import { OrganisationBoardSkeleton } from '@/components/skeletons/organisation/OrganisationBoardSkeleton'
import { useAccess } from '@/hooks/useAccess'
import { useOrganisationLinks } from '@/hooks/useOrganisationLinks'
import { usePortal } from '@/hooks/usePortal'
import { client, orpc } from '@/lib/orpc'
import { OrganisationBoard } from './components/OrganisationBoard'
import { SALES_CLASSIFICATION } from '@/lib/choices'
import { BOARD_TITLE, breakdownsFor } from './labels'

export function OrganisationDashboardPage() {
  const { can, me } = useAccess()
  const { portal, to } = usePortal()
  const [params, setParams] = useSearchParams()
  const raw = Number(params.get('company'))
  const companyId = Number.isInteger(raw) && raw > 0 ? raw : undefined
  const scope = portal === 'ess' || params.get('scope') === 'DEPARTMENT' ? 'DEPARTMENT' as const : 'ROLE' as const
  const basis = params.get('basis') === 'LEGAL' ? 'LEGAL' as const : 'MIS' as const
  const view = params.get('view') === 'DEPARTMENTS' ? 'DEPARTMENTS' as const : 'AUTO' as const
  const rawSales = params.get('sales')
  const salesGroup: Parameters<typeof client.employees.organisationBoard>[0]['salesGroup'] = rawSales === 'SALES' || rawSales === 'NON_SALES' || rawSales === 'NONE' ? rawSales : undefined
  const input = { companyId, scope, basis, view, salesGroup }
  const board = useQuery({ ...orpc.employees.organisationBoard.queryOptions({ input }), retry: false })
  // A failed/revoked refresh never presents the old count as current authorization.
  const data = board.isError ? undefined : board.data
  const links = useOrganisationLinks(data, salesGroup, basis)
  const update = (key: string, value: string) => setParams(previous => { const next = new URLSearchParams(previous); next.set(key, value); if (key !== 'basis') next.delete('company'); return next })
  const kind = companyId ? 'drill' : scope === 'DEPARTMENT' || view === 'DEPARTMENTS' || (!can('EMPLOYEES') && !can('PAYROLL')) ? 'departments' : 'companies'
  return <div className="space-y-4">
    <div className="space-y-1.5" aria-label="Dashboard coverage">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {portal === 'manage' && (me?.hodPosts ?? 0) > 0 && <div role="group" aria-label="Whose departments" className="flex flex-wrap rounded-full bg-surface-2 p-1">{[ ['ROLE', 'Active role'], ['DEPARTMENT', 'Departments I head'] ].map(([value, label]) => <button key={value} type="button" aria-pressed={scope === value} onClick={() => update('scope', value!)} className={`min-h-9 rounded-full px-3 text-xs ${scope === value ? 'bg-card font-medium' : 'text-muted-foreground'}`}>{label}</button>)}</div>}
          {scope === 'ROLE' && <div role="group" aria-label="Reporting basis" className="flex flex-wrap rounded-full bg-surface-2 p-1">{[ ['MIS', 'MIS / OUMIS'], ['LEGAL', 'Legal / Payroll'] ].map(([value, label]) => <button key={value} type="button" aria-pressed={basis === value} onClick={() => update('basis', value!)} className={`min-h-9 rounded-full px-3 text-xs ${basis === value ? 'bg-card font-medium' : 'text-muted-foreground'}`}>{label}</button>)}</div>}
          {scope === 'ROLE' && <label className="flex items-center gap-2 text-xs"><span>Show</span><select aria-label="Dashboard level" value={view} onChange={e => update('view', e.target.value)} className="min-h-9 rounded-full bg-card px-3"><option value="AUTO">Companies in full</option><option value="DEPARTMENTS">All covered departments</option></select></label>}
          <label className="flex items-center gap-2 text-xs"><span>Sales classification</span><select aria-label="Sales classification" value={salesGroup ?? ''} onChange={e => setParams(previous => { const next = new URLSearchParams(previous); if (e.target.value) next.set('sales', e.target.value); else next.delete('sales'); return next })} className="min-h-9 rounded-full bg-card px-3"><option value="">All employees</option>{Object.entries(SALES_CLASSIFICATION).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {scope === 'DEPARTMENT' && (me?.hodPosts ?? 0) > 0 && <Link to="/ess/my-department" className="inline-flex min-h-9 items-center rounded-full bg-card px-3 text-xs shadow-card">Open department people in self-service</Link>}
          {scope === 'ROLE' && portal === 'manage' && can('SALARY') && (can('EMPLOYEES') || can('PAYROLL')) && (
            <Link
              to={`/manage/payroll/plant-report?source=${can('EMPLOYEES') ? 'ACTIVE' : 'PAYROLL'}&basis=${basis}${companyId ? `&company=${companyId}` : ''}${salesGroup ? `&sales=${salesGroup}` : ''}`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-gold-soft px-3.5 text-xs font-medium text-foreground shadow-card transition-colors hover:bg-gold/30"
            >
              <Factory className="size-3.5" aria-hidden />
              Plant headcount &amp; salary
            </Link>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{scope === 'DEPARTMENT' ? 'Your current HOD appointments (OUMIS); you are excluded.' : basis === 'MIS' ? 'MIS / OUMIS working placement (cost centre & OUMIS department).' : 'Legal / billing company placement.'}</p>
    </div>
    <FormError error={board.error} />
    {board.isError ? <section className="rounded-3xl bg-card p-5 shadow-card"><h1 className="text-2xl font-light">{BOARD_TITLE}</h1><p className="mt-2 text-sm text-muted-foreground">The dashboard could not be opened. Check your role and company selection, then try again.</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" className="min-h-9 rounded-full bg-surface-2 px-4 text-sm" onClick={() => void board.refetch()}>Try again</button>{companyId && <button type="button" className="min-h-9 rounded-full bg-surface-2 px-4 text-sm" onClick={() => setParams(previous => {const next = new URLSearchParams(previous);next.delete('company');return next})}>Return to dashboard</button>}</div></section> : board.isPending || !data ? <OrganisationBoardSkeleton kind={kind} heading="h1" people={!!companyId && scope === 'ROLE' && can('EMPLOYEES')} exports breakdowns={breakdownsFor(can('EMPLOYEE_PERSONAL_DETAILS'))} /> : data.level === 'NONE' ? <section className="space-y-4"><h1 className="text-[26px] font-light sm:text-[30px]">{BOARD_TITLE}</h1><p className="rounded-3xl bg-card px-5 py-8 text-sm text-muted-foreground shadow-card">No companies or departments are available in this view. Ask your access administrator to check the active role and its data scope.</p></section> : <OrganisationBoard heading="h1" board={data} companyHref={data.level === 'COMPANY' ? id => `${to('/organisation-dashboard')}?company=${id}&scope=${scope}&basis=${basis}${salesGroup ? `&sales=${salesGroup}` : ''}` : undefined} {...(scope === 'ROLE' ? links : {})} onExport={() => client.employees.exportOrganisationBoard(input)} onBack={data.company ? () => setParams(previous => { const next = new URLSearchParams(previous); next.delete('company'); return next }) : undefined} />}
  </div>
}
