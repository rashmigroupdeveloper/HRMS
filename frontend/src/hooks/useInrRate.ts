import { useQuery } from '@tanstack/react-query'
import { orpc } from '@/lib/orpc'

// The live rate from a salary's currency to INR, for display beside the contract amount (the user, 2026-12-22).
// INR needs no rate. A missing rate leaves the contract amount alone.
export function useInrRate(currency: string | undefined) {
  const from = (currency || 'INR').toUpperCase()
  return useQuery({
    ...orpc.currency.rate.queryOptions({ input: { from, to: 'INR' } }),
    enabled: from !== 'INR' && /^[A-Z]{3}$/.test(from),
    staleTime: 60 * 60 * 1000,
    retry: 1,
  })
}

export const toInr = (amount: number, rate: number) => Math.round(amount * rate * 100) / 100
