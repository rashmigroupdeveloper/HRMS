import { SALES_CLASSIFICATION } from '@/lib/choices'
import { useDeferredValue, useState } from 'react'
import { OperationsDesk } from './components/OperationsDesk'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CirclePause, Radio, RefreshCw, ShieldCheck } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { useCurrentUser } from '@/hooks/useCurrentUser'
import { usePortal } from '@/hooks/usePortal'
import { client, orpc } from '@/lib/orpc'
import { FormError } from '@/components/FormError'
import { NotFoundPage } from '@/pages/not-found/NotFoundPage'
import { MasterControlSkeleton } from '@/components/skeletons/master-control/MasterControlSkeleton'
import { OrganisationBoardSkeleton } from '@/components/skeletons/organisation/OrganisationBoardSkeleton'
import { OrganisationBoard } from '@/pages/organisation/components/OrganisationBoard'
import { breakdownsFor } from '@/pages/organisation/labels'
import { hasAccess } from '@/hooks/useAccess'
import { CONTROL_TABS } from './components/labels'
import { ReviewPanel } from './components/ReviewPanel'
import { ExecutionDesk } from './components/ExecutionDesk'
import { ServiceMap } from './components/ServiceMap'
import { ActivityChart } from './components/ActivityChart'
import { MailPanel, RuntimePanel, Toolbox } from './components/OperationsPanels'
import { RunExplorer } from './components/RunExplorer'
import { stamp } from './components/format'
import './master-control.css'

export function MasterControlPage() {
  const cache = useQueryClient()
  const me = useCurrentUser()
  const { to } = usePortal()
  const [params, setParams] = useSearchParams()
  const view = CONTROL_TABS.find((tab) => tab === params.get('view')) ?? 'Overview'
  const status =
    (['ALL', 'OK', 'RUNNING', 'FAILED'].find((value) => value === params.get('status')) as
      | 'ALL'
      | 'OK'
      | 'RUNNING'
      | 'FAILED'
      | undefined) ?? 'ALL'
  const hours = params.get('hours') === '168' ? 168 : 24
  const page = Math.min(10000, Math.max(1, Math.floor(Number(params.get('page')) || 1)))
  const search = (params.get('search') ?? '').slice(0, 100)
  const deferredSearch = useDeferredValue(search)
  const [live, setLive] = useState(true)
  const allowed = me.data?.canMasterControl === true
  const rawCompany = Number(params.get('company'))
  const companyId = Number.isInteger(rawCompany) && rawCompany > 0 ? rawCompany : undefined
  const rawSales = params.get('sales')
  const salesGroup: Parameters<typeof client.masterControl.organisation>[0]['salesGroup'] =
    rawSales === 'SALES' || rawSales === 'NON_SALES' || rawSales === 'NONE' ? rawSales : undefined
  const overview = useQuery({
    ...orpc.masterControl.overview.queryOptions(),
    enabled: allowed,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: live,
    refetchOnReconnect: live,
    refetchInterval: allowed && live ? 15_000 : false,
  })
  const organisation = useQuery({
    ...orpc.masterControl.organisation.queryOptions({ input: { companyId, salesGroup } }),
    enabled: allowed && view === 'Organisation',
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: live,
    refetchOnReconnect: live,
    refetchInterval: live && view === 'Organisation' ? 15_000 : false,
  })
  const runs = useQuery({
    ...orpc.masterControl.runs.queryOptions({ input: { status, search: deferredSearch, hours, page } }),
    enabled: allowed && view === 'Job explorer',
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: live,
    refetchOnReconnect: live,
    refetchInterval: allowed && live && view === 'Job explorer' ? 15_000 : false,
  })
  const update = (values: Record<string, string>) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        for (const [key, value] of Object.entries(values)) next.set(key, value)
        return next
      },
      { replace: true },
    )
  const switchView = (tab: string) => update({ view: tab })
  if (me.data && !allowed) return <NotFoundPage />
  const data = overview.data
  const denied = (error: unknown) =>
    error &&
    typeof error === 'object' &&
    'code' in error &&
    ['NOT_FOUND', 'FORBIDDEN', 'UNAUTHORIZED'].includes(String(error.code))
  // Never keep displaying a cached snapshot after the backend revokes this private capability.
  if (denied(overview.error) || denied(runs.error)) return <NotFoundPage />
  const inspect = (result: string, job = '', range = 24) =>
    update({ view: 'Job explorer', status: result, search: job, hours: String(range), page: '1' })
  const active = view === 'Organisation' ? organisation : view === 'Job explorer' ? runs : overview
  const busy =
    view === 'Organisation' ? organisation.isFetching : overview.isFetching || (view === 'Job explorer' && runs.isFetching)
  const refresh = () => {
    if (['Operations', 'Incidents', 'Workflows', 'Permissions', 'Mail queue'].includes(view)) {
      void cache.refetchQueries({
        type: 'active',
        predicate: (q) =>
          q.queryKey[0] instanceof Array &&
          ['masterControl', 'approvals', 'accounts', 'payroll', 'candidates', 'attendance'].includes(q.queryKey[0][0]),
      })
      return
    }
    if (view === 'Organisation') void organisation.refetch()
    else {
      void overview.refetch()
      if (view === 'Job explorer') void runs.refetch()
    }
  }
  return (
    <div className="mc-workspace">
      <div className="mc-title-row">
        <h1 className="page-title">Master Control</h1>
        <div className="mc-owner">
          <ShieldCheck aria-hidden />
          <span>{me.data?.employeeCode}</span>
        </div>
        <div className="mc-refresh-controls">
          <button type="button" className="mc-live" aria-pressed={live} onClick={() => setLive(!live)}>
            {live ? <Radio aria-hidden="true" /> : <CirclePause aria-hidden="true" />}
            {live ? 'Live · 15s' : 'Paused'}
          </button>
          <button type="button" className="mc-refresh" disabled={busy || !allowed} onClick={refresh}>
            <RefreshCw aria-hidden="true" className={busy ? 'mc-refreshing' : ''} />
            {busy ? 'Checking…' : 'Refresh'}
          </button>
        </div>
      </div>
      <div className="mc-toolbar">
        <nav aria-label="Master Control sections">
          {CONTROL_TABS.map((tab) => (
            <button type="button" key={tab} aria-current={view === tab ? 'page' : undefined} onClick={() => switchView(tab)}>
              {tab}
            </button>
          ))}
        </nav>
        <select aria-label="Master Control section" value={view} onChange={(e) => switchView(e.target.value)}>
          {CONTROL_TABS.map((tab) => (
            <option key={tab}>{tab}</option>
          ))}
        </select>
        <span className="mc-muted" role="status">
          {active.isError ? 'Refresh failed' : active.dataUpdatedAt ? 'Updated' : 'Checking'}
          {active.dataUpdatedAt ? ' · ' + stamp(new Date(active.dataUpdatedAt)) : ''}
        </span>
      </div>
      <FormError error={overview.error} />
      {data?.maintenance?.expiresAt && (
        <div role="status" className="mt-3 text-sm text-warning-ink">
          Maintenance active until {stamp(data.maintenance.expiresAt)} ·{' '}
          <button type="button" className="underline min-h-9" onClick={() => switchView('Operations')}>
            Manage window
          </button>
        </div>
      )}
      {view === 'Organisation' ? (
        <div className="mc-dashboard">
          <label className="flex flex-wrap items-center gap-2 text-xs">
            <span>Sales classification</span>
            <select
              aria-label="Sales classification"
              value={salesGroup ?? ''}
              onChange={(e) => update({ sales: e.target.value })}
              className="min-h-9 rounded-full bg-card px-3"
            >
              <option value="">All employees</option>
              {Object.entries(SALES_CLASSIFICATION).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <FormError error={organisation.error} />
          {organisation.isPending ? (
            <OrganisationBoardSkeleton
              kind={
                companyId
                  ? 'drill'
                  : !hasAccess(me.data, 'EMPLOYEES') && !hasAccess(me.data, 'PAYROLL')
                    ? 'departments'
                    : 'companies'
              }
              exports
              breakdowns={breakdownsFor(hasAccess(me.data, 'EMPLOYEE_PERSONAL_DETAILS'))}
            />
          ) : !organisation.isError && organisation.data && organisation.data.level !== 'NONE' ? (
            <OrganisationBoard
              board={organisation.data}
              onExport={() => client.masterControl.exportOrganisation({ companyId, salesGroup })}
              companyHref={
                organisation.data.level === 'COMPANY'
                  ? (id) => `${to('/master-control')}?view=Organisation&company=${id}${salesGroup ? `&sales=${salesGroup}` : ''}`
                  : undefined
              }
              onBack={organisation.data.company ? () => update({ view: 'Organisation', company: '' }) : undefined}
            />
          ) : organisation.isError ? (
            <div className="surface-card mc-panel">
              <p>The workforce dashboard could not be opened for this selection.</p>
              <button
                type="button"
                className="mt-3 min-h-9 rounded-full bg-surface-2 px-4 text-sm"
                onClick={() => update({ company: '' })}
              >
                Return to dashboard
              </button>
            </div>
          ) : (
            <div className="surface-card mc-panel mc-empty">
              No workforce data is available to this active role. Switch to an authorized HR or payroll role, or use your HOD
              department view.
            </div>
          )}
        </div>
      ) : view === 'Job explorer' ? (
        <div className="mc-dashboard">
          <FormError error={runs.error} />
          <RunExplorer
            data={runs.data}
            pending={runs.isPending}
            error={runs.isError}
            status={status}
            setStatus={(value) => update({ status: value, page: '1' })}
            hours={hours}
            setHours={(value) => update({ hours: value, page: '1' })}
            page={page}
            setPage={(value) => update({ page: String(value) })}
            search={search}
            setSearch={(value) => {
              update({ search: value, page: '1' })
            }}
          />
        </div>
      ) : !data ? (
        overview.isError ? (
          <div className="surface-card mc-panel mc-empty">
            Diagnostics are unavailable. Check your connection and try Refresh.
          </div>
        ) : (
          <MasterControlSkeleton view={view} />
        )
      ) : (
        <div className="mc-dashboard">
          {view === 'Overview' && (
            <>
              <div className="mc-top-grid">
                <ServiceMap data={data} />
                <ReviewPanel data={data} stale={overview.isError} open={switchView} />
              </div>
              <div className="mc-bottom-grid">
                <section className="surface-card mc-panel">
                  <ExecutionDesk data={data} inspect={inspect} />
                  {data.jobs.total > 0 && <ActivityChart data={data} />}
                </section>
                <div className="mc-summary">
                  <MailPanel data={data} open={() => switchView('Mail queue')} />
                  {data.jobs.total > 0 && <RuntimePanel data={data} compact />}
                </div>
              </div>
            </>
          )}
          {(view === 'Operations' ||
            view === 'Incidents' ||
            view === 'Workflows' ||
            view === 'Permissions' ||
            view === 'Mail queue') && <OperationsDesk key={view} live={live} view={view} inspect={inspect} />}
          {view === 'Toolbox' && (
            <div className="mc-bottom-grid mc-tools-grid">
              <Toolbox data={data} />
              <RuntimePanel data={data} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
