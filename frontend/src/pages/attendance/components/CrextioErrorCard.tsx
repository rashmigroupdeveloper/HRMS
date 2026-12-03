import { AlertCircle, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/utils'

// Recovery panel shown when attendance overview, board, muster, or report requests fail.
// Gives Super Admins and managers a clear retry control instead of an isolated dead-end error line.
export function CrextioErrorCard({ error, onRetry, title = 'Unable to load attendance data' }: {
  error: unknown
  onRetry?: () => void
  title?: string
}) {
  if (!error) return null
  const message = errorMessage(error)
  const offline = error instanceof TypeError
  return (
    <div role="alert" className="crextio-shell crextio-enter">
      <div className="crextio-glass flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-destructive/15 text-negative-ink">
            <AlertCircle className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">{title}</p>
            <p className="mt-0.5 text-sm text-negative-ink">{message}</p>
            {offline && (
              <p className="mt-1 text-xs text-muted-foreground">
                Make sure the API server is running and reachable, then retry.
              </p>
            )}
          </div>
        </div>
        {onRetry && (
          <Button type="button" onClick={onRetry} className="crextio-dark-pill h-9 shrink-0 gap-1.5 px-4 text-xs font-medium hover:opacity-90">
            <RefreshCw className="size-3.5" aria-hidden />
            Retry
          </Button>
        )}
      </div>
    </div>
  )
}
