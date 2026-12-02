import { useQuery } from '@tanstack/react-query'
import { client, orpc } from '@/lib/orpc'
import { fileToDataUrl } from '@/lib/utils'

export function useCompanyLogo(companyId: number | null) {
  const companies = useQuery(orpc.organization.companies.list.queryOptions({ input: {} }))
  const company = companies.data?.find(c => c.id === companyId)
  const input = { id: companyId ?? 0 }
  const logo = useQuery({
    queryKey: [...orpc.organization.companies.logo.queryKey({ input }), company?.updatedAt, 'data-url'],
    queryFn: async () => fileToDataUrl(await client.organization.companies.logo(input)),
    enabled: company?.hasLogo === true,
    staleTime: Infinity,
    retry: false,
  })
  return company?.hasLogo ? logo.data ?? null : null
}
