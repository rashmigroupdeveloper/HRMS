import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowUpRight, CheckCircle2, Download, Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pager } from '@/components/Pager'
import { Pill } from '@/components/Pill'
import { PayrollReadinessSkeleton } from '@/components/skeletons/payroll/PayrollReadinessSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn, downloadFile, formatDate, toDateInput, todayDay } from '@/lib/utils'
import {
  FOLLOWUP_COLUMNS,
  GAP_LABELS,
  READINESS_NOTE,
  READINESS_TITLE,
  STANDING_PILL,
  type ReadinessGap,
} from './components/readiness-labels'

const GAP_TILES: { key: ReadinessGap; label: string; hint: string }[] = [
  { key: 'NO_SALARY', label: 'No salary', hint: 'Needs Salary View · holds regular pay run' },
  { key: 'NO_PAN', label: 'Missing PAN', hint: 'Needs IDs & bank View · 20% TDS risk' },
  { key: 'NO_AADHAAR', label: 'Missing Aadhaar', hint: 'Needs IDs & bank View · UAN KYC' },
  { key: 'NO_BANK', label: 'Bank incomplete', hint: 'Needs IDs & bank View · payment blocker' },
]

export function PayrollReadinessPage() {
  const { ready, can } = useAccess()
  const [params, setParams] = useSearchParams()
  const [exportError, setExportError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const defaultMonth = toDateInput(todayDay()).slice(0, 7)
  const rawMonth = params.get('month') ?? defaultMonth
  const validMonth = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : defaultMonth
  const payMonth = new Date(`${validMonth}-01T00:00:00Z`)
  const rawCompany = params.get('company') ?? ''
  const companyId = /^\d+$/.test(rawCompany) && Number(rawCompany) > 0 ? Number(rawCompany) : undefined
  const rawGap = params.get('gap') ?? ''
  const gap = (rawGap && rawGap in GAP_LABELS ? rawGap : undefined) as ReadinessGap | undefined
  const search = params.get('search') ?? ''
  const rawPage = Number(params.get('page') ?? '1')
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1

  const setParam = (patch: Record<string, string | undefined>) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old)
        for (const [k, v] of Object.entries(patch)) {
          if (v) next.set(k, v)
          else next.delete(k)
        }
        if (!('page' in patch)) next.delete('page')
        return next
      },
      { replace: true },
    )

  const query = useQuery({
    ...orpc.payroll.readiness.get.queryOptions({
      input: {
        payMonth,
        ...(companyId !== undefined && { companyId }),
        ...(gap !== undefined && { gap }),
        ...(search.trim() && { search: search.trim() }),
        page,
        pageSize: 50,
      },
    }),
    enabled: ready && can('PAYROLL'),
  })

  const data = query.data
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const readyCount = data ? data.checklist.filter((c) => c.standing === 'READY').length : 0

  const handleExport = () => {
    setExportError(null)
    setExporting(true)
    void downloadFile(
      () =>
        client.payroll.readiness.export({
          payMonth,
          ...(companyId !== undefined && { companyId }),
          ...(gap !== undefined && { gap }),
          ...(search.trim() && { search: search.trim() }),
        }),
      setExportError,
    ).finally(() => setExporting(false))
  }

  return (
    <div className="home-dashboard space-y-4">
      <Link to="/manage/payroll" className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />Payroll runs
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="page-title flex items-center gap-1.5">
            {READINESS_TITLE}
            <InfoTip label="About payroll readiness & field permissions">
              <p className="font-medium text-foreground">Pre-payroll checklist &amp; KYC audit</p>
              <p className="mt-1">
                Statutory rates, State PT/LWF slabs, income-tax slabs, and loan types are never seeded automatically; configure them from each linked settings screen before running payroll.
              </p>
              <p className="mt-2">
                Employee follow-up checks respect your active role access for Employees, Salary, Personal details, and IDs &amp; bank. Areas you cannot view show as restricted instead of zero.
              </p>
            </InfoTip>
          </h1>
          <p className="max-w-3xl text-sm text-muted-foreground">{READINESS_NOTE}</p>
        </div>

        <Button variant="secondary" disabled={!data || exporting} onClick={handleExport}>
          <Download className="size-4" aria-hidden />{exporting ? 'Preparing Excel…' : 'Follow-up list (Excel)'}
        </Button>
      </header>

      <section className="home-panel grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <Label htmlFor="pr-month">Target pay month</Label>
          <Input
            id="pr-month"
            type="month"
            className="h-9"
            value={validMonth}
            onChange={(e) => setParam({ month: e.target.value || defaultMonth })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pr-company">Company</Label>
          <NativeSelect
            id="pr-company"
            className="w-full [&_select]:h-9 [&_select]:truncate"
            value={rawCompany}
            onChange={(e) => setParam({ company: e.target.value })}
          >
            <NativeSelectOption value="">All within Payroll access</NativeSelectOption>
            {data?.companies.map((c) => (
              <NativeSelectOption key={c.id} value={String(c.id)}>{c.code} · {c.name}</NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="pr-gap">Follow-up gap</Label>
          <NativeSelect
            id="pr-gap"
            className="w-full [&_select]:h-9 [&_select]:truncate"
            value={gap ?? ''}
            onChange={(e) => setParam({ gap: e.target.value })}
          >
            <NativeSelectOption value="">All follow-up gaps</NativeSelectOption>
            {Object.entries(GAP_LABELS).map(([k, label]) => (
              <NativeSelectOption key={k} value={k}>{label}</NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="pr-search">Search employee</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
            <Input
              id="pr-search"
              placeholder="Code, name, plant or location"
              className="h-9 pl-9"
              value={search}
              onChange={(e) => setParam({ search: e.target.value })}
            />
          </div>
        </div>
      </section>

      <FormError error={query.error} />
      {exportError && <p role="alert" className="text-sm text-negative-ink">{exportError}</p>}

      {query.isPending && <PayrollReadinessSkeleton />}

      {data && (
        <>
          <section aria-label="Employee data summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {GAP_TILES.map((tile) => {
              const value = data.counts[tile.key]
              const active = gap === tile.key
              return (
                <button
                  key={tile.key}
                  type="button"
                  disabled={!data.canAuditEmployees || value === null}
                  onClick={() => setParam({ gap: active ? undefined : tile.key })}
                  className={cn(
                    'surface-card flex flex-col justify-between p-4 text-left shadow-card transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-75',
                    active && 'bg-hero text-hero-foreground',
                    !active && data.canAuditEmployees && value !== null && 'hover:bg-gold-soft/60',
                  )}
                >
                  <span className={cn('text-xs font-medium', active ? 'text-hero-foreground/75' : 'text-muted-foreground')}>
                    {tile.label}
                  </span>
                  <span className="mt-2 text-3xl font-light tabular-nums">
                    {value === null ? '—' : value.toLocaleString('en-IN')}
                  </span>
                  <span className={cn('mt-1 text-[11px]', active ? 'text-hero-foreground/75' : 'text-muted-foreground')}>
                    {value === null ? 'Restricted by role scope' : tile.hint}
                  </span>
                </button>
              )
            })}
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-medium">
                Configuration checklist · {formatDate(data.period.from)} – {formatDate(data.period.to)}
              </h2>
              <span className="text-xs text-muted-foreground tabular-nums">
                {readyCount} / {data.checklist.length} ready
              </span>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {data.checklist.map((item) => {
                const [pillText, pillTone] = STANDING_PILL[item.standing]
                return (
                  <div key={item.key} className="surface-card flex flex-col justify-between gap-3 p-4 shadow-card">
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{item.category}</p>
                          <h3 className="text-sm font-medium">{item.title}</h3>
                        </div>
                        <Pill tone={pillTone}>{pillText}</Pill>
                      </div>
                      <p className="text-xs leading-relaxed text-muted-foreground">{item.detail}</p>
                      {item.missingItems.length > 0 && (
                        <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
                          {item.missingItems.slice(0, 4).map((m) => <li key={m}>{m}</li>)}
                          {item.missingItems.length > 4 && (
                            <li>and {(item.missingItems.length - 4).toLocaleString('en-IN')} more (see Excel export)</li>
                          )}
                        </ul>
                      )}
                    </div>
                    <div className="flex justify-end">
                      <Link
                        to={item.setupPath}
                        className="inline-flex items-center gap-1 text-xs font-medium text-foreground hover:underline"
                      >
                        Open setup <ArrowUpRight className="size-3.5" aria-hidden />
                      </Link>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="home-panel min-w-0 space-y-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-medium">Active India-payroll follow-up list</h2>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {data.canAuditEmployees
                    ? `${data.employeesWithGaps.toLocaleString('en-IN')} of ${data.totalChecked.toLocaleString('en-IN')} active staff in scope have at least one missing item.`
                    : 'Employees View is required to inspect per-employee missing salary, work location, PAN, Aadhaar, UAN, or bank records.'}
                  {data.canAuditEmployees && (data.counts.NO_WORK_LOCATION > 0 || (data.counts.NO_UAN ?? 0) > 0 || (data.counts.NO_DOB ?? 0) > 0) && (
                    <>
                      {' · '}Location/State: {data.counts.NO_WORK_LOCATION.toLocaleString('en-IN')}
                      {data.counts.NO_UAN !== null && ` · PF w/o UAN: ${data.counts.NO_UAN.toLocaleString('en-IN')}`}
                      {data.counts.NO_DOB !== null && ` · No DOB: ${data.counts.NO_DOB.toLocaleString('en-IN')}`}
                    </>
                  )}
                </p>
              </div>
              {gap && (
                <Button variant="secondary" size="sm" onClick={() => setParam({ gap: undefined })}>
                  Clear {GAP_LABELS[gap]} filter
                </Button>
              )}
            </div>

            {!data.canAuditEmployees ? (
              <EmptyState icon={CheckCircle2} title="Employee-level audit is restricted" description="Grant Employees View on your active role to review individual missing records." />
            ) : data.items.length === 0 ? (
              <EmptyState icon={CheckCircle2} title="No missing records match your filters" description="All checked employees in this scope have complete records for this view." />
            ) : (
              <>
                <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card">
                  <Table aria-label="Employees needing follow-up before payroll" className="min-w-[820px] table-fixed text-[13px]">
                    <TableHeader className="bg-surface-2/50">
                      <TableRow>
                        {FOLLOWUP_COLUMNS.map((c) => (
                          <TableHead key={c.label} style={{ width: c.width }} className="h-9 px-3 text-xs">{c.label}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.items.map((item) => (
                        <TableRow key={item.employeeCode} className="align-top">
                          <TableCell className="px-3 py-2">
                            <Link to={`/manage/employees/${item.employeeCode}`} className="font-medium hover:underline">
                              {item.name}
                            </Link>
                            <p className="text-xs text-muted-foreground tabular-nums">{item.employeeCode}</p>
                          </TableCell>
                          <TableCell className="px-3 py-2">
                            <p className="font-medium">{item.company.code}</p>
                            <p className="truncate text-xs text-muted-foreground">{item.plant.plantCode} · {item.plant.name}</p>
                          </TableCell>
                          <TableCell className="px-3 py-2">
                            <p className="truncate">{item.department}</p>
                            <p className="truncate text-xs text-muted-foreground">{item.workLocation ?? 'Not set'}</p>
                          </TableCell>
                          <TableCell className="px-3 py-2">
                            <div className="flex flex-wrap gap-1">
                              {item.gaps.map((g) => (
                                <Pill key={g} tone={g === 'NO_SALARY' || g === 'NO_WORK_LOCATION' ? 'negative' : 'warning'} className="py-0.5">
                                  {GAP_LABELS[g]}
                                </Pill>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="px-3 py-2 text-xs leading-relaxed whitespace-normal text-muted-foreground">
                            {item.notes.join(' · ')}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground tabular-nums">
                    Showing {data.items.length} of {data.total.toLocaleString('en-IN')} employees
                  </span>
                  <Pager page={data.page} pages={pages} onPage={(p) => setParam({ page: String(p) })} />
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  )
}
