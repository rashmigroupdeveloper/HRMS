import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import './src/index.css'

const fetchOriginal = window.fetch
window.fetch = async (input, init) => {
  const request = new Request(input, init)
  if (new URL(request.url).pathname === '/api/rpc/employees/documents/upload') {
    const form = await request.formData()
    const values = [...form.values()]
    const metadata = values.find((value) => typeof value === 'string') ?? ''
    const file = values.find((value) => value instanceof File)
    const valid = metadata.includes('FIXTURE001') && metadata.includes('PHOTO') && file?.type === 'image/png'
    return Response.json({ json: { defined: false, code: 'BAD_REQUEST', status: 400, message: valid ? 'Fixture received the photo submission.' : 'Fixture received an unexpected upload.' } }, { status: 400 })
  }
  if (new URL(request.url).pathname === '/api/rpc/employees/documents/list') return Response.json({ json: [] })
  return fetchOriginal(input, init)
}

const { HomeMe } = await import('./src/pages/home/components/HomeMe')
const client = new QueryClient()
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}><MemoryRouter><main className="mx-auto w-full max-w-sm p-4"><HomeMe name="Demo Employee" employeeCode="FIXTURE001" job="Operations" joined={new Date('2024-04-01')} /></main></MemoryRouter></QueryClientProvider>,
)
