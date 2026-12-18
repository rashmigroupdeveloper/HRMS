import { useEffect } from 'react'
import { Link, isRouteErrorResponse, useRouteError } from 'react-router'
import { Button } from '@/components/ui/button'
import { isOldVersionError, reloadForNewVersion } from '@/lib/utils'

// What the app shows when a page fails to load or draw (the router's error screen - never React Router's bare
// "Unexpected Application Error!"). A page left over from before a deploy reloads by itself into the new version.
export function RouteError() {
  const error = useRouteError()
  const oldVersion = isOldVersionError(error)

  useEffect(() => {
    if (oldVersion) reloadForNewVersion()
  }, [oldVersion])

  const detail = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : null

  return (
    <div className="grid min-h-svh place-items-center p-4">
      <div className="w-full max-w-md surface-card p-6 text-center shadow-card">
        <h1 className="text-2xl font-light tracking-tight">{oldVersion ? 'A new version is available' : 'Something went wrong'}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {oldVersion ? 'RashmiOne was updated while this page was open. Reload to continue.' : 'This page could not be shown. Reload to try again.'}
        </p>
        {!oldVersion && detail && <p className="mt-3 break-words rounded-md bg-muted px-3 py-2 text-left font-mono text-xs text-muted-foreground">{detail}</p>}
        <div className="mt-5 flex justify-center gap-2">
          <Button variant="secondary" nativeButton={false} render={<Link to="/" reloadDocument />}>
            Go home
          </Button>
          <Button onClick={() => window.location.reload()}>Reload</Button>
        </div>
      </div>
    </div>
  )
}
