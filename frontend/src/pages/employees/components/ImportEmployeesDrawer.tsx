import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, Download, FileSpreadsheet, History, KeyRound, Lock, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { SegmentedControl } from '@/components/SegmentedControl'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn, downloadFile, formatDoneBy } from '@/lib/utils'

// Excel import of employees (Employees: Edit; ID, PF/ESIC & bank columns: IDs, bank & statutory Edit).
// Download the template, fill one row per employee, upload to preview every row (problems + Adds/Updates + IDs & Bank
// scope), then save atomically (all rows or none). Empty cells preserve saved fields; masked numbers matching last 4
// digits keep saved encrypted IDs and salary bank accounts untouched.

type RowFilter = 'ALL' | 'ERRORS' | 'SENSITIVE'

const formatFileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.ceil(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

export function ImportEmployeesDrawer({ onClose }: { onClose: () => void }) {
  const { can } = useAccess()
  const canIdsBank = can('EMPLOYEE_IDS_BANK', 'WRITE')
  const queryClient = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [rowFilter, setRowFilter] = useState<RowFilter>('ALL')
  const [templateError, setTemplateError] = useState<string | null>(null)
  const [reportError, setReportError] = useState<string | null>(null)
  const history = useQuery(orpc.employees.imports.history.queryOptions())
  const refreshHistory = () => void queryClient.invalidateQueries({ queryKey: orpc.employees.imports.history.key() })
  const check = useMutation(orpc.employees.imports.upload.mutationOptions({ onSuccess: refreshHistory }))
  const save = useMutation(
    orpc.employees.imports.upload.mutationOptions({
      onSuccess: () => {
        refreshHistory()
        void queryClient.invalidateQueries({ queryKey: orpc.employees.key() })
      },
    }),
  )
  const report = (id: number) => {
    setReportError(null)
    void downloadFile(() => client.employees.imports.errorReport({ id }), setReportError)
  }
  const result = save.data ?? check.data
  const saved = save.data?.saved === true
  const sensitiveRows = result?.sensitiveRows ?? result?.rows.filter((r) => r.hasSensitive).length ?? 0

  // Problems first, then file order; narrowed optionally by the result filter pill.
  const rows = [...(result?.rows ?? [])]
    .sort((a, b) => Number(b.errors.length > 0) - Number(a.errors.length > 0) || a.rowNumber - b.rowNumber)
    .filter((r) => {
      if (rowFilter === 'ERRORS') return r.errors.length > 0
      if (rowFilter === 'SENSITIVE') return Boolean(r.hasSensitive)
      return true
    })

  const choose = (picked: File | null) => {
    setFile(picked)
    setRowFilter('ALL')
    check.reset()
    save.reset()
    if (picked) check.mutate({ file: picked })
  }

  return (
    <FormDrawer
      onClose={onClose}
      dirty={!!file && !saved}
      busy={save.isPending}
      width={820}
      title="Import employees from Excel"
      description="Add working employees or update existing records in bulk — including encrypted Aadhaar, PAN, UAN, PF / ESIC and salary bank details."
      footer={
        <>
          <DrawerCancel disabled={save.isPending}>{saved ? 'Close' : 'Cancel'}</DrawerCancel>
          {!saved && (
            <Button
              variant="gold"
              disabled={!file || !result || result.withErrors > 0 || save.isPending || check.isPending}
              onClick={() => file && save.mutate({ file, save: true })}
            >
              {save.isPending ? 'Saving…' : result && result.withErrors === 0 ? `Save ${result.total} row${result.total === 1 ? '' : 's'}` : 'Save'}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        {/* Active-role capability & safe merge posture */}
        <section
          className={cn(
            'flex flex-wrap items-start gap-3 rounded-2xl border px-3.5 py-3 text-xs sm:px-4',
            canIdsBank ? 'border-positive/25 bg-positive/10' : 'border-border/70 bg-surface-2/60',
          )}
        >
          <span
            className={cn(
              'mt-0.5 grid size-7 shrink-0 place-items-center rounded-xl',
              canIdsBank ? 'bg-card text-positive-ink' : 'bg-card text-muted-foreground',
            )}
          >
            {canIdsBank ? <ShieldCheck className="size-4" aria-hidden /> : <Lock className="size-4" aria-hidden />}
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-foreground">
                {canIdsBank ? 'Directory + encrypted IDs, statutory & salary bank' : 'Directory & job fields only'}
              </span>
              <Pill tone={canIdsBank ? 'positive' : 'neutral'}>
                {canIdsBank ? 'IDs & Bank: Edit' : 'IDs & Bank locked'}
              </Pill>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              {canIdsBank
                ? 'Empty cells keep existing values untouched. Masked numbers ending in the saved last 4 digits (e.g. XXXX-XXXX-1234 or XXXX5678) keep stored encrypted values.'
                : 'Leave Aadhaar, PAN, UAN, PF / ESIC and salary bank columns blank, or switch to a role with Employee · IDs, bank & statutory Edit.'}
            </p>
          </div>
        </section>

        {/* Step cards */}
        <ol className="space-y-3">
          <li className="flex items-start gap-3 rounded-2xl bg-surface-2/40 p-3.5 sm:p-4">
            <Step n={1} />
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-medium">Download template and fill one row per employee</p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Leave code blank for automatic company series, or enter an existing code to update only filled columns.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-9 shrink-0 rounded-full"
                  onClick={() => void downloadFile(() => client.employees.imports.template(), setTemplateError)}
                >
                  <Download className="size-3.5" aria-hidden /> Download template
                </Button>
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                <span className="inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-1 text-muted-foreground ring-1 ring-border/60">
                  Core &amp; placement dropdowns
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-2.5 py-1 text-foreground ring-1 ring-border/60">
                  <KeyRound className="size-3 shrink-0 text-warning-ink" aria-hidden />
                  Aadhaar · PAN · PF / ESIC · Bank
                </span>
              </div>
              {templateError && <p className="text-xs text-negative-ink">{templateError}</p>}
            </div>
          </li>

          <li className="flex items-start gap-3 rounded-2xl bg-surface-2/40 p-3.5 sm:p-4">
            <Step n={2} />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-sm font-medium">Upload workbook to validate before saving</p>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-3.5 py-2.5 text-sm transition-colors hover:border-foreground/40 focus-within:outline-2 focus-within:outline-ring sm:px-4">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted-foreground">
                  <FileSpreadsheet className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">{file ? file.name : 'Choose an .xlsx workbook'}</span>
                  <span className="block text-xs text-muted-foreground">
                    {file ? `${formatFileSize(file.size)} · Click to replace` : 'Up to 2,000 rows · Checked automatically before saving'}
                  </span>
                </span>
                <input
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="sr-only"
                  disabled={save.isPending || check.isPending}
                  onChange={(e) => {
                    choose(e.target.files?.[0] ?? null)
                    e.target.value = ''
                  }}
                />
              </label>
            </div>
          </li>
        </ol>

        {check.isPending && <ImportCheckSkeleton />}
        <FormError error={check.error ?? save.error} />

        {result && !check.isPending && (
          <section aria-label="Import validation results" className="space-y-3">
            {/* Warm Editorial status summary strip */}
            <dl className="grid grid-cols-2 gap-2 border-y border-border/60 py-3 sm:grid-cols-4">
              <div className={cn('rounded-2xl px-3 py-2', result.withErrors === 0 ? 'bg-hero text-hero-foreground' : 'bg-surface-2/60')}>
                <dt className={cn('text-xs', result.withErrors === 0 ? 'text-hero-foreground/75' : 'text-muted-foreground')}>Rows checked</dt>
                <dd className="mt-0.5 text-2xl font-light tabular-nums">{result.total.toLocaleString('en-IN')}</dd>
              </div>
              <div className="rounded-2xl bg-surface-2/60 px-3 py-2">
                <dt className="text-xs text-muted-foreground">New employees</dt>
                <dd className={cn('mt-0.5 text-2xl font-light tabular-nums', result.toAdd > 0 && 'text-positive-ink')}>
                  {result.toAdd.toLocaleString('en-IN')}
                </dd>
              </div>
              <div className="rounded-2xl bg-surface-2/60 px-3 py-2">
                <dt className="text-xs text-muted-foreground">Updates</dt>
                <dd className="mt-0.5 text-2xl font-light tabular-nums">{result.toUpdate.toLocaleString('en-IN')}</dd>
              </div>
              <div className="rounded-2xl bg-surface-2/60 px-3 py-2">
                <dt className="text-xs text-muted-foreground">{result.withErrors > 0 ? 'Needs fixes' : 'IDs & Bank rows'}</dt>
                <dd
                  className={cn(
                    'mt-0.5 text-2xl font-light tabular-nums',
                    result.withErrors > 0 ? 'text-negative-ink' : sensitiveRows > 0 ? 'text-warning-ink' : '',
                  )}
                >
                  {(result.withErrors > 0 ? result.withErrors : sensitiveRows).toLocaleString('en-IN')}
                </dd>
              </div>
            </dl>

            <div
              className={cn(
                'flex flex-wrap items-start gap-2.5 rounded-2xl px-4 py-3 text-sm',
                result.withErrors ? 'bg-destructive/10 text-negative-ink' : 'bg-positive/10 text-positive-ink',
              )}
            >
              {result.withErrors ? <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />}
              <span className="min-w-0 flex-1 text-xs leading-relaxed sm:text-sm">
                {saved
                  ? `Saved ${result.toAdd} new employee${result.toAdd === 1 ? '' : 's'} and updated ${result.toUpdate}.${sensitiveRows ? ` Encrypted ID / bank updates applied on ${sensitiveRows} row${sensitiveRows === 1 ? '' : 's'}.` : ''}`
                  : result.withErrors
                    ? `${result.withErrors} of ${result.total} row${result.total === 1 ? '' : 's'} need attention — nothing was saved. Fix the flagged items below and upload again.`
                    : `All ${result.total} row${result.total === 1 ? '' : 's'} passed validation (${result.toAdd} add, ${result.toUpdate} update${sensitiveRows ? `, ${sensitiveRows} with IDs / Bank` : ''}).`}
              </span>
              {result.withErrors > 0 && result.importId && (
                <Button variant="secondary" size="sm" className="min-h-9 shrink-0 rounded-full" onClick={() => report(result.importId!)}>
                  <Download className="size-3.5" aria-hidden /> Rows to fix (Excel)
                </Button>
              )}
            </div>
            {reportError && <p className="text-xs text-negative-ink">{reportError}</p>}

            {(result.withErrors > 0 || sensitiveRows > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SegmentedControl
                  label="Filter checked rows"
                  value={rowFilter}
                  onChange={setRowFilter}
                  options={[
                    { value: 'ALL', label: `All (${result.total})` },
                    ...(result.withErrors > 0 ? [{ value: 'ERRORS' as const, label: `Problems (${result.withErrors})` }] : []),
                    ...(sensitiveRows > 0 ? [{ value: 'SENSITIVE' as const, label: `IDs & Bank (${sensitiveRows})` }] : []),
                  ]}
                />
                <span className="text-xs text-muted-foreground tabular-nums">
                  Showing {rows.length} of {result.total}
                </span>
              </div>
            )}

            <div className="hidden overflow-x-auto rounded-2xl border border-border/80 bg-card sm:block">
              <Table>
                <TableHeader className="bg-surface-2/50">
                  <TableRow>
                    <TableHead className="w-12">Row</TableHead>
                    <TableHead className="w-40">Employee</TableHead>
                    <TableHead className="w-36">Action</TableHead>
                    <TableHead>{saved ? 'Outcome' : 'Validation'}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.rowNumber}>
                      <TableCell className="align-top text-xs text-muted-foreground tabular-nums">{row.rowNumber}</TableCell>
                      <TableCell className="align-top whitespace-normal">
                        <p className="font-medium text-sm">{row.name || '—'}</p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {row.employeeCode ?? 'Next company code'}
                        </p>
                      </TableCell>
                      <TableCell className="align-top whitespace-normal">
                        <div className="flex flex-wrap gap-1">
                          <Pill tone={row.action === 'ADD' ? 'positive' : 'neutral'}>
                            {row.action === 'ADD' ? 'Adds' : 'Updates'}
                          </Pill>
                          {row.hasSensitive && <Pill tone="gold">IDs &amp; Bank</Pill>}
                        </div>
                      </TableCell>
                      <TableCell className="align-top whitespace-normal">
                        {row.errors.length ? (
                          <ul className="space-y-1 text-xs text-negative-ink leading-snug">
                            {row.errors.map((error) => (
                              <li key={error}>{error}</li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-xs font-medium text-positive-ink">{saved ? 'Saved cleanly' : 'Ready to save'}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/80 bg-card sm:hidden">
              {rows.map((row) => (
                <li key={row.rowNumber} className="space-y-2 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{row.name || '—'}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Row {row.rowNumber} · {row.employeeCode ?? 'Next company code'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <Pill tone={row.action === 'ADD' ? 'positive' : 'neutral'}>
                        {row.action === 'ADD' ? 'Adds' : 'Updates'}
                      </Pill>
                      {row.hasSensitive && <Pill tone="gold">IDs &amp; Bank</Pill>}
                    </div>
                  </div>
                  {row.errors.length ? (
                    <ul className="space-y-1 text-xs text-negative-ink leading-snug">
                      {row.errors.map((error) => (
                        <li key={error}>{error}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs font-medium text-positive-ink">{saved ? 'Saved cleanly' : 'Ready to save'}</p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Recent import audit log */}
        {!!history.data?.length && (
          <section className="space-y-2.5 pt-1">
            <p className="flex items-center gap-2 text-sm font-medium">
              <History className="size-4 text-muted-foreground" aria-hidden /> Earlier imports
            </p>
            <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/80 bg-card text-sm">
              {history.data.slice(0, 8).map((h) => (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">{h.fileName}</span>
                      <Pill tone={h.status === 'DONE' ? 'positive' : 'negative'}>
                        {h.status === 'DONE' ? 'Saved' : 'Needs fixes'}
                      </Pill>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatDoneBy(h.createdAt, h.by)} ·{' '}
                      {h.status === 'DONE'
                        ? `${h.createdCount} added, ${h.updatedCount} updated`
                        : `${h.rowCount} row${h.rowCount === 1 ? '' : 's'} checked — not saved`}
                    </p>
                  </div>
                  {h.status === 'FAILED' && (
                    <Button variant="secondary" size="sm" className="min-h-9 shrink-0 rounded-full" onClick={() => report(h.id)}>
                      <Download className="size-3.5" aria-hidden /> Rows to fix
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </FormDrawer>
  )
}

function ImportCheckSkeleton() {
  return (
    <div role="status" aria-label="Checking workbook rows" className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 border-y border-border/60 py-3 sm:grid-cols-4">
        {['Rows checked', 'New employees', 'Updates', 'IDs & Bank rows'].map((label) => (
          <div key={label} className="rounded-2xl bg-surface-2/60 px-3 py-2">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1">
              <Skeleton className="h-7 w-12 rounded" />
            </dd>
          </div>
        ))}
      </dl>
      <div className="overflow-hidden rounded-2xl border border-border/80 bg-card">
        <Table>
          <TableHeader className="bg-surface-2/50">
            <TableRow>
              <TableHead className="w-12">Row</TableHead>
              <TableHead>Employee</TableHead>
              <TableHead className="w-36">Action</TableHead>
              <TableHead>Validation</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 3 }, (_, i) => (
              <TableRow key={i} className="h-14">
                <TableCell><Skeleton className="h-4 w-6 rounded" /></TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-28 rounded" />
                  <Skeleton className="mt-1.5 h-3 w-20 rounded" />
                </TableCell>
                <TableCell><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                <TableCell><Skeleton className="h-4 w-36 max-w-full rounded" /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

function Step({ n }: { n: number }) {
  return <span className="grid size-7 shrink-0 place-items-center rounded-full bg-gold-soft text-xs font-semibold tabular-nums">{n}</span>
}
