import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Check, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pager } from '@/components/Pager'
import { Pill } from '@/components/Pill'
import { SegmentedControl } from '@/components/SegmentedControl'
import { LayoffsPageSkeleton } from '@/components/skeletons/employees/LayoffsPageSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { cn, formatDate, plantLabel } from '@/lib/utils'
import { LayoffDialog, type LayoffDialogState, type LayoffRegisterItem } from './components/LayoffDialog'
import { LAYOFF_COLUMNS, LAYOFF_INFO_NOTE, LAYOFF_STATUS, LAYOFF_STATUS_OPTIONS, LAYOFF_TILES, type LayoffStatusFilter } from './components/layoffs-labels'

const PAGE_SIZE = 50
const MS_PER_DAY = 86_400_000
const selectClass = 'h-9 min-w-0 max-w-full rounded-full bg-card px-3 text-sm shadow-card focus-visible:outline-2 focus-visible:outline-ring'

function layoffDaysLabel(row: LayoffRegisterItem, asOf: Date) {
  if (row.status === 'SCHEDULED') return 'Starts later'
  const end = row.status === 'RETURNED' ? row.rejoinDate!.getTime() : asOf.getTime() + MS_PER_DAY
  const days = Math.round((end - row.startDate.getTime()) / MS_PER_DAY)
  return `${row.status === 'ACTIVE' ? 'Ongoing · ' : ''}${days} ${days === 1 ? 'day' : 'days'}`
}

export function LayoffsPage() {
  const { ready, can } = useAccess()
  const queryClient = useQueryClient()

  const [typedSearch, setTypedSearch] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<LayoffStatusFilter>('ALL')
  const [companyId, setCompanyId] = useState<number | undefined>(undefined)
  const [plantId, setPlantId] = useState<number | undefined>(undefined)
  const [page, setPage] = useState(1)

  const [dialog, setDialog] = useState<LayoffDialogState | null>(null)
  const [deleting, setDeleting] = useState<LayoffRegisterItem | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(typedSearch.trim())
      setPage(1)
    }, 250)
    return () => clearTimeout(timer)
  }, [typedSearch])

  const registerQuery = useQuery({
    ...orpc.employees.layoffs.register.queryOptions({
      input: {
        search: search || undefined,
        status,
        companyId,
        plantId,
        page,
        pageSize: PAGE_SIZE,
      },
    }),
    enabled: ready && can('EMPLOYEES'),
  })

  const deleteMutation = useMutation(
    orpc.employees.layoffs.delete.mutationOptions({
      onSuccess: () => {
        setDeleting(null)
        void queryClient.invalidateQueries({ queryKey: orpc.employees.layoffs.key() })
      },
    }),
  )

  const data = registerQuery.data
  const companies = data?.options.companies ?? []
  const plantsForCompany = (data?.options.plants ?? []).filter((p) => !companyId || p.companyId === companyId)
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const canWriteAny = can('EMPLOYEES', 'WRITE')

  const hasFilters = Boolean(search || status !== 'ALL' || companyId || plantId)

  function resetFilters() {
    setTypedSearch('')
    setSearch('')
    setStatus('ALL')
    setCompanyId(undefined)
    setPlantId(undefined)
    setPage(1)
  }

  return (
    <div className="home-dashboard space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="page-title">Lay offs & return to work</h1>
          <InfoTip label="About lay offs">{LAYOFF_INFO_NOTE}</InfoTip>
        </div>
        {canWriteAny && (
          <Button variant="gold" onClick={() => setDialog({ mode: 'create' })}>
            <Plus /> Record lay off
          </Button>
        )}
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <label className="relative min-w-44 flex-1 sm:max-w-72">
            <Search aria-hidden className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
            <Input
              aria-label="Search employee or reason"
              placeholder="Name, code or reason…"
              className="h-9 rounded-full bg-card pl-9 shadow-card"
              value={typedSearch}
              onChange={(e) => setTypedSearch(e.target.value)}
            />
          </label>

          {companies.length > 1 && (
            <select
              aria-label="Company"
              className={cn(selectClass, 'w-full sm:w-auto sm:max-w-52')}
              value={companyId ?? ''}
              onChange={(e) => {
                const next = e.target.value ? Number(e.target.value) : undefined
                setCompanyId(next)
                setPlantId(undefined)
                setPage(1)
              }}
            >
              <option value="">All companies</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.name}
                </option>
              ))}
            </select>
          )}

          {plantsForCompany.length > 1 && (
            <select
              aria-label="Plant"
              className={cn(selectClass, 'w-full sm:w-auto sm:max-w-52')}
              value={plantId ?? ''}
              onChange={(e) => {
                setPlantId(e.target.value ? Number(e.target.value) : undefined)
                setPage(1)
              }}
            >
              <option value="">All plants</option>
              {plantsForCompany.map((p) => (
                <option key={p.id} value={p.id}>
                  {plantLabel(p)}
                </option>
              ))}
            </select>
          )}
        </div>

        <SegmentedControl
          label="Lay-off status"
          value={status}
          onChange={(next) => {
            setStatus(next)
            setPage(1)
          }}
          options={LAYOFF_STATUS_OPTIONS}
        />
      </div>

      <FormError error={registerQuery.error ?? deleteMutation.error} />

      {registerQuery.isError ? (
        <div className="home-panel space-y-3 py-8 text-center">
          <p className="text-sm">The lay-off register could not be loaded.</p>
          <Button variant="secondary" onClick={() => void registerQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : registerQuery.isPending || !data ? (
        <LayoffsPageSkeleton />
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {LAYOFF_TILES.map((tile) => {
              const count = data.summary[tile.key]
              const highlight = tile.key === 'active' && count > 0
              const activeFilter =
                (tile.key === 'all' && status === 'ALL') ||
                (tile.key === 'active' && status === 'ACTIVE') ||
                (tile.key === 'returned' && status === 'RETURNED')
              return (
                <button
                  key={tile.key}
                  type="button"
                  onClick={() => {
                    setStatus(tile.key === 'all' ? 'ALL' : tile.key === 'active' ? 'ACTIVE' : 'RETURNED')
                    setPage(1)
                  }}
                  className={cn(
                    'surface-card rounded-2xl p-3 text-left transition-colors sm:px-4 sm:py-3.5',
                    highlight && 'bg-gold-soft',
                    activeFilter && 'ring-2 ring-foreground/20',
                  )}
                >
                  <p className="text-xs text-muted-foreground">{tile.label}</p>
                  <p className="mt-1 text-xl font-medium tracking-tight tabular-nums sm:text-2xl">{count.toLocaleString('en-IN')}</p>
                  <p className="mt-0.5 hidden text-xs text-muted-foreground sm:block">{tile.hint}</p>
                </button>
              )
            })}
          </div>

          <section className="home-panel overflow-hidden">
            {data.items.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title={hasFilters ? 'No matching lay offs' : 'No lay offs recorded'}
                  hint={hasFilters ? 'Adjust or clear filters to see other records inside your access.' : 'Recorded temporary lay offs and return dates appear here.'}
                >
                  {hasFilters ? (
                    <Button variant="secondary" onClick={resetFilters}>
                      Clear filters
                    </Button>
                  ) : (
                    canWriteAny && (
                      <Button variant="gold" onClick={() => setDialog({ mode: 'create' })}>
                        <Plus /> Record lay off
                      </Button>
                    )
                  )}
                </EmptyState>
              </div>
            ) : (
              <>
                <div className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.9fr)_auto] gap-4 border-b px-4 py-2.5 text-xs font-medium text-muted-foreground md:grid">
                  {LAYOFF_COLUMNS.map((col, i) => (
                    <span key={col} className={i === LAYOFF_COLUMNS.length - 1 ? 'text-right' : undefined}>
                      {col}
                    </span>
                  ))}
                </div>
                <div className="divide-y">
                  {data.items.map((row) => (
                    <div
                      key={row.id}
                      className="grid gap-2.5 px-4 py-3 text-sm md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.9fr)_auto] md:items-center md:gap-4"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            to={`/manage/employees/${row.employee.employeeCode}?tab=job`}
                            className="truncate font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            {row.employee.name}
                          </Link>
                          {row.employee.status === 'EXITED' && <Pill tone="neutral">Exited</Pill>}
                          {row.employee.status === 'ON_NOTICE' && <Pill tone="info">On notice</Pill>}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {row.employee.employeeCode} · {row.employee.company.code} · {row.employee.plant.name}
                          {row.employee.department ? ` · ${row.employee.department.name}` : ''}
                        </p>
                      </div>

                      <div>
                        <p className="tabular-nums">
                          {formatDate(row.startDate)} → {row.rejoinDate ? formatDate(row.rejoinDate) : 'No return date'}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">{layoffDaysLabel(row, data.asOf)}</p>
                      </div>

                      <p className="line-clamp-2 text-sm text-foreground/90" title={row.reason}>
                        {row.reason}
                      </p>

                      <div>
                        <Pill tone={LAYOFF_STATUS[row.status].tone}>{LAYOFF_STATUS[row.status].label}</Pill>
                        {(row.changedBy || row.addedBy) && (
                          <p className="mt-1 truncate text-xs text-muted-foreground">by {(row.changedBy ?? row.addedBy)!.name}</p>
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-1.5">
                        {row.canChange ? (
                          <>
                            {row.status === 'ACTIVE' && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setDialog({ mode: 'edit', row, focusReturn: true })}
                              >
                                <Check className="size-3.5" /> Mark returned
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Edit lay off for ${row.employee.name}`}
                              onClick={() => setDialog({ mode: 'edit', row })}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Delete lay off for ${row.employee.name}`}
                              onClick={() => setDeleting(row)}
                            >
                              <Trash2 className="size-4 text-negative-ink" />
                            </Button>
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">View only</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <footer className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    Showing {((page - 1) * PAGE_SIZE + 1).toLocaleString('en-IN')}–
                    {Math.min(page * PAGE_SIZE, data.total).toLocaleString('en-IN')} of {data.total.toLocaleString('en-IN')}
                  </span>
                  <Pager page={page} pages={pages} onPage={setPage} />
                </footer>
              </>
            )}
          </section>
        </div>
      )}

      {dialog && <LayoffDialog key={dialog.mode === 'edit' ? dialog.row.id : 'create'} state={dialog} onClose={() => setDialog(null)} />}

      {deleting && (
        <ConfirmDialog
          title="Remove lay off record?"
          description={`Remove the lay off from ${formatDate(deleting.startDate)} for ${deleting.employee.name} (${deleting.employee.employeeCode}). Change history keeps what was entered.`}
          confirm={deleteMutation.isPending ? 'Removing…' : 'Remove'}
          pending={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate({ id: deleting.id })}
          onClose={() => {
            deleteMutation.reset()
            setDeleting(null)
          }}
        />
      )}
    </div>
  )
}
