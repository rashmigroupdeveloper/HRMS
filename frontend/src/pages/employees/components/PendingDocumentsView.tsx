import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronLeft, ChevronRight, Download, Lock, RotateCcw, Search, X } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { PendingDocumentsSkeleton } from '@/components/skeletons/employees/PendingDocumentsSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAccess } from '@/hooks/useAccess'
import { SALES_CLASSIFICATION } from '@/lib/choices'
import { client, orpc } from '@/lib/orpc'
import { cn, errorMessage, formatDoneBy } from '@/lib/utils'
import { DocumentReasonDialog } from './DocumentReasonDialog'
import { DOCUMENT_ORIGINS, DOCUMENT_QUEUE_COLUMNS, DOCUMENT_QUEUE_SUMMARY, DOCUMENT_UPLOAD_NOTE } from './document-labels'
import { DOCUMENT_TYPE } from './labels'

type QueueItem = Awaited<ReturnType<typeof client.employees.documents.queue>>['items'][number]
type Origin = NonNullable<Parameters<typeof client.employees.documents.queue>[0]['origin']>
type DocType = NonNullable<Parameters<typeof client.employees.documents.queue>[0]['type']>

const positiveId = (v: string | null) => (v && /^\d+$/.test(v) && Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : undefined)
const kb = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

export function PendingDocumentsView() {
  const { ready, can } = useAccess()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState(params.get('search') ?? '')
  const deferredSearch = useDeferredValue(search)
  const [rejecting, setRejecting] = useState<QueueItem | null>(null)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const queryClient = useQueryClient()

  const rawOrigin = params.get('origin')
  const origin: Origin = DOCUMENT_ORIGINS.some(([k]) => k === rawOrigin) ? (rawOrigin as Origin) : 'ALL'
  const rawType = params.get('type')
  const docType: DocType | undefined = rawType && rawType in DOCUMENT_TYPE ? (rawType as DocType) : undefined
  const rawSales = params.get('sales')
  const salesGroup: Parameters<typeof client.employees.documents.queue>[0]['salesGroup'] =
    rawSales === 'SALES' || rawSales === 'NON_SALES' || rawSales === 'NONE' ? rawSales : undefined

  const valid =
    (!rawOrigin || DOCUMENT_ORIGINS.some(([k]) => k === rawOrigin)) &&
    (!rawType || !!docType) &&
    (!rawSales || !!salesGroup) &&
    ['company', 'plant', 'department', 'page'].every((k) => !params.has(k) || !!positiveId(params.get(k)))

  const filter = {
    search: deferredSearch.trim() || undefined,
    type: docType,
    origin,
    salesGroup,
    companyIds: positiveId(params.get('company')) ? [positiveId(params.get('company'))!] : undefined,
    plantIds: positiveId(params.get('plant')) ? [positiveId(params.get('plant'))!] : undefined,
    departmentIds: positiveId(params.get('department')) ? [positiveId(params.get('department'))!] : undefined,
  }
  const page = Math.min(positiveId(params.get('page')) ?? 1, 100_000)

  const queue = useQuery({
    ...orpc.employees.documents.queue.queryOptions({ input: { ...filter, page, pageSize: 25 } }),
    enabled: valid && ready && can('EMPLOYEES') && can('EMPLOYEE_DOCUMENTS'),
    placeholderData: keepPreviousData,
  })
  const data = queue.isError ? undefined : queue.data
  const stale = queue.isFetching || search !== deferredSearch

  const review = useMutation({
    ...orpc.employees.documents.review.mutationOptions(),
    onSuccess: () => {
      setRejecting(null)
      void queryClient.invalidateQueries({ queryKey: orpc.employees.documents.key() })
    },
  })

  function change(key: string, value: string) {
    setParams(
      (old) => {
        const p = new URLSearchParams(old)
        p.set('view', 'documents')
        if (value) p.set(key, value)
        else p.delete(key)
        if (key !== 'page') p.delete('page')
        if (key === 'company') {
          p.delete('plant')
          p.delete('department')
        }
        if (key === 'plant') p.delete('department')
        return p
      },
      { replace: true },
    )
  }

  async function viewFile(item: QueueItem) {
    setDownloadError(null)
    try {
      const blob = await client.employees.documents.download({ id: item.id })
      const url = URL.createObjectURL(blob)
      window.open(url, '_blank', 'noopener')
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (cause) {
      setDownloadError(errorMessage(cause))
    }
  }

  const typeOptions = (Object.entries(DOCUMENT_TYPE) as [DocType, string][]).sort((a, b) => a[1].localeCompare(b[1]))

  return (
    <section className="min-w-0 space-y-3 rounded-3xl bg-card p-4 shadow-card sm:p-5">
      <div>
        <h2 className="text-lg font-medium tracking-tight">Pending documents queue</h2>
        <p className="text-xs text-muted-foreground">{DOCUMENT_UPLOAD_NOTE}</p>
      </div>

      <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-4">
        <div className="col-span-2 space-y-1 sm:col-span-1">
          <Label htmlFor="docs-queue-search" className="text-xs text-muted-foreground">
            Employee
          </Label>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="docs-queue-search"
              value={search}
              placeholder="Name or code"
              maxLength={100}
              className="h-9 rounded-xl pl-9"
              onChange={(e) => {
                setSearch(e.target.value)
                change('page', '')
              }}
            />
          </div>
        </div>

        <label className="space-y-1">
          <span className="text-xs text-muted-foreground">Submission source</span>
          <NativeSelect aria-label="Document submission source" value={origin} className="w-full [&_select]:h-9 [&_select]:w-full [&_select]:rounded-xl" onChange={(e) => change('origin', e.target.value === 'ALL' ? '' : e.target.value)}>
            {DOCUMENT_ORIGINS.map(([value, label]) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>

        <label className="space-y-1">
          <span className="text-xs text-muted-foreground">Document type</span>
          <NativeSelect aria-label="Pending document type" value={docType ?? ''} className="w-full [&_select]:h-9 [&_select]:w-full [&_select]:rounded-xl" onChange={(e) => change('type', e.target.value)}>
            <NativeSelectOption value="">All document types</NativeSelectOption>
            {typeOptions.map(([value, label]) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>

        <label className="col-span-2 space-y-1 sm:col-span-1">
          <span className="text-xs text-muted-foreground">Sales classification</span>
          <NativeSelect aria-label="Pending documents Sales classification" value={salesGroup ?? ''} className="w-full [&_select]:h-9 [&_select]:w-full [&_select]:rounded-xl" onChange={(e) => change('sales', e.target.value)}>
            <NativeSelectOption value="">All employees</NativeSelectOption>
            {Object.entries(SALES_CLASSIFICATION).map(([key, label]) => (
              <NativeSelectOption key={key} value={key}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      </div>

      <details className="rounded-xl bg-surface-2/50 px-3">
        <summary className="flex min-h-10 cursor-pointer flex-wrap items-center justify-between gap-2 text-sm focus-visible:outline-2 focus-visible:outline-ring">
          <span>Company, plant &amp; department</span>
          <span className="text-xs text-muted-foreground">{['company', 'plant', 'department'].filter((k) => params.has(k)).length || 'All'} within your access</span>
        </summary>
        <div className="flex flex-wrap gap-2 pb-3">
          {(['company', 'plant', 'department'] as const).map((key, i) => {
            const options = data?.options[(['companies', 'plants', 'departments'] as const)[i]!]
            const selected = positiveId(params.get(key))
            return (
              <label key={key} className="min-w-0 space-y-1">
                <span className="block text-xs text-muted-foreground capitalize">{key}</span>
                <NativeSelect
                  aria-label={key[0]!.toUpperCase() + key.slice(1)}
                  value={params.get(key) ?? ''}
                  onChange={(e) => change(key, e.target.value)}
                  className="min-w-0 [&_select]:h-9 [&_select]:max-w-60 [&_select]:rounded-full"
                >
                  <NativeSelectOption value="">Every {key}</NativeSelectOption>
                  {params.has(key) && !options?.some((o) => o.id === selected) && <NativeSelectOption value={params.get(key)!}>Selected {key}</NativeSelectOption>}
                  {options?.map((o) => (
                    <NativeSelectOption key={o.id} value={String(o.id)}>
                      {o.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
            )
          })}
          <Button
            variant="ghost"
            className="mt-auto min-h-9 rounded-full"
            onClick={() => {
              setSearch('')
              setParams({ view: 'documents' }, { replace: true })
            }}
          >
            <RotateCcw aria-hidden />
            Reset
          </Button>
        </div>
      </details>

      {!valid && (
        <p role="alert" className="text-sm text-negative-ink">
          Use valid filter values.
        </p>
      )}
      {downloadError && <p className="text-sm text-negative-ink">{downloadError}</p>}
      <FormError error={review.error ?? queue.error} />
      {valid && queue.isPending && <PendingDocumentsSkeleton />}

      {valid && data && (
        <div className={cn('space-y-3 transition-opacity', stale && 'opacity-70')}>
          <dl className="grid grid-cols-2 gap-2 border-y border-border/60 py-3 sm:grid-cols-4">
            {[
              { label: DOCUMENT_QUEUE_SUMMARY[0], value: data.summary.totalPending, next: '' as const, pressed: origin === 'ALL' },
              { label: DOCUMENT_QUEUE_SUMMARY[1], value: data.summary.employeeSubmitted, next: 'EMPLOYEE' as const, pressed: origin === 'EMPLOYEE' },
              { label: DOCUMENT_QUEUE_SUMMARY[2], value: data.summary.readyToReview, accent: 'positive' as const },
              { label: DOCUMENT_QUEUE_SUMMARY[3], value: data.summary.sensitiveLocked, accent: 'warning' as const },
            ].map((tile) =>
              tile.next !== undefined ? (
                <button
                  key={tile.label}
                  type="button"
                  aria-pressed={tile.pressed}
                  onClick={() => change('origin', tile.pressed ? '' : tile.next)}
                  className={cn(
                    'rounded-2xl px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                    tile.pressed ? 'bg-hero text-hero-foreground' : 'bg-surface-2/50 hover:bg-surface-2 text-foreground',
                  )}
                >
                  <dt className={cn('text-xs', tile.pressed ? 'text-hero-foreground/75' : 'text-muted-foreground')}>{tile.label}</dt>
                  <dd className="mt-0.5 text-2xl font-light tabular-nums">{tile.value.toLocaleString('en-IN')}</dd>
                </button>
              ) : (
                <div key={tile.label} className="rounded-2xl bg-surface-2/50 px-3 py-2">
                  <dt className="text-xs text-muted-foreground">{tile.label}</dt>
                  <dd className={cn('mt-0.5 text-2xl font-light tabular-nums', tile.value > 0 && tile.accent === 'positive' && 'text-positive-ink', tile.value > 0 && tile.accent === 'warning' && 'text-warning-ink')}>
                    {tile.value.toLocaleString('en-IN')}
                  </dd>
                </div>
              ),
            )}
          </dl>

          <p className="text-xs text-muted-foreground">Pending submissions appear oldest-first inside your directory and document access.</p>

          {data.total === 0 ? (
            <EmptyState
              className="py-6"
              title="No pending documents to review"
              hint={origin !== 'ALL' || docType || search ? 'Clear the filters above to check all submissions.' : 'All submitted employee documents inside your scope have been reviewed.'}
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table className="max-md:[&_th]:px-1.5 max-md:[&_td]:px-1.5">
                  <TableHeader>
                    <TableRow>
                      {DOCUMENT_QUEUE_COLUMNS.map((c) => (
                        <TableHead key={c.label} className={c.className}>
                          {c.label}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((d) => (
                      <TableRow key={d.id} className="h-20">
                        <TableCell className="whitespace-normal break-words">
                          <Link
                            to={`/manage/employees/${d.employee.employeeCode}`}
                            className="inline-flex min-h-9 items-center font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            {d.employee.name}
                          </Link>
                          <p className="text-xs text-muted-foreground tabular-nums">{d.employee.employeeCode}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground md:hidden">{formatDoneBy(d.createdAt, d.uploadedBy)}</p>
                        </TableCell>
                        <TableCell className="whitespace-normal">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-sm">{DOCUMENT_TYPE[d.type]}</span>
                            <Pill tone={d.selfSubmitted ? 'warning' : 'neutral'}>{d.selfSubmitted ? 'Employee upload' : 'HR upload'}</Pill>
                          </div>
                          {d.locked ? (
                            <p className="mt-1 flex items-start gap-1.5 text-xs text-muted-foreground">
                              <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                              <span>{d.reviewHint ?? 'Needs more access'}</span>
                            </p>
                          ) : (
                            <p className="mt-1 text-xs text-muted-foreground break-words">
                              <span className="break-all">{d.fileName}</span>{' '}
                              <span className="whitespace-nowrap">· {kb(d.sizeBytes)}</span>
                            </p>
                          )}
                          {d.reviewHint && !d.locked && <p className="mt-0.5 text-xs text-muted-foreground">{d.reviewHint}</p>}
                        </TableCell>
                        <TableCell className="hidden whitespace-normal text-xs text-muted-foreground md:table-cell">
                          {formatDoneBy(d.createdAt, d.uploadedBy)}
                        </TableCell>
                        <TableCell className="hidden whitespace-normal lg:table-cell">
                          <p className="text-sm">{d.employee.company.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {d.employee.plant.name} · {d.employee.department?.name ?? 'No department'}
                          </p>
                          <p className="text-xs text-muted-foreground">{d.employee.salesClassification}</p>
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1">
                            {!d.locked && (
                              <Button variant="ghost" size="sm" className="min-h-9 rounded-full" onClick={() => void viewFile(d)} title="Open document">
                                <Download aria-hidden />
                                <span className="sr-only sm:not-sr-only">View</span>
                              </Button>
                            )}
                            {d.canReview && (
                              <>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="min-h-9 rounded-full text-positive-ink hover:text-positive-ink"
                                  disabled={review.isPending}
                                  onClick={() => review.mutate({ id: d.id, status: 'VERIFIED' })}
                                >
                                  <Check aria-hidden />
                                  Verify
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="min-h-9 rounded-full text-negative-ink hover:text-negative-ink"
                                  disabled={review.isPending}
                                  onClick={() => setRejecting(d)}
                                >
                                  <X aria-hidden />
                                  <span className="sr-only sm:not-sr-only">Reject</span>
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <nav aria-label="Pending documents pages" className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {data.items.length ? (page - 1) * 25 + 1 : 0}–{data.items.length ? Math.min(page * 25, data.total) : 0} of {data.total} pending
                </span>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" className="size-9 rounded-full" aria-label="Previous page" disabled={page <= 1 || stale} onClick={() => change('page', page - 1 > 1 ? String(page - 1) : '')}>
                    <ChevronLeft aria-hidden />
                  </Button>
                  <span>Page {page}</span>
                  <Button variant="ghost" size="sm" className="size-9 rounded-full" aria-label="Next page" disabled={page * 25 >= data.total || stale} onClick={() => change('page', String(page + 1))}>
                    <ChevronRight aria-hidden />
                  </Button>
                </div>
              </nav>
            </>
          )}
        </div>
      )}

      {rejecting && (
        <DocumentReasonDialog
          title={`Reject ${DOCUMENT_TYPE[rejecting.type]}?`}
          label="What is wrong with it"
          confirm="Reject"
          onClose={() => setRejecting(null)}
          onConfirm={(rejectionReason) => review.mutate({ id: rejecting.id, status: 'REJECTED', rejectionReason })}
        />
      )}
    </section>
  )
}
