import { ArrowUpRight, Check, Copy, Download } from 'lucide-react'
import { useState } from 'react'
import { InfoTip } from '@/components/InfoTip'
import { usePortal } from '@/hooks/usePortal'
import { Link } from 'react-router'
import type { client } from '@/lib/orpc'
import { useAccess, type AccessArea } from '@/hooks/useAccess'
import { formatBytes, stamp, uptime } from './format'

type Overview = Awaited<ReturnType<typeof client.masterControl.overview>>
export function MailPanel({ data, open }: { data: Overview; open: () => void }) {
  return (
    <section className="surface-card mc-panel" aria-labelledby="mail-title">
      <div className="mc-section-head">
        <h2 id="mail-title">
          Mail queue{' '}
          <InfoTip label="About delivery">
            SMTP acceptance does not confirm inbox delivery. The preview shows the oldest two retries. Sent records leave the
            queue. Failed records expire after 30 days. Regenerate expired codes in the original workflow.
          </InfoTip>
        </h2>
        <span className="mc-muted">{data.runtime.mailMode === 'LOCAL_OUTBOX' ? 'Outbox mode' : 'SMTP configured'}</span>
      </div>
      <div className="mc-mail-numbers">
        <div>
          <span>Waiting to retry</span>
          <strong>{data.mail.pending}</strong>
        </div>
        <div>
          <span>Gave up</span>
          <strong className={data.mail.failed ? 'mc-negative' : ''}>{data.mail.failed}</strong>
        </div>
      </div>
      <p className="mc-caption">
        {data.mail.oldestPendingAt
          ? `Oldest waiting: ${stamp(data.mail.oldestPendingAt)}.`
          : data.runtime.mailMode === 'LOCAL_OUTBOX'
            ? 'Messages stay on the server. Delivery is off.'
            : 'No messages waiting for retry.'}
      </p>
      {data.mail.items.length > 0 && (
        <div className="mc-mail-preview">
          {data.mail.items.slice(0, 2).map((item) => (
            <div key={item.id}>
              <span>Message #{item.id}</span>
              <span>
                {item.status === 'FAILED' ? `Gave up after ${item.attempts} attempts` : `${item.attempts} of 5 attempts`}
              </span>
            </div>
          ))}
        </div>
      )}
      {open && (
        <button type="button" className="mc-open-mail" onClick={open}>
          Inspect queue <ArrowUpRight className="size-4" aria-hidden />
        </button>
      )}
    </section>
  )
}
export function RuntimePanel({ data, compact = false }: { data: Overview; compact?: boolean }) {
  const base = [
    ['Environment', data.runtime.environment],
    ['Release', data.runtime.release ?? 'Not supplied'],
    ['Process uptime', uptime(data.runtime.uptimeSeconds)],
    ['Process memory', formatBytes(data.runtime.memoryBytes)],
  ]
  const more = [
    ['Node.js', data.runtime.node],
    ['JavaScript heap', `${formatBytes(data.runtime.heapUsedBytes)} / ${formatBytes(data.runtime.heapTotalBytes)}`],
    ['Storage free', data.storage.freeBytes === null ? 'Unknown' : formatBytes(data.storage.freeBytes)],
    ['Storage capacity', data.storage.totalBytes === null ? 'Unknown' : formatBytes(data.storage.totalBytes)],
    ['Last migration', data.migrations?.latest ? stamp(data.migrations.latest) : 'Unknown'],
    [
      'Migration records',
      data.migrations ? `${data.migrations.applied} applied · ${data.migrations.unresolved} unresolved` : 'Unavailable',
    ],
  ]
  const rows = (facts: string[][]) => (
    <dl className="mc-facts">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
  return (
    <section className="surface-card mc-panel" aria-labelledby="runtime-title">
      <div className="mc-section-head">
        <h2 id="runtime-title">
          Runtime{' '}
          <InfoTip label="About runtime">
            These figures cover this API process. Migration records cannot verify release alignment.
          </InfoTip>
        </h2>
        <span className="mc-muted">API process</span>
      </div>
      {rows(compact ? base.slice(1) : base)}
      {!compact && rows(more)}
    </section>
  )
}
export function Toolbox({ data }: { data?: Overview }) {
  const { can } = useAccess()
  const { to, portal } = usePortal()
  const [query, setQuery] = useState('')
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState(false)
  const report = () =>
    data
      ? JSON.stringify(
          {
            product: 'RashmiOne Master Control',
            checkedAt: data.checkedAt,
            databaseMs: data.databaseMs,
            runtime: data.runtime,
            storage: data.storage,
            migrations: data.migrations,
            jobs: { total: data.jobs.total, completed: data.jobs.ok, failed: data.jobs.failed, running: data.jobs.running },
            worker: data.worker,
            mail: { pending: data.mail.pending, failed: data.mail.failed },
            maintenanceUntil:data.maintenance?.expiresAt??null,
          },
          null,
          2,
        )
      : ''
  const download = () => {
    if (!data) return
    const url = URL.createObjectURL(new Blob([report()], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `hrms-diagnostics-${new Date(data.checkedAt).toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }
  const tools: { to: string; name: string; detail: string; area?: AccessArea; group: string }[] = [
    {
      to: to('/approvals?tab=override'),
      name: 'Master Override',
      detail: 'Review requests and authorised overrides',
      group: 'Approvals',
    },
    {
      to: to('/approvals?tab=delegations'),
      name: 'Approval delegation',
      detail: 'Manage approval cover',
      area: portal === 'ess' ? undefined : 'APPROVAL_CHAINS',
      group: 'Approvals',
    },
    {
      to: '/manage/exits?view=policy',
      name: 'Exit policies',
      detail: 'Clearance responsibilities and owners',
      area: 'EXIT_MANAGEMENT',
      group: 'People',
    },
    {
      to: '/manage/employees',
      name: 'Employee directory',
      detail: 'Find people and inspect records',
      area: 'EMPLOYEES',
      group: 'People',
    },
    {
      to: '/manage/onboarding',
      name: 'Hiring and joining',
      detail: 'Candidates, offers and joining forms',
      area: 'ONBOARDING',
      group: 'People',
    },
    {
      to: '/manage/payroll',
      name: 'Payroll runs',
      detail: 'Review company runs and pay months',
      area: 'PAYROLL',
      group: 'Time and pay',
    },
    {
      to: '/manage/payroll?tab=lock',
      name: 'Attendance lock',
      detail: 'Check monthly attendance before payroll',
      area: 'PAYROLL_MONTH_LOCK',
      group: 'Time and pay',
    },
    {
      to: '/manage/payroll/outside',
      name: 'Paid outside HRMS',
      detail: 'People whose payroll is done elsewhere',
      area: 'PAYROLL_OUTSIDE',
      group: 'Time and pay',
    },
    {
      to: '/manage/probation-reviews',
      name: 'Probation reviews',
      detail: 'Evaluations, decisions and confirmation letters',
      area: 'PROBATION_REVIEWS',
      group: 'People',
    },
    {
      to: '/manage/canteen',
      name: 'Canteen',
      detail: 'Meal imports, discounts, free meals and payroll charges',
      area: 'CANTEEN',
      group: 'Time and pay',
    },
    {
      to: '/manage/overtime',
      name: 'Working-day overtime',
      detail: 'Company policy, pay and comp-off outcomes',
      area: 'OVERTIME',
      group: 'Time and pay',
    },
    {
      to: '/manage/leave-encashments',
      name: 'Leave encashment',
      detail: 'Company policy, balances and payroll posting',
      area: 'LEAVE_ENCASHMENT',
      group: 'Time and pay',
    },
    {
      to: '/manage/access',
      name: 'Roles & sessions',
      detail: 'Permissions, login recovery and signed-in devices',
      area: 'ACCESS',
      group: 'Security',
    },
    {
      to: '/manage/change-history',
      name: 'Change history',
      detail: 'Inspect changes, export records and verify integrity',
      area: 'CHANGE_HISTORY',
      group: 'Security',
    },
    {
      to: '/manage/approval-chains',
      name: 'Approval rules',
      detail: 'Routing, escalation and held requests',
      area: 'APPROVAL_CHAINS',
      group: 'Approvals',
    },
    {
      to: '/manage/attendance-setup',
      name: 'Attendance setup',
      detail: 'Punch uploads and unmatched codes',
      area: 'ATTENDANCE_SETUP',
      group: 'Time and pay',
    },
  ]
  const visible = tools.filter(
    (tool) =>
      (!tool.area || can(tool.area)) &&
      [tool.group, tool.name, tool.detail].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <section className="surface-card mc-panel" aria-labelledby="toolbox-title">
      <div className="mc-section-head">
        <h2 id="toolbox-title">
          Toolbox{' '}
          <InfoTip label="About diagnostics">
            Reports contain operational counts and configuration status. Employee records, mail contents, secrets and server paths
            are excluded.
          </InfoTip>
        </h2>
        <input
          className="mc-tool-search"
          type="search"
          aria-label="Find a tool"
          placeholder="Find a tool…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {!visible.length && (
        <p role="status" className="mc-caption">
          No matching tools for this role.
        </p>
      )}
      {['Approvals', 'Security', 'People', 'Time and pay'].map((group) => {
        const matches = visible.filter((tool) => tool.group === group)
        return matches.length ? (
          <div key={group}>
            <h3 className="mc-group">{group}</h3>
            <div className="mc-tools">
              {matches.map((tool) => (
                <Link key={tool.to} to={tool.to}>
                  <span>
                    <strong>{tool.name}</strong>
                    <span>{tool.detail}</span>
                  </span>
                  <ArrowUpRight aria-hidden />
                </Link>
              ))}
            </div>
          </div>
        ) : null
      })}
      <div className="mc-diagnostic-actions">
        <button type="button" disabled={!data} onClick={download}>
          <Download aria-hidden="true" />
          Download diagnostics
        </button>
        <button
          type="button"
          disabled={!data}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(report())
              setCopied(true)
              setCopyError(false)
            } catch {
              setCopyError(true)
            }
          }}
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy report'}
        </button>
      </div>
      {copyError && (
        <p role="alert" className="mc-caption">
          Clipboard unavailable. Use Download diagnostics.
        </p>
      )}
    </section>
  )
}
