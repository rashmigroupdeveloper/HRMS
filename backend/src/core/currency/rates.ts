// Live exchange rates for display (the user, 2026-12-22 - the CRM's conversion, for salary screens). A salary stays in
// its contract currency; this only answers "what is that in INR today". Payroll, letters and saved amounts never use it.
// Live first (open.er-api.com, as the CRM does). If that call fails, the last live rate this process saw. If there is
// none, refuse - never a rate of 1, and never a captured table that would freeze the figure.

const LIVE_URL = 'https://open.er-api.com/v6/latest/'
const CACHE_MS = 6 * 60 * 60 * 1000
const RATE_DIGITS = 10
const CURRENCIES = new Set(Intl.supportedValuesOf('currency'))

export type RateSource = 'LIVE' | 'LAST_LIVE'

export type FxRate = {
  from: string
  to: string
  rate: number
  source: RateSource
  asOf: Date
}

export class RateUnavailableError extends Error {
  readonly from: string
  readonly to: string
  constructor(from: string, to: string, cause?: unknown) {
    super(`The exchange rate ${from} to ${to} is not available`)
    this.name = 'RateUnavailableError'
    this.from = from
    this.to = to
    this.cause = cause
  }
}

const cache = new Map<string, { rate: FxRate; until: number }>()
const lastLive = new Map<string, FxRate>()
const inflight = new Map<string, Promise<FxRate>>()

const pair = (from: string, to: string) => `${from}_${to}`
const normalize = (rate: number) => Number(rate.toFixed(RATE_DIGITS))

export function isCurrency(code: string) {
  return CURRENCIES.has(code)
}

export function resetRatesForTest() {
  cache.clear()
  lastLive.clear()
  inflight.clear()
}

export function expireCacheForTest() {
  cache.clear()
}

function remember(from: string, rates: Record<string, unknown>, asOf: Date) {
  for (const [to, value] of Object.entries(rates)) {
    if (to === from || typeof value !== 'number' || !Number.isFinite(value) || !(normalize(value) > 0) || !isCurrency(to)) continue
    lastLive.set(pair(from, to), { from, to, rate: normalize(value), source: 'LIVE', asOf })
  }
}

function lastLiveOf(from: string, to: string): FxRate | null {
  const direct = lastLive.get(pair(from, to))
  if (direct) return { ...direct, source: 'LAST_LIVE' }
  const inverse = lastLive.get(pair(to, from))
  if (inverse) return { from, to, rate: normalize(1 / inverse.rate), source: 'LAST_LIVE', asOf: inverse.asOf }
  return null
}

async function fetchLive(from: string, to: string): Promise<FxRate> {
  const response = await fetch(`${LIVE_URL}${from}`, { signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw new Error(`Currency API error: ${response.status}`)
  const data = (await response.json()) as { rates?: Record<string, unknown> }
  const value = data.rates?.[to]
  if (typeof value !== 'number' || !Number.isFinite(value) || !(normalize(value) > 0)) {
    throw new Error(`Invalid rate data for ${from} to ${to}`)
  }
  const asOf = new Date()
  remember(from, data.rates ?? {}, asOf)
  const resolved: FxRate = { from, to, rate: normalize(value), source: 'LIVE', asOf }
  lastLive.set(pair(from, to), resolved)
  cache.set(pair(from, to), { rate: resolved, until: Date.now() + CACHE_MS })
  return resolved
}

export async function getRate(fromCode: string, toCode: string): Promise<FxRate> {
  const from = fromCode.trim().toUpperCase()
  const to = toCode.trim().toUpperCase()
  if (!isCurrency(from) || !isCurrency(to)) throw new RateUnavailableError(from || '?', to || '?')
  if (from === to) return { from, to, rate: 1, source: 'LIVE', asOf: new Date() }

  const key = pair(from, to)
  const cached = cache.get(key)
  if (cached && cached.until > Date.now()) return cached.rate

  const pending = inflight.get(key)
  if (pending) return pending

  const work = (async () => {
    try {
      return await fetchLive(from, to)
    } catch (error) {
      const fallback = lastLiveOf(from, to)
      if (fallback) return fallback
      throw new RateUnavailableError(from, to, error)
    } finally {
      inflight.delete(key)
    }
  })()
  inflight.set(key, work)
  return work
}

export function convertAmount(amount: number, rate: number) {
  return Math.round(amount * rate * 100) / 100
}
