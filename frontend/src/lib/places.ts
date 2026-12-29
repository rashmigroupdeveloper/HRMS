import { type QueryClient, queryOptions } from '@tanstack/react-query'

// The place library (the user, 2026-12-29): every country's states / provinces and cities, and India's PIN codes. Static
// files in public/places/ made by `npm run places:build -w backend` (GeoNames, CC BY 4.0) - each is fetched only when a
// form needs it, and needs no login (the candidate's own page uses them too). Suggestions only: when a file cannot be
// read the fields still take typed text.

export type CountryPlaces = { name: string; region: string; postal: string; states: string[] }
export type PinPlace = { state: string; district: string; city?: string; at: string[]; near: string[] }

async function read<T>(file: string): Promise<T | null> {
  const response = await fetch(`${import.meta.env.BASE_URL}places/${file}`)
  // a file that does not exist may be answered with the app's own page
  if (response.status === 404 || (response.ok && !response.headers.get('content-type')?.includes('json'))) return null
  if (!response.ok) throw new Error(`Places: ${response.status}`)
  return (await response.json()) as T
}
const kept = { staleTime: Infinity, retry: 1 } as const

export const countriesQuery = () => queryOptions({ queryKey: ['places', 'countries'], queryFn: () => read<Record<string, CountryPlaces>>('countries.json'), ...kept })
// state -> its cities, the largest first ('' = the state is not known)
export const citiesQuery = (country: string) => queryOptions({ queryKey: ['places', 'cities', country], queryFn: () => read<Record<string, string[]>>(`cities/${country}.json`), ...kept })
export const pinsQuery = (pin: string) => queryOptions({ queryKey: ['places', 'pin', pin.slice(0, 3)], queryFn: () => read<Record<string, PinPlace>>(`pin/${pin.slice(0, 3)}.json`), ...kept })

export const isIndianPin = (value: string) => /^[1-9]\d{5}$/.test(value)

// Where an Indian PIN code is; undefined when it is not one, not known, or the list cannot be read
export async function findPin(queryClient: QueryClient, pin: string) {
  if (!isIndianPin(pin)) return undefined
  try {
    return (await queryClient.fetchQuery(pinsQuery(pin)))?.[pin]
  } catch {
    return undefined
  }
}
