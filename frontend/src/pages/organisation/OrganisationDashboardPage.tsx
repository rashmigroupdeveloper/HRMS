import { useQuery } from '@tanstack/react-query'
import { Factory, TrendingUp } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { FormError } from '@/components/FormError'
import { OrganisationBoardSkeleton } from '@/components/skeletons/organisation/OrganisationBoardSkeleton'
import { useAccess } from '@/hooks/useAccess'
import { useOrganisationLinks } from '@/hooks/useOrganisationLinks'
import { usePortal } from '@/hooks/usePortal'
import { client, orpc } from '@/lib/orpc'
import { cn } from '@/lib/utils'
import { OrganisationBoard } from './components/OrganisationBoard'
import { WorkforceFilters } from './components/WorkforceFilters'
import { BOARD_TITLE, breakdownsFor } from './labels'

export function OrganisationDashboardPage() {
  const { can, me, ready } = useAccess()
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
  // Switching whose people or the level leaves the opened company; the basis and the sales filter keep it.
  const update = (key: 'scope' | 'basis' | 'view' | 'sales', value: string | null) => setParams(previous => {
    const next = new URLSearchParams(previous)
    if (value === null) next.delete(key); else next.set(key, value)
    if (key !== 'basis' && key !== 'sales') next.delete('company')
    return next
  })
  const leaveCompany = () => setParams(previous => { const next = new URLSearchParams(previous); next.delete('company'); return next })
  // Opening a company (or coming back) is a new screen: it slides in from the side it came from and starts at the top,
  // so the change cannot be missed. The first visit only fades up. The motion is keyed on the company, not on loading,
  // so the skeleton turning into the counts does not play it twice.
  const [screen, setScreen] = useState({ company: companyId, motion: 'crextio-enter' })
  if (screen.company !== companyId) setScreen({ company: companyId, motion: companyId ? 'crextio-drill' : 'crextio-drill-back' })
  const seen = useRef(false)
  useEffect(() => {
    if (seen.current) window.scrollTo({ top: 0 })
    seen.current = true
  }, [companyId])
  // The skeleton's shape waits for the access (not yet loaded is not "no access"), so it does not change under the eyes.
  const kind = companyId ? 'drill' : scope === 'DEPARTMENT' || view === 'DEPARTMENTS' || (ready && !can('EMPLOYEES') && !can('PAYROLL')) ? 'departments' : 'companies'
  const heads = portal === 'manage' && (me?.hodPosts ?? 0) > 0
  const toolbar = <WorkforceFilters heads={heads} scope={scope} basis={basis} show={view} sales={salesGroup} onChange={update} />
  // the buttons the page adds to the board's header
  const actions = <>
    {scope === 'DEPARTMENT' && (me?.hodPosts ?? 0) > 0 && <Link to="/ess/my-department" className="inline-flex h-10 items-center rounded-full bg-card px-4 text-sm shadow-card outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring">Open department people in self-service</Link>}
    {scope === 'ROLE' && portal === 'manage' && can('SALARY') && (can('EMPLOYEES') || can('PAYROLL')) && (
      <>
        <Link
          to={`/manage/payroll/plant-report?source=${can('EMPLOYEES') ? 'ACTIVE' : 'PAYROLL'}&basis=${basis}${companyId ? `&company=${companyId}` : ''}${salesGroup ? `&sales=${salesGroup}` : ''}`}
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-card px-4 text-sm shadow-card outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Factory className="size-4" aria-hidden />
          Plant headcount &amp; salary
        </Link>
        <Link
          to={`/manage/payroll/incentives${companyId ? `?company=${companyId}` : ''}`}
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-card px-4 text-sm shadow-card outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <TrendingUp className="size-4" aria-hidden />
          Variable pay &amp; incentives
        </Link>
      </>
    )}
  </>
  return <div key={companyId ?? 'all'} className={cn('space-y-4', screen.motion)}>
    <FormError error={board.error} />
    {board.isError
      ? <section className="space-y-4">
        <h1 className="page-title">{BOARD_TITLE}</h1>
        {toolbar}
        <div className="surface-card p-5 shadow-card">
          <p className="text-sm text-muted-foreground">The dashboard could not be opened. Check your role and company selection, then try again.</p>
          <div className="mt-3 flex flex-wrap gap-2"><button type="button" className="min-h-9 rounded-full bg-surface-2 px-4 text-sm" onClick={() => void board.refetch()}>Try again</button>{companyId && <button type="button" className="min-h-9 rounded-full bg-surface-2 px-4 text-sm" onClick={leaveCompany}>Return to dashboard</button>}</div>
        </div>
      </section>
      : board.isPending || !data
        ? <OrganisationBoardSkeleton kind={kind} heading="h1" toolbar={toolbar} actions={actions} people={!!companyId && scope === 'ROLE' && can('EMPLOYEES')} exports breakdowns={breakdownsFor(can('EMPLOYEE_PERSONAL_DETAILS'))} />
        : data.level === 'NONE'
          ? <section className="space-y-4">
            <h1 className="page-title">{BOARD_TITLE}</h1>
            {toolbar}
            <p className="surface-card px-5 py-8 text-sm text-muted-foreground shadow-card">No companies or departments are available in this view. Ask your access administrator to check the active role and its data scope.</p>
          </section>
          : <OrganisationBoard heading="h1" board={data} toolbar={toolbar} actions={actions} companyHref={data.level === 'COMPANY' ? id => `${to('/organisation-dashboard')}?company=${id}&scope=${scope}&basis=${basis}${salesGroup ? `&sales=${salesGroup}` : ''}` : undefined} {...(scope === 'ROLE' ? links : {})} onExport={() => client.employees.exportOrganisationBoard(input)} onBack={data.company ? leaveCompany : undefined} />}
  </div>
}
