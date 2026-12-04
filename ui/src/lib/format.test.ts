import { describe, expect, it } from 'vitest'
import { grouped, MISSING, num, pct, pctOf, qty, signedNum } from './format'

describe('format (D-1)', () => {
  it('matches toFixed for finite numbers, so migrating a call never changes a digit', () => {
    for (const v of [0, -0, 1.005, 2.5, -2.5, 123.456, 1e-7, 99.95]) for (const d of [0, 1, 2, 3]) expect(num(v, d)).toBe(v.toFixed(d))
  })
  it('reads missing and non-finite values as an em dash', () => {
    for (const v of [null, undefined, NaN, Infinity, -Infinity]) { expect(num(v)).toBe(MISSING); expect(qty(v, 'mW')).toBe(MISSING); expect(pct(v)).toBe(MISSING) }
  })
  it('signs differences, but not a value that rounds to zero', () => {
    expect(signedNum(1.24)).toBe('+1.2'); expect(signedNum(-0.4)).toBe('-0.4'); expect(signedNum(0.04)).toBe('0.0'); expect(signedNum(0)).toBe('0.0')
  })
  it('formats percent, ratio, grouping and quantities', () => {
    expect(pctOf(0.1234)).toBe('12%'); expect(pct(12.34)).toBe('12.3%'); expect(pct(2, 1, true)).toBe('+2.0%')
    expect(grouped(1234567.8, 1)).toBe('1,234,567.8')
    expect(qty(123.45, 'mW')).toBe('123.5 mW'); expect(qty(2.5, 'GB/s')).toBe('2.50 GB/s'); expect(qty(-3, 'mA', 0, true)).toBe('-3 mA')
  })
})
