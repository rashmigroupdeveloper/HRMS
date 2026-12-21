import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { ArrowUpRight, ChevronRight, DatabaseBackup, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router'
import { FormError } from '@/components/FormError'
import { FormDialog, DialogCancel } from '@/components/FormDialog'
import { DialogTitle, DialogDescription, DialogHeader, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { client, orpc } from '@/lib/orpc'
import { useAccess } from '@/hooks/useAccess'
import { usePortal } from '@/hooks/usePortal'
import { todayDay } from '@/lib/utils'
import { OperationsRows } from '@/components/skeletons/master-control/MasterControlSkeleton'
import { needsConfirmation, useConfirmPassword } from '@/pages/access/components/useConfirmPassword'
import { stamp } from './format'

type Action = Parameters<typeof client.masterControl.act>[0]
type RequestAction<T> = T extends Action ? Omit<T, 'reason'> : never
type Request = RequestAction<Action>
type Ask = (request: Request, label: string, detail: string) => void
type Desk = Awaited<ReturnType<typeof client.masterControl.operations>>
type View = 'Operations' | 'Incidents' | 'Mail queue' | 'Workflows' | 'Permissions'
type Inspect = (status: string, job: string, hours: number) => void

export function OperationsDesk({ view, live, inspect }: { view: View; live: boolean; inspect: Inspect }) {
  const cache = useQueryClient()
  const { confirmThen, dialog } = useConfirmPassword()
  const [decision, setDecision] = useState<{ request: Request; label: string; detail: string } | null>(null)
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState('')
  const action = useMutation(
    orpc.masterControl.act.mutationOptions({
      onSuccess: async (result) => {
        setDecision(null)
        setReason('')
        setMessage('Action #' + result.id + ' recorded')
        await cache.invalidateQueries({ queryKey: orpc.masterControl.key() })
      },
    }),
  )
  const ask: Ask = (request, label, detail) => {
    action.reset()
    setMessage('')
    setDecision({ request, label, detail })
  }
  const submit = () => {
    if (decision)
      action.mutate(
        { ...decision.request, reason },
        {
          onError: (e) => {
            if (needsConfirmation(e)) confirmThen(submit, true)
          },
        },
      )
  }
  const policy = {
    gcTime: 0,
    retry: false as const,
    refetchInterval: live ? 15000 : (false as const),
    refetchOnWindowFocus: live,
    refetchOnReconnect: live,
  }
  return (
    <>
      {message && (
        <div role="status" className="text-sm font-medium text-positive-ink">
          {message}
        </div>
      )}
      {view === 'Operations' ? (
        <SystemDesk policy={policy} ask={ask} inspect={inspect} />
      ) : view === 'Workflows' ? (
        <Workflows policy={policy} />
      ) : view === 'Permissions' ? (
        <Inspector policy={policy} />
      ) : (
        <Records key={view} policy={policy} ask={ask} mail={view === 'Mail queue'} />
      )}
      {decision && (
        <FormDialog
          dirty={!!reason}
          busy={action.isPending}
          onOpenChange={() => {
            setDecision(null)
            setReason('')
          }}
        >
          <DialogHeader>
            <DialogTitle>{decision.label}</DialogTitle>
            <DialogDescription>{decision.detail}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              confirmThen(submit)
            }}
          >
            <label className="grid gap-2 text-sm">
              Reason for the audit record
              <textarea
                autoFocus
                minLength={8}
                maxLength={240}
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="rounded-xl border p-3"
                placeholder="At least 8 characters. Leave out private details."
              />
            </label>
            <FormError error={action.error} />
            <DialogFooter>
              <DialogCancel />
              <Button type="submit" variant="gold" disabled={action.isPending || reason.trim().length < 8}>
                {action.isPending ? 'Saving…' : 'Confirm action'}
              </Button>
            </DialogFooter>
          </form>
        </FormDialog>
      )}
      {dialog}
    </>
  )
}
type Policy = {
  gcTime: number
  retry: false
  refetchInterval: number | false
  refetchOnWindowFocus: boolean
  refetchOnReconnect: boolean
}
function Panel({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="surface-card mc-panel mc-ops">
      <div className="mc-section-head">
        <h2>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}
function SystemDesk({ ask, policy, inspect }: { ask: Ask; policy: Policy; inspect: Inspect }) {
  const { data, isPending, error } = useQuery({ ...orpc.masterControl.operations.queryOptions(), ...policy })
  const [onlyIssues, setOnlyIssues] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const test = useMutation({ mutationFn: () => client.masterControl.checkMail() })
  const [minutes, setMinutes] = useState<15 | 30 | 60>(15)
  const issue = (row: Desk['inventory'][number]) =>
    row.stuck || row.last?.status === 'FAILED' || (row.overdue && row.last?.status !== 'RUNNING')
  const rows = data?.inventory.filter((row) => !onlyIssues || issue(row)).sort((a, b) => Number(issue(b)) - Number(issue(a)))
  const active = data?.maintenance
  const backup = data?.lastBackup
  if (error) return <FormError error={error} />
  return (
    <>
      <div className="mc-bottom-grid mc-tools-grid">
        <Panel
          title="Scheduled jobs"
          aside={
            <button className="mc-chip" aria-pressed={onlyIssues} onClick={() => setOnlyIssues(!onlyIssues)}>
              {onlyIssues ? 'Show all' : 'Needs review'} · {data?.inventory.filter(issue).length ?? '…'}
            </button>
          }
        >
          {isPending ? (
            <OperationsRows count={6} />
          ) : rows?.length ? (
            rows.slice(0, expanded ? rows.length : 6).map((row) => (
              <button className="mc-op-row" type="button" key={row.name} onClick={() => inspect('ALL', row.name, 168)}>
                <span>
                  <strong>{row.name}</strong>
                  <small>{row.when} · IST</small>
                </span>
                <span>
                  <strong className={issue(row) ? 'text-negative-ink' : ''}>
                    {row.stuck
                      ? 'Long running'
                      : row.last?.status === 'FAILED'
                        ? 'Failed'
                        : row.last?.status === 'RUNNING'
                          ? 'Running'
                          : !row.last
                            ? 'Never recorded'
                            : row.overdue
                              ? 'Overdue'
                              : row.due
                                ? 'Due'
                                : 'On schedule'}
                  </strong>
                  <small>{row.last ? stamp(row.last.startedAt) : 'No start time'}</small>
                </span>
                <ChevronRight aria-hidden />
              </button>
            ))
          ) : (
            <p className="mc-caption">No schedules need review.</p>
          )}
          {!!rows && rows.length > 6 && (
            <button
              className="mc-chip mt-3"
              type="button"
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
            >
              {expanded ? 'Show fewer schedules' : `Show all ${rows.length} schedules`}
            </button>
          )}
        </Panel>
        <div className="mc-summary">
          <Panel title="Maintenance" aside={<ShieldCheck className="size-5" />}>
            {!data ? (
              <OperationsRows count={1} />
            ) : active ? (
              <>
                <p className="mc-caption">Business requests paused until {active.expiresAt && stamp(active.expiresAt)}</p>
                <button
                  className="mc-chip"
                  onClick={() =>
                    ask(
                      { action: 'RESUME', id: active.id },
                      'Resume service',
                      'Reopen business requests and allow scheduled jobs to start.',
                    )
                  }
                >
                  Resume now
                </button>
              </>
            ) : (
              <div className="mc-op-actions">
                <select
                  aria-label="Maintenance duration"
                  value={minutes}
                  onChange={(e) => setMinutes(Number(e.target.value) as 15 | 30 | 60)}
                >
                  {[15, 30, 60].map((m) => (
                    <option key={m} value={m}>
                      {m} minutes
                    </option>
                  ))}
                </select>
                <button
                  className="mc-chip"
                  onClick={() =>
                    ask(
                      { action: 'MAINTENANCE', minutes },
                      'Pause business requests',
                      `Pause business RPCs and new scheduled batches for ${minutes} minutes. Sign-in and Master Control remain available. In-flight work and device webhooks continue.`,
                    )
                  }
                >
                  Start maintenance
                </button>
              </div>
            )}
          </Panel>
          <Panel title="Backup and restore" aside={<DatabaseBackup className="size-5" />}>
            {!data ? (
              <OperationsRows count={2} />
            ) : (
              <>
                <dl className="mc-facts">
                  {[backup, data.lastDrill].map((op, i) => (
                    <div key={i}>
                      <dt>{i ? 'Restore drill' : 'Backup'}</dt>
                      <dd>{op ? `#${i ? op.target : op.id} · ${op.status.toLowerCase()} · ${stamp(op.at)}` : 'No evidence'}</dd>
                    </div>
                  ))}
                </dl>
                {!data.ready ? (
                  <p className="mc-caption">Configure a private backup volume on the API and worker.</p>
                ) : (
                  <div className="mc-op-actions">
                    <button
                      disabled={!!data.pending}
                      className="mc-chip"
                      onClick={() =>
                        ask(
                          { action: 'BACKUP' },
                          'Create backup',
                          'Queue a PostgreSQL snapshot and file copy on the private volume. Keep the encryption key separately.',
                        )
                      }
                    >
                      Create backup
                    </button>
                    {backup?.status === 'DONE' && (
                      <button
                        disabled={!!data.pending}
                        className="mc-chip"
                        onClick={() =>
                          ask(
                            { action: 'DRILL', id: backup.id },
                            'Run restore drill',
                            `Verify backup #${backup.id} in a disposable database and folder. Live records stay untouched.`,
                          )
                        }
                      >
                        Test restore
                      </button>
                    )}
                  </div>
                )}
                {data.pending && (
                  <p role="status" className="mc-caption">
                    Operation #{data.pending.id} · {data.pending.status.toLowerCase()}
                  </p>
                )}
              </>
            )}
          </Panel>
          <Panel title="Release and integrations">
            {!data ? (
              <OperationsRows count={3} />
            ) : (
              <>
                <dl className="mc-facts">
                  <div>
                    <dt>Migration names</dt>
                    <dd>
                      {data.release
                        ? `${data.release.expected} expected · ${data.release.missing} missing · ${data.release.extra} extra`
                        : 'History unavailable'}
                    </dd>
                  </div>
                  <div>
                    <dt>Kent webhook</dt>
                    <dd>{data.kent.webhook ? 'Profile configured' : 'No profile'}</dd>
                  </div>
                  <div>
                    <dt>Kent swipe</dt>
                    <dd>{data.kent.swipe ? 'Configured' : 'Unconfigured'}</dd>
                  </div>
                </dl>
                <button className="mc-chip" disabled={test.isPending} onClick={() => test.mutate()}>
                  {test.isPending ? 'Checking…' : 'Check mail connection'}
                </button>
                <FormError error={test.error} />
                {test.data && (
                  <p role="status" className="mc-caption">
                    {test.data.status} · {stamp(test.data.checkedAt)}
                  </p>
                )}
              </>
            )}
          </Panel>
          <Panel title="Recent actions" aside={<span className="mc-muted">Latest 30</span>}>
            {!data ? (
              <OperationsRows count={3} />
            ) : !data.history.length ? (
              <p className="mc-caption">No actions recorded.</p>
            ) : (
              data.history.map((row) => (
                <details key={row.id} className="mc-trace">
                  <summary>
                    #{row.id} · {row.action.replaceAll('_', ' ').toLowerCase()} ·{' '}
                    {row.status === 'ACTIVE' && active?.id !== row.id ? 'expired' : row.status.toLowerCase()}
                  </summary>
                  <p>
                    {row.by?.name} · {stamp(row.createdAt)} · {row.target === 'system' ? 'System' : 'Target #' + row.target}
                  </p>
                  <p>{row.reason}</p>
                  {row.result && <p>{row.result}</p>}
                </details>
              ))
            )}
          </Panel>
        </div>
      </div>
    </>
  )
}
function Records({ policy, mail, ask }: { policy: Policy; mail: boolean; ask: Ask }) {
  const [page, setPage] = useState(1)
  const [state, setState] = useState<'ALL' | 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED'>('OPEN')
  const [status, setStatus] = useState<'ALL' | 'PENDING' | 'FAILED'>('ALL')
  const failures = useQuery({
    ...orpc.masterControl.incidents.queryOptions({ input: { page, state } }),
    ...policy,
    enabled: !mail,
  })
  const queue = useQuery({ ...orpc.masterControl.queue.queryOptions({ input: { page, status } }), ...policy, enabled: mail })
  const current = mail ? queue : failures
  const pages = Math.ceil((current.data?.total ?? 0) / (mail ? 12 : 15))
  return (
    <Panel
      title={mail ? 'Mail queue' : 'Job incidents'}
      aside={<span className="mc-muted">{current.data?.total ?? '—'} records</span>}
    >
      <div className="mc-op-actions">
        {mail ? (
          <select
            aria-label="Delivery status"
            value={status}
            onChange={(e) => {
              setPage(1)
              setStatus(e.target.value as typeof status)
            }}
          >
            <option value="ALL">All retries</option>
            <option value="PENDING">Waiting</option>
            <option value="FAILED">Failed</option>
          </select>
        ) : (
          <select
            aria-label="Incident status"
            value={state}
            onChange={(e) => {
              setPage(1)
              setState(e.target.value as typeof state)
            }}
          >
            <option value="OPEN">Open</option>
            <option value="ACKNOWLEDGED">Acknowledged</option>
            <option value="RESOLVED">Resolved</option>
            <option value="ALL">All incidents</option>
          </select>
        )}
      </div>
      <FormError error={current.error} />
      {current.isPending ? (
        <OperationsRows count={5} />
      ) : current.isError ? null : !current.data?.items.length ? (
        <p className="mc-caption">No matching records on this page.</p>
      ) : mail ? (
        queue.data?.items.map((row) => (
          <div key={row.id} className="mc-op-row">
            <span>
              <strong>Message #{row.id}</strong>
              <small>
                {stamp(row.createdAt)} · {row.attempts} of 5 attempts
              </small>
            </span>
            <span>
              {row.status === 'FAILED' ? 'Retry limit reached' : stamp(row.nextAttemptAt)}
              <small>{row.status === 'FAILED' ? 'Payload removed. Regenerate at source.' : 'Next attempt'}</small>
            </span>
            {row.status === 'PENDING' && row.attempts > 0 && new Date(row.nextAttemptAt).getTime() > queue.dataUpdatedAt && (
              <button
                className="mc-chip"
                onClick={() =>
                  ask(
                    { action: 'RETRY_MAIL', id: row.id, attempts: row.attempts },
                    'Retry message #' + row.id,
                    'Bring the existing retry forward to the next worker cycle. This keeps the attempt limit.',
                  )
                }
              >
                Retry sooner
              </button>
            )}
          </div>
        ))
      ) : (
        failures.data?.items.map((row) => (
          <div className="mc-op-row" key={row.id}>
            <span>
              <strong>
                {row.job} · #{row.id}
              </strong>
              <small>
                {stamp(row.startedAt)} · {row.state.toLowerCase()}
              </small>
              <small>
                {row.category} · {row.next}
              </small>
              {row.reason && <small>{row.reason}</small>}
            </span>
            <div className="mc-op-actions">
              {row.state === 'OPEN' && (
                <button
                  className="mc-chip"
                  onClick={() => ask({ action: 'ACKNOWLEDGE', id: row.id }, 'Acknowledge incident #' + row.id, row.job)}
                >
                  Acknowledge
                </button>
              )}
              {row.state === 'ACKNOWLEDGED' && (
                <button
                  className="mc-chip"
                  onClick={() =>
                    ask(
                      { action: 'RESOLVE', id: row.id },
                      'Resolve incident #' + row.id,
                      'Record what was fixed. This preserves the failed execution.',
                    )
                  }
                >
                  Resolve
                </button>
              )}
              {row.retryable && row.state !== 'RESOLVED' && (
                <button
                  className="mc-chip"
                  onClick={() =>
                    ask(
                      { action: 'RETRY_JOB', id: row.id },
                      'Retry expired session cleanup',
                      'The worker checks the latest failed execution under the scheduler lock.',
                    )
                  }
                >
                  Retry cleanup
                </button>
              )}
            </div>
          </div>
        ))
      )}
      <div className="mc-op-actions">
        <button className="mc-chip" disabled={page === 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        Page {page}
        <button className="mc-chip" disabled={page >= pages} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
    </Panel>
  )
}

function Workflows({ policy }: { policy: Policy }) {
  const { can } = useAccess()
  const { to } = usePortal()
  const date = todayDay()
  const year = date.getUTCFullYear()
  const pending = useQuery({
    ...orpc.approvals.listAllPending.queryOptions({ input: { filter: 'ALL', page: 1, pageSize: 1 } }),
    ...policy,
  })
  const attendance = useQuery({
    ...orpc.attendance.days.board.queryOptions({ input: { scope: 'ALL', date, page: 1, pageSize: 1 } }),
    ...policy,
    enabled: can('ATTENDANCE'),
  })
  const payroll = useQuery({
    ...orpc.payroll.list.queryOptions({ input: { year, page: 1, pageSize: 25 } }),
    ...policy,
    enabled: can('PAYROLL'),
  })
  const hiring = useQuery({
    ...orpc.candidates.list.queryOptions({ input: { status: 'ACCEPTED' } }),
    ...policy,
    enabled: can('ONBOARDING'),
  })
  const counts = pending.data?.counts
  const approvals = to('/approvals?tab=override')
  function metric(name: string, value: number | undefined, href: string, failed: boolean) {
    return (
      <Link key={name} to={href} className="mc-op-row">
        <span>{name}</span>
        <strong className="tabular-nums">{failed ? 'Unavailable' : (value ?? '—')}</strong>
        <ArrowUpRight aria-hidden />
      </Link>
    )
  }
  return (
    <div className="mc-bottom-grid mc-tools-grid">
      <Panel title="Pending decisions" aside={<span className="mc-muted">All pending</span>}>
        <FormError error={pending.error} />
        {pending.isPending ? (
          <OperationsRows count={4} />
        ) : (
          counts && (
            <>
              {metric('All requests', counts.all, approvals, false)}
              {metric('Past deadline', counts.late, approvals + '&filter=LATE', false)}
              {metric('Held', counts.held, approvals + '&filter=HELD', false)}
              {Object.entries(counts.byFeature).map(([name, n]) =>
                metric(name.replaceAll('_', ' ').toLowerCase(), n, approvals + '&kind=' + name, false),
              )}
            </>
          )
        )}
      </Panel>
      <Panel title="Business activity" aside={<span className="mc-muted">Active role</span>}>
        {can('ATTENDANCE') &&
          (attendance.isPending ? (
            <OperationsRows count={2} />
          ) : (
            <>
              {metric('At work today', attendance.data?.summary.atWork, '/manage/team-attendance?view=all', attendance.isError)}
              {metric(
                'Missed punches',
                attendance.data?.summary.missedPunch,
                '/manage/team-attendance?view=all&state=MISSED_PUNCH',
                attendance.isError,
              )}
            </>
          ))}
        {can('PAYROLL') &&
          (payroll.isPending ? (
            <OperationsRows count={1} />
          ) : (
            metric('Payroll runs · ' + year, payroll.data?.total, '/manage/payroll?year=' + year, payroll.isError)
          ))}
        {can('ONBOARDING') &&
          (hiring.isPending ? (
            <OperationsRows count={1} />
          ) : (
            metric('Accepted offers', hiring.data?.length, '/manage/onboarding', hiring.isError)
          ))}
        {!can('PAYROLL') && !can('ATTENDANCE') && !can('ONBOARDING') && (
          <p className="mc-caption">Switch to a role with attendance, payroll or onboarding access for business totals.</p>
        )}
      </Panel>
    </div>
  )
}

function Inspector({ policy }: { policy: Policy }) {
  const { can } = useAccess()
  const allowed = can('ACCESS')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [area, setArea] = useState('')
  const people = useQuery({
    ...orpc.accounts.list.queryOptions({ input: { search, page, pageSize: 10 } }),
    ...policy,
    enabled: allowed && !!search.trim(),
  })
  const roles = useQuery({ ...orpc.accounts.roles.list.queryOptions(), ...policy, enabled: allowed })
  const field = roles.data?.areas.find((a) => a.area === area)
  return (
    <Panel title="Permission inspector" aside={<span className="mc-muted">One role at a time</span>}>
      {!allowed ? (
        <p className="mc-caption">Switch to a role with Roles &amp; access View to inspect logins.</p>
      ) : (
        <>
          <div className="mc-op-actions">
            <input
              className="mc-tool-search"
              type="search"
              aria-label="Employee name or code"
              placeholder="Employee name or code"
              value={search}
              maxLength={100}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
            />
            <select aria-label="Access area" value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">Choose an access area</option>
              {roles.data?.areas.map((a) => (
                <option key={a.area} value={a.area}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>
          <FormError error={roles.error ?? people.error} />
          {search.trim() &&
            (people.isPending || roles.isPending ? (
              <OperationsRows count={3} />
            ) : (
              !people.isError &&
              !roles.isError && (
                <>
                  {!people.data?.items.length && <p className="mc-caption">No matching login in your scope.</p>}
                  {people.data?.items.map((person) => (
                    <article key={person.employeeCode} className="mc-trace">
                      <h3>
                        {person.name} · {person.employeeCode}
                      </h3>
                      <p>
                        {person.disabled
                          ? 'Disabled'
                          : person.lockedUntil
                            ? 'Locked'
                            : !person.canLogIn
                              ? 'Employment inactive'
                              : person.mustChangePassword
                                ? 'Password change required'
                                : person.signedIn
                                  ? 'Signed in'
                                  : 'No current session'}
                      </p>
                      {!person.roles.length && <p>Self-service only</p>}
                      {person.roles.map((role) => {
                        const access = roles.data?.roles.find((r) => r.id === role.id)?.access
                        const level = field && access?.[field.area]
                        return (
                          <div className="mc-op-row" key={role.id}>
                            <span>
                              <strong>{role.name}</strong>
                              <small>
                                {role.isSuperAdmin
                                  ? 'Group-wide edit'
                                  : !field
                                    ? 'Choose an area'
                                    : !level
                                      ? 'Area not granted'
                                      : !role.dataAccess.length
                                        ? 'No data coverage'
                                        : level === 'WRITE'
                                          ? 'Edit where permitted'
                                          : 'View only'}
                              </small>
                            </span>
                            {field && level && !role.isSuperAdmin && (
                              <span>
                                {role.dataAccess.map((r, i) => (
                                  <small key={i}>
                                    {[r.company ?? 'All companies', r.plant, r.department].filter(Boolean).join(' / ')} ·{' '}
                                    {r.level === 'WRITE' && level === 'WRITE' ? 'Edit' : 'View'}
                                  </small>
                                ))}
                              </span>
                            )}
                          </div>
                        )
                      })}
                    </article>
                  ))}
                  <div className="mc-op-actions">
                    <button className="mc-chip" disabled={page === 1} onClick={() => setPage(page - 1)}>
                      Previous
                    </button>
                    Page {page}
                    <button
                      className="mc-chip"
                      disabled={page * 10 >= (people.data?.total ?? 0)}
                      onClick={() => setPage(page + 1)}
                    >
                      Next
                    </button>
                  </div>
                </>
              )
            ))}
        </>
      )}
    </Panel>
  )
}
