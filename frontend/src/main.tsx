// first: the development pretend date must be in place before any other module reads the clock
import '@/lib/pretend-clock'
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { queryClient } from '@/app/query-client'
import { router } from '@/app/router'
import { reloadForNewVersion } from '@/lib/utils'
import './index.css'

// A page file of the version before a deploy is gone from the server: load the new version (RouteError shows the
// error if this does not help)
window.addEventListener('vite:preloadError', (event) => {
  if (reloadForNewVersion()) event.preventDefault()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
