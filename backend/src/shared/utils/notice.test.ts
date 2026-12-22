import { describe, expect, it } from 'vitest'
import { noticeSchema } from '../schemas/common.schema.js'
import { noticeEnd, noticeText, normalizeNotice, parseNotice } from './notice.js'

// Notice periods in months or days (the user, 2026-12-22): "1M" / "30D", a bare number is months
describe('notice periods', () => {
  it('reads months and days, a bare number as months', () => {
    expect(parseNotice('1M')).toEqual({ count: 1, unit: 'M' })
    expect(parseNotice(' 30 d ')).toEqual({ count: 30, unit: 'D' })
    expect(parseNotice('1')).toEqual({ count: 1, unit: 'M' })
    expect(parseNotice(2)).toEqual({ count: 2, unit: 'M' })
    expect(parseNotice('0M')).toEqual({ count: 0, unit: 'M' })
  })
  it('refuses what is not a notice or is too long', () => {
    for (const bad of ['', 'M', '1W', '1.5M', '-1M', '25M', '731D', 'one month', null, undefined]) expect(parseNotice(bad)).toBeNull()
    expect(parseNotice('24M')).not.toBeNull()
    expect(parseNotice('730D')).not.toBeNull()
  })
  it('stores and shows the standard form', () => {
    expect(normalizeNotice('30d')).toBe('30D')
    expect(normalizeNotice(1)).toBe('1M')
    expect(normalizeNotice('x')).toBeNull()
    expect(noticeText('1M')).toBe('1 month')
    expect(noticeText('2')).toBe('2 months')
    expect(noticeText('1D')).toBe('1 day')
    expect(noticeText('30D')).toBe('30 days')
    expect(noticeText(null)).toBeUndefined()
  })
  it('ends a notice by calendar months (clamped) or by days', () => {
    expect(noticeEnd(new Date('2027-01-31'), '1M')).toEqual(new Date('2027-02-28'))
    expect(noticeEnd(new Date('2027-01-31'), 1)).toEqual(new Date('2027-02-28'))
    expect(noticeEnd(new Date('2027-03-01'), '30D')).toEqual(new Date('2027-03-31'))
    expect(noticeEnd(new Date('2027-12-20'), '15D')).toEqual(new Date('2028-01-04'))
    expect(() => noticeEnd(new Date('2027-01-01'), 'x')).toThrow()
  })
  it('takes "30D", "1m" or a number of months as input', () => {
    expect(noticeSchema.parse('30d')).toBe('30D')
    expect(noticeSchema.parse(1)).toBe('1M')
    expect(noticeSchema.safeParse('1W').success).toBe(false)
    expect(noticeSchema.safeParse(25).success).toBe(false)
  })
})
