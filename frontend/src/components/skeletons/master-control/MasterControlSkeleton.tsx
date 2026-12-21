import { Database, HardDrive, Mail, Workflow } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { METRIC_LABELS, SERVICE_LABELS } from '@/pages/master-control/components/labels'
import { Toolbox } from '@/pages/master-control/components/OperationsPanels'

function RuntimeSkeleton({ compact = false }: { compact?: boolean }) {
  const base = ['Environment', 'Release', 'Process uptime', 'Process memory']
  const more = ['Node.js', 'JavaScript heap', 'Storage free', 'Storage capacity', 'Last migration', 'Migration records']
  const rows = (labels: string[]) => (
    <dl className="mc-facts">
      {labels.map((name) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>
            <Skeleton className="h-4 w-24" />
          </dd>
        </div>
      ))}
    </dl>
  )
  return (
    <section className="surface-card mc-panel">
      <div className="mc-section-head">
        <h2>Runtime</h2>
        <span className="mc-muted">API process</span>
      </div>
      {rows(compact ? base.slice(1) : base)}
      {!compact && rows(more)}
    </section>
  )
}
function MailSkeleton({ expanded = false }: { expanded?: boolean }) {
  return (
    <section className="surface-card mc-panel">
      <div className="mc-section-head">
        <h2>Mail queue</h2>
        <Skeleton className="h-3 w-20" />
      </div>
      <div className="mc-mail-numbers">
        {['Waiting to retry', 'Gave up'].map((name) => (
          <div key={name}>
            <span>{name}</span>
            <Skeleton className="mt-2 h-8 w-12" />
          </div>
        ))}
      </div>
      <div className="mc-caption">
        <Skeleton className="mb-1 h-3 w-4/5" />
      </div>
      {expanded ? (
        <>
          <div className="mc-mail-list">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i}>
                <span>
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="mt-1 h-3 w-32" />
                </span>
                <span>
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="mt-1 h-3 w-28" />
                </span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <span className="mc-open-mail">Inspect queue</span>
      )}
    </section>
  )
}
export function RunRowsSkeleton() {
  return (
    <div role="status" aria-label="Loading job runs">
      {Array.from({ length: 5 }, (_, i) => (
        <div className="mc-run-skeleton" key={i}>
          <div>
            <Skeleton className="h-4 w-48 max-w-full" />
            <Skeleton className="mt-2 h-3 w-28" />
          </div>
          <Skeleton className="h-5 w-16" />
          <Skeleton className="h-4 w-10" />
        </div>
      ))}
    </div>
  )
}
// The loaded page's own grid, labels, icons and geometry; only observations become bars. Keep panel labels in sync.
export function MasterControlSkeleton({
  label = 'Loading Master Control',
  view = 'Overview',
}: {
  label?: string
  view?: string
}) {
  const bottom = (
    <div className="mc-bottom-grid mc-tools-grid">
      <Toolbox />
      <RuntimeSkeleton />
    </div>
  )
  if (view !== 'Overview' && view !== 'Toolbox')
    return (
      <div className="mc-dashboard">
        <section className="surface-card mc-panel">
          <h2>
            {view === 'Operations'
              ? 'Scheduled jobs'
              : view === 'Workflows'
                ? 'Pending decisions'
                : view === 'Permissions'
                  ? 'Permission inspector'
                  : view === 'Incidents'
                    ? 'Job incidents'
                    : view}
          </h2>
          <OperationsRows count={5} />
        </section>
      </div>
    )
  if (view === 'Toolbox')
    return (
      <div role="status" aria-label={label} className="mc-dashboard">
        {bottom}
      </div>
    )
  const icons = [Database, Workflow, HardDrive, Mail]
  return (
    <div role="status" aria-label={label} className="mc-dashboard">
      <div className="mc-top-grid">
        <section className="mc-map-panel">
          <div className="mc-section-head">
            <h2>Service map</h2>
            <span className="mc-dark-note">Inspect a service</span>
          </div>
          <div className="mc-map">
            <svg className="mc-connectors" viewBox="0 0 700 210" preserveAspectRatio="none" aria-hidden="true">
              <path d="M150 54 H285 Q310 54 310 80 V105 H390 V80 Q390 54 415 54 H550 M150 156 H285 Q310 156 310 130 V105 M390 105 V130 Q390 156 415 156 H550" />
            </svg>
            <div className="mc-core">
              <span className="mc-core-mark">
                <span />
                <span />
                <span />
              </span>
              <strong>RashmiOne</strong>
              <Skeleton className="h-3 w-14 bg-hero-foreground/10" />
            </div>
            {SERVICE_LABELS.map((name, i) => {
              const Icon = icons[i]!
              return (
                <div className={`mc-service mc-service-${i}`} key={name}>
                  <Icon aria-hidden="true" />
                  <span>
                    <strong>{name}</strong>
                    <Skeleton className="mt-2 h-3 w-20 bg-hero-foreground/10" />
                  </span>
                </div>
              )
            })}
          </div>
          <div className="mc-inspection">
            <strong>Database</strong>
            <Skeleton className="mt-2 h-3 w-3/4 bg-hero-foreground/10" />
          </div>
        </section>
        <section className="surface-card mc-panel mc-attention">
          <div className="mc-section-head">
            <h2>System checks</h2>
            <Skeleton className="h-4 w-20" />
          </div>
          <Skeleton className="my-4 h-8 w-3/4" />
          {[1, 2].map((i) => (
            <div key={i} className="mc-attention-row">
              <Skeleton className="h-9 w-3/4" />
            </div>
          ))}
          <div className="mc-coverage">Review backups, restores and maintenance</div>
          <div className="mc-links">
            <span>All pending approvals</span>
            <span>Find a tool</span>
          </div>
        </section>
      </div>
      <div className="mc-bottom-grid">
        <section className="surface-card mc-panel">
          <section className="mc-execution-desk" aria-label="Job runs started in the last 24 hours">
            <div className="mc-outcomes">
              <div>
                <h2>Job activity</h2>
                <Skeleton className="h-3 w-32" />
              </div>
              <div className="mc-outcome-strip">
                <Skeleton className="h-full w-full" />
              </div>
              <p>
                <Skeleton className="h-3 w-56 max-w-full" />
              </p>
            </div>
            <div className="mc-open-stats">
              {METRIC_LABELS.slice(1).map((name) => (
                <div key={name}>
                  <Skeleton className="h-11 w-14" />
                  <span>{name}</span>
                </div>
              ))}
            </div>
          </section>
          <section className="mc-activity">
            <div className="mc-section-head">
              <h2>Hourly activity</h2>
              <span className="mc-muted">Last 24 hours · IST</span>
            </div>
            <div className="mc-chart">
              <Skeleton className="h-full w-full" />
            </div>
            <div className="mc-chart-axis">
              <Skeleton className="h-3 w-12" />
              <Skeleton className="h-3 w-12" />
            </div>
            <div className="mc-hour-reading">
              <p className="mc-chart-reading">Select an hour to inspect its executions</p>
              <label className="mc-select">
                <span className="sr-only">Hour to inspect</span>
                <select disabled>
                  <option>Choose hour</option>
                </select>
              </label>
            </div>
            <div className="mc-chart-key">Completed · Failed · In progress · Edge hours are partial</div>
          </section>
        </section>
        <div className="mc-summary">
          <MailSkeleton />
          <RuntimeSkeleton compact />
        </div>
      </div>
    </div>
  )
}

export function OperationsRows({ count, label = 'Loading records' }: { count: number; label?: string }) {
  return (
    <div role="status" aria-label={label}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="mc-op-row">
          <span>
            <Skeleton className="h-4 w-40 max-w-full" />
            <Skeleton className="mt-2 h-3 w-24" />
          </span>
          <Skeleton className="h-5 w-16" />
        </div>
      ))}
    </div>
  )
}
