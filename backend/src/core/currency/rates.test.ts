import { afterEach, describe, expect, it, vi } from 'vitest'
import { convertAmount, expireCacheForTest, getRate, RateUnavailableError, resetRatesForTest } from './rates.js'

afterEach(() => {
  resetRatesForTest()
  vi.unstubAllGlobals()
})

describe('exchange rates', () => {
  it('returns 1 for the same currency without calling the feed', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(getRate('INR', 'INR')).resolves.toMatchObject({ rate: 1, from: 'INR', to: 'INR' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('uses the live rate and converts to the paisa', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ rates: { INR: 83.25, USD: 1 } }),
      }),
    )
    const rate = await getRate('USD', 'INR')
    expect(rate).toMatchObject({ from: 'USD', to: 'INR', rate: 83.25, source: 'LIVE' })
    expect(convertAmount(1000, rate.rate)).toBe(83250)
  })

  it('falls back to the last live rate when the feed fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn()
        .mockResolvedValueOnce({ ok: true, json: async () => ({ rates: { INR: 81.5 } }) })
        .mockRejectedValue(new Error('offline')),
    )
    await getRate('USD', 'INR')
    expireCacheForTest()
    await expect(getRate('USD', 'INR')).resolves.toMatchObject({ rate: 81.5, source: 'LAST_LIVE' })
  })

  it('refuses when there is no live rate and no last live rate', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await expect(getRate('USD', 'INR')).rejects.toBeInstanceOf(RateUnavailableError)
  })
})
