import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ORPCError } from '@orpc/client'
import { Link } from 'react-router'
import { ArrowLeft, Download, FileText, Users } from 'lucide-react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { CtcStatementsSkeleton } from '@/components/skeletons/payroll/CtcStatementsSkeleton'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn, downloadFile, formatDate, formatDateTime, fromDateInput, todayDay, toDateInput } from '@/lib/utils'
import { BATCHES_EMPTY, BATCHES_TITLE, BATCH_COLUMNS, BATCH_GRID, COMPANY_TITLE, CTC_NOTE, CTC_TITLE, NOT_READY, ONE_TITLE } from './components/ctc-statement-labels'
import { taxYearLabel, taxYearOf } from './components/tax-labels'

type Batch = Awaited<ReturnType<typeof client.payroll.ctcStatements.list>>['batches'][number]
type Issued = Awaited<ReturnType<typeof client.payroll.ctcStatements.issue>>

// Payroll › CTC statements (B3): the annual CTC statement - a letter per employee with the salary in force and what the tax
// year's approved pay runs paid. Payroll + Salary View over the whole company to read and preview; Payroll Edit + Salary
// View to issue it for one employee or the whole company (a background job makes everyone's; the list below shows them).
export function CtcStatementsPage() {
  const { ready, can } = useAccess()
  const today = todayDay()
  // the tax year that ended most recently is the default; the current one (paid so far) and three earlier ones are offered
  const current = taxYearOf(today)
  const years = Array.from({ length: 5 }, (_, i) => new Date(Date.UTC(current.getUTCFullYear() - i, 3, 1)))
  const [year, setYear] = useState(String(current.getUTCFullYear() - 1))
  const [company, setCompany] = useState('')
  const [chosenTemplate, setChosenTemplate] = useState(0)
  const [letterDay, setLetterDay] = useState(toDateInput(today))
  const [code, setCode] = useState('')
  const [preview, setPreview] = useState<{ key: string; busy: boolean; error: string | null } | null>(null)
  const [issued, setIssued] = useState<(Issued & { key: string; code: string; taxYear: string }) | null>(null)
  const [companyIssued, setCompanyIssued] = useState<{ key: string; people: number } | null>(null)
  const [confirm, setConfirm] = useState<'one' | 'company' | null>(null)

  // the companies the role covers in full with Payroll (as the payroll runs list them)
  // the route lets in either area; the statements need both (and the server checks them over the whole company)
  const allowed = ready && can('PAYROLL') && can('SALARY')
  const setup = useQuery({ ...orpc.payroll.setup.queryOptions({ input: { payMonth: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)) } }), enabled: allowed })
  const companies = setup.data?.companies ?? []
  const companyId = company ? Number(company) : companies[0]?.id
  const companyName = companies.find((c) => c.id === companyId)?.name ?? 'the company'
  const list = useQuery({
    ...orpc.payroll.ctcStatements.list.queryOptions({ input: { companyId: companyId ?? 0 } }),
    enabled: allowed && companyId !== undefined,
    retry: false,
    // while the job is making a company's statements, look again every 10 seconds
    refetchInterval: (q) => (q.state.data?.batches.some((b) => b.finishedAt === null) ? 10_000 : false),
  })
  const data = list.data
  const readyTemplates = data?.templates.filter((t) => t.ready) ?? []
  const templateId = readyTemplates.some((t) => t.id === chosenTemplate) ? chosenTemplate : readyTemplates[0]?.id
  const taxYearFrom = new Date(Date.UTC(Number(year), 3, 1))
  const letterDate = fromDateInput(letterDay)
  const employeeCode = code.trim().toUpperCase()
  // what one employee's preview / issue is for - a result is shown only while nothing of it changed
  const key = `${companyId}|${year}|${templateId}|${letterDay}|${employeeCode}`
  const personInput = templateId ? { employeeCode, templateId, taxYearFrom, ...(letterDate && { letterDate }) } : null
  // issuing: shown with Payroll Edit in the active role, hidden once the company's list says it may not be issued here
  const mayIssue = ready && can('PAYROLL', 'WRITE') && (!data || data.canIssue)
  const companyKey = `${companyId}|${year}`
  const noCompany = setup.isSuccess && companies.length === 0
  const accessError = list.error instanceof ORPCError && (list.error.code === 'FORBIDDEN' || list.error.code === 'NOT_FOUND') ? list.error : null

  const downloadPreview = async () => {
    if (!personInput || !employeeCode) return
    setPreview({ key, busy: true, error: null })
    let failed: string | null = null
    await downloadFile(() => client.payroll.ctcStatements.preview(personInput), (message) => { failed = message })
    setPreview({ key, busy: false, error: failed })
  }
  const shownPreview = preview?.key === key ? preview : null
  const shownIssued = issued?.key === key ? issued : null

  return (
    <div className="space-y-4">
      <Link to="/manage/payroll" className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />Payroll runs
      </Link>
      <header className="min-w-0 space-y-1">
        <h1 className="page-title">{CTC_TITLE}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">{CTC_NOTE}</p>
      </header>

      <section className="min-w-0 surface-card p-3 shadow-card sm:p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,16rem)_8rem_minmax(0,1fr)_10rem]">
          <div className="space-y-1">
            <Label htmlFor="ctc-company">Company</Label>
            <NativeSelect id="ctc-company" className="w-full [&_select]:h-9 [&_select]:truncate" value={company || (companyId ? String(companyId) : '')} onChange={(e) => setCompany(e.target.value)}>
              {(!ready || (allowed && setup.isPending)) && <NativeSelectOption value="">Loading…</NativeSelectOption>}
              {companies.map((c) => <NativeSelectOption key={c.id} value={String(c.id)}>{c.code} - {c.name}</NativeSelectOption>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ctc-year">Tax year</Label>
            <NativeSelect id="ctc-year" className="w-full [&_select]:h-9" value={year} onChange={(e) => setYear(e.target.value)}>
              {years.map((y) => <NativeSelectOption key={y.getTime()} value={String(y.getUTCFullYear())}>{taxYearLabel(y)}</NativeSelectOption>)}
            </NativeSelect>
          </div>
          <div className="min-w-0 space-y-1">
            <Label htmlFor="ctc-template">Template</Label>
            <NativeSelect id="ctc-template" className="w-full [&_select]:h-9 [&_select]:truncate" value={templateId ? String(templateId) : ''} onChange={(e) => setChosenTemplate(Number(e.target.value))}>
              {(!ready || (allowed && list.isPending)) && <NativeSelectOption value="">Loading…</NativeSelectOption>}
              {data && !templateId && <NativeSelectOption value="">No template ready</NativeSelectOption>}
              {data?.templates.map((t) => <NativeSelectOption key={t.id} value={String(t.id)} disabled={!t.ready}>{t.ready ? t.name : `${t.name} ${NOT_READY}`}</NativeSelectOption>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ctc-letter-date">Letter date</Label>
            <Input id="ctc-letter-date" className="h-9" type="date" value={letterDay} onChange={(e) => setLetterDay(e.target.value)} />
          </div>
        </div>
        {data && !templateId && (
          <p className="mt-3 rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning-ink">
            {data.templates.length ? 'No CTC statement template is ready yet - finish its letterhead on Letter templates.' : 'There is no CTC statement template for this company yet.'}{' '}
            <Link to={data.templates.length ? '/manage/letter-templates' : '/manage/letter-templates/new?kind=CTC_STATEMENT'} className="underline underline-offset-4">
              {data.templates.length ? 'Open Letter templates' : 'Add one on Letter templates'}
            </Link>
          </p>
        )}
      </section>

      {ready && !allowed && (
        <p role="alert" className="rounded-2xl bg-warning/10 px-4 py-3 text-sm text-warning-ink">
          CTC statements show salaries - your active role needs Payroll View and Salary View over a whole company.
        </p>
      )}
      <FormError error={setup.error} />
      {noCompany && (
        <p role="alert" className="rounded-2xl bg-warning/10 px-4 py-3 text-sm text-warning-ink">
          Your active role does not cover a whole company with Payroll access - CTC statements are read and issued for a whole company.
        </p>
      )}
      {accessError ? (
        <p role="alert" className="rounded-2xl bg-warning/10 px-4 py-3 text-sm text-warning-ink">
          {accessError.code === 'NOT_FOUND'
            ? `${companyName} is outside your active role's Payroll access - choose another company.`
            : `${accessError.message}. CTC statements need Payroll View and Salary View over the whole of ${companyName} in your active role.`}
        </p>
      ) : (
        <FormError error={list.error} />
      )}

      {(!ready || allowed) && !noCompany && !setup.error && !accessError && (
        <>
          <div className={cn('grid gap-4', mayIssue && 'lg:grid-cols-2')}>
            <section className="min-w-0 space-y-3 surface-card p-4 shadow-card">
              <h2 className="flex items-center gap-2 text-base font-medium"><FileText className="size-4 text-muted-foreground" aria-hidden />{ONE_TITLE}</h2>
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => { e.preventDefault(); void downloadPreview() }}
              >
                <div className="min-w-0 flex-1 basis-48 space-y-1">
                  <Label htmlFor="ctc-employee">Employee code</Label>
                  <Input id="ctc-employee" className="h-9 uppercase placeholder:normal-case" placeholder="e.g. RML012345" value={code} onChange={(e) => setCode(e.target.value)} />
                </div>
                <Button type="submit" variant="secondary" className="min-h-9 gap-1.5 rounded-full" disabled={!personInput || !employeeCode || shownPreview?.busy}>
                  <Download className="size-4" aria-hidden />{shownPreview?.busy ? 'Preparing…' : 'Preview'}
                </Button>
                {mayIssue && (
                  <Button type="button" className="min-h-9 rounded-full" disabled={!personInput || !employeeCode || !data?.canIssue} onClick={() => setConfirm('one')}>
                    Issue
                  </Button>
                )}
              </form>
              {shownPreview?.error && <p role="alert" className="text-sm text-negative-ink">{shownPreview.error}</p>}
              {shownIssued && (
                <p role="status" className="rounded-xl bg-positive/10 px-3 py-2 text-sm text-positive-ink">
                  Issued {shownIssued.letterNumber} to {shownIssued.code} for {shownIssued.taxYear} - {shownIssued.emailedTo ? `e-mailed to ${shownIssued.emailedTo}` : 'not e-mailed (no address)'}.
                </p>
              )}
            </section>

            {mayIssue && (
              <section className="min-w-0 space-y-3 surface-card p-4 shadow-card">
                <h2 className="flex items-center gap-2 text-base font-medium"><Users className="size-4 text-muted-foreground" aria-hidden />{COMPANY_TITLE}</h2>
                <p className="text-sm text-muted-foreground">Everyone active or on notice with a salary on the letter date gets their statement for {taxYearLabel(taxYearFrom)}.</p>
                <Button className="min-h-9 rounded-full" disabled={!templateId || !data?.canIssue || companyId === undefined} onClick={() => setConfirm('company')}>
                  Issue to everyone in {companyName}
                </Button>
                {companyIssued?.key === companyKey && (
                  <p role="status" className="rounded-xl bg-positive/10 px-3 py-2 text-sm text-positive-ink">
                    {companyIssued.people} {companyIssued.people === 1 ? 'statement is' : 'statements are'} being made - they appear below within minutes.
                  </p>
                )}
              </section>
            )}
          </div>

          <section className="min-w-0 space-y-2 surface-card p-4 shadow-card">
            <h2 className="text-base font-medium">{BATCHES_TITLE}</h2>
            {!ready || list.isPending || setup.isPending ? (
              <CtcStatementsSkeleton label="Loading the statements issued to the whole company" />
            ) : data && (data.batches.length === 0 ? (
              <p className="py-3 text-sm text-muted-foreground">{BATCHES_EMPTY}</p>
            ) : (
              <div>
                <div className={cn('hidden gap-x-3 border-b pb-1.5 text-xs text-muted-foreground md:grid', BATCH_GRID)}>
                  {BATCH_COLUMNS.map((h) => <span key={h}>{h}</span>)}
                </div>
                <ul className="divide-y">{data.batches.map((b) => <BatchRow key={b.id} batch={b} />)}</ul>
              </div>
            ))}
          </section>
        </>
      )}

      {confirm === 'one' && personInput && (
        <IssueOneDialog
          input={personInput}
          taxYear={taxYearLabel(taxYearFrom)}
          close={() => setConfirm(null)}
          done={(result) => { setIssued({ ...result, key, code: employeeCode, taxYear: taxYearLabel(taxYearFrom) }); setConfirm(null) }}
        />
      )}
      {confirm === 'company' && companyId !== undefined && templateId && (
        <IssueCompanyDialog
          input={{ companyId, templateId, taxYearFrom, ...(letterDate && { letterDate }) }}
          companyName={companyName}
          taxYear={taxYearLabel(taxYearFrom)}
          close={() => setConfirm(null)}
          done={(people) => { setCompanyIssued({ key: companyKey, people }); setConfirm(null) }}
        />
      )}
    </div>
  )
}

// one issue to the whole company: its tax year, letter date, template, who asked, whether the job has finished, how many
// were made - and who was not, with why
function BatchRow({ batch: b }: { batch: Batch }) {
  return (
    <li className={cn('grid grid-cols-2 gap-x-3 gap-y-1.5 py-2.5 text-sm md:items-center', BATCH_GRID)}>
      <div className="min-w-0"><p className="text-xs text-muted-foreground md:hidden">{BATCH_COLUMNS[0]}</p><p className="tabular-nums">{b.taxYear}</p></div>
      <div className="min-w-0"><p className="text-xs text-muted-foreground md:hidden">{BATCH_COLUMNS[1]}</p><p className="tabular-nums">{formatDate(b.letterDate)}</p></div>
      <div className="min-w-0"><p className="text-xs text-muted-foreground md:hidden">{BATCH_COLUMNS[2]}</p><p className="truncate" title={b.template.name}>{b.template.name}</p></div>
      <div className="min-w-0"><p className="text-xs text-muted-foreground md:hidden">{BATCH_COLUMNS[3]}</p><p className="truncate">{b.askedBy?.name ?? '—'}</p><p className="text-xs text-muted-foreground">{formatDateTime(b.askedAt)}</p></div>
      <div className="min-w-0"><p className="text-xs text-muted-foreground md:hidden">{BATCH_COLUMNS[4]}</p>{b.finishedAt ? <Pill tone="positive">Finished {formatDate(b.finishedAt)}</Pill> : <Pill tone="info">Being made…</Pill>}</div>
      <div className="min-w-0"><p className="text-xs text-muted-foreground md:hidden">{BATCH_COLUMNS[5]}</p><p className="tabular-nums">{b.made}</p></div>
      {b.notMade.length > 0 && (
        <details className="col-span-full rounded-xl bg-warning/10 px-3 py-2 text-sm">
          <summary className="cursor-pointer text-warning-ink outline-none focus-visible:ring-2 focus-visible:ring-ring">Not made ({b.notMade.length})</summary>
          <ul className="mt-2 space-y-1">
            {b.notMade.map((n, i) => (
              <li key={`${n.employee?.employeeCode ?? 'unknown'}-${i}`} className="flex flex-wrap gap-x-2">
                <span className="font-medium">{n.employee ? `${n.employee.name} · ${n.employee.employeeCode}` : '—'}</span>
                <span className="text-muted-foreground">{n.why}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  )
}

function IssueOneDialog({ input, taxYear, close, done }: { input: Parameters<typeof client.payroll.ctcStatements.issue>[0]; taxYear: string; close: () => void; done: (result: Issued) => void }) {
  const issue = useMutation({ ...orpc.payroll.ctcStatements.issue.mutationOptions(), onSuccess: done })
  return (
    <FormDialog onOpenChange={close} className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Issue the CTC statement?</DialogTitle>
        <DialogDescription>Issue the CTC statement of {input.employeeCode} for {taxYear}? It is numbered, kept in their letters and they get an e-mail with a link.</DialogDescription>
      </DialogHeader>
      <FormError error={issue.error} />
      <DialogFooter>
        <DialogCancel disabled={issue.isPending} />
        <Button disabled={issue.isPending} onClick={() => issue.mutate(input)}>{issue.isPending ? 'Issuing…' : 'Issue'}</Button>
      </DialogFooter>
    </FormDialog>
  )
}

function IssueCompanyDialog({ input, companyName, taxYear, close, done }: { input: Parameters<typeof client.payroll.ctcStatements.issueCompany>[0]; companyName: string; taxYear: string; close: () => void; done: (people: number) => void }) {
  const queryClient = useQueryClient()
  const issue = useMutation({
    ...orpc.payroll.ctcStatements.issueCompany.mutationOptions(),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: orpc.payroll.ctcStatements.key() })
      done(result.people)
    },
  })
  return (
    <FormDialog onOpenChange={close} className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Issue to everyone in {companyName}?</DialogTitle>
        <DialogDescription>Everyone active or on notice with a salary on the letter date gets their CTC statement for {taxYear}: numbered, kept in their letters, with an e-mail with a link. They are made in the background.</DialogDescription>
      </DialogHeader>
      <FormError error={issue.error} />
      <DialogFooter>
        <DialogCancel disabled={issue.isPending} />
        <Button disabled={issue.isPending} onClick={() => issue.mutate(input)}>{issue.isPending ? 'Issuing…' : 'Issue to everyone'}</Button>
      </DialogFooter>
    </FormDialog>
  )
}
