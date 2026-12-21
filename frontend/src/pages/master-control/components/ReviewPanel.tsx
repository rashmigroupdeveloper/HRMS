import { ArrowRight, ArrowUpRight, CircleAlert, CircleCheck, ShieldQuestion } from 'lucide-react'
import { Link } from 'react-router'
import { usePortal } from '@/hooks/usePortal'
import type { client } from '@/lib/orpc'
import { stamp } from './format'

type Overview = Awaited<ReturnType<typeof client.masterControl.overview>>

export function ReviewPanel({ data, stale, open }: { data: Overview; stale: boolean; open: (tab: string) => void }) {
  const { to } = usePortal()
  const { jobs, mail, worker, storage, migrations } = data
  const issues: { title: string; detail: string; run: () => void; critical?: boolean }[] = []
  const diagnostics = () => open('Toolbox')
  if (!storage.available)
    issues.push({
      title: 'File storage inaccessible',
      detail: 'Check server permissions and capacity',
      run: () => open('Operations'),
      critical: true,
    })
  if (migrations?.unresolved)
    issues.push({
      title: `${migrations.unresolved} unresolved migration${migrations.unresolved === 1 ? '' : 's'}`,
      detail: 'Review migration records before release',
      run: () => open('Operations'),
      critical: true,
    })
  if (jobs.failed)
    issues.push({
      title: `${jobs.failed} failed job run${jobs.failed === 1 ? '' : 's'}`,
      detail: 'Review and acknowledge job incidents',
      run: () => open('Incidents'),
      critical: true,
    })
  if (mail.failed || mail.pending)
    issues.push({
      title: `Mail · ${mail.failed} failed, ${mail.pending} waiting`,
      detail: mail.oldestPendingAt ? 'Oldest waiting · ' + stamp(mail.oldestPendingAt) : 'Inspect retry records',
      run: () => open('Mail queue'),
      critical: !!mail.failed,
    })
  if (!worker.recent)
    issues.push({
      title: 'Worker heartbeat missing',
      detail: worker.evidence ? 'Last heartbeat · ' + stamp(worker.evidence.startedAt) : 'Check worker deployment and schedules',
      run: () => open('Operations'),
    })
  if (!migrations)
    issues.push({ title: 'Migration status unknown', detail: 'Check access to migration records', run: diagnostics })
  return (
    <section className="surface-card mc-panel mc-attention">
      <div className="mc-section-head">
        <h2>System checks</h2>
        <span className="mc-muted">{data.runtime.environment}</span>
      </div>
      <div className="mc-verdict">
        {stale ? (
          'Last known status'
        ) : issues.length ? (
          `${issues.length} ${issues.length === 1 ? 'issue needs' : 'issues need'} attention`
        ) : (
          <>
            <CircleCheck className="size-5 text-positive-ink" />
            No issues detected
          </>
        )}
      </div>
      {issues.map((issue) => (
        <button key={issue.title} type="button" className="mc-attention-row" onClick={issue.run}>
          <CircleAlert className={issue.critical ? 'text-negative-ink' : 'text-warning-ink'} aria-hidden />
          <span>
            <strong>{issue.title}</strong>
            <span>{issue.detail}</span>
          </span>
          <ArrowRight aria-hidden />
        </button>
      ))}
      <div className="mc-coverage">
        <ShieldQuestion aria-hidden className="size-4 shrink-0" />
        <button type="button" className="min-h-9 hover:underline" onClick={() => open('Operations')}>
          Review backups, restores and maintenance
        </button>
      </div>
      <div className="mc-links">
        <Link to={to('/approvals?tab=override')}>
          Master Override <ArrowUpRight aria-hidden />
        </Link>
        <button type="button" onClick={diagnostics}>
          Find a tool <ArrowRight aria-hidden />
        </button>
      </div>
    </section>
  )
}
