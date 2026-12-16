import { CalendarDays, Check, FileClock } from 'lucide-react'
import { Link } from 'react-router'
import { useEffect, useState } from 'react'
import { InfoTip } from '@/components/InfoTip'
import { Button } from '@/components/ui/button'
import { type Regularization } from './components/labels'
import { RegularizationDialog } from './components/RegularizationDialog'
import { RegularizationRequests } from './components/RegularizationRequests'

// Regularization & on duty (/ess/regularizations - the user, 2026-12-16): asking for a missed punch to count, or to be
// marked on official duty, and the history of one's own requests - a page of its own, as leave has. My attendance keeps
// its own button and list; each page has a button to the other.
export function RegularizationsPage() {
  const [asking, setAsking] = useState(false)
  const [correcting, setCorrecting] = useState<Regularization | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(null), 4000)
    return () => window.clearTimeout(timeout)
  }, [notice])

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">Time &amp; attendance</p>
          <div className="mt-1 flex items-center gap-1">
            <h1 className="page-title">Regularization &amp; on duty</h1>
            <InfoTip label="About regularization and on duty">
              Missed punch: you were at work but a punch is missing. On duty: you worked for the company away from the office.
              A day can be asked for only while its window is open, from after its shift ends; My attendance shows each
              day's window. Requests go to your manager for approval.
            </InfoTip>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" nativeButton={false} render={<Link to="/ess/attendance" />}>
            <CalendarDays /> My attendance
          </Button>
          <Button variant="gold" onClick={() => setAsking(true)}>
            <FileClock /> Regularize / on duty
          </Button>
        </div>
      </header>

      {notice && (
        <p role="status" className="flex items-start gap-1.5 text-sm text-positive-ink">
          <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {notice}
        </p>
      )}

      <RegularizationRequests title="My requests" onCorrect={setCorrecting} />

      {asking && <RegularizationDialog onClose={() => setAsking(false)} onSent={setNotice} />}
      {correcting && <RegularizationDialog returned={correcting} onClose={() => setCorrecting(null)} onSent={setNotice} />}
    </div>
  )
}
