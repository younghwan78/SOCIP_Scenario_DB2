import { expect, it } from 'vitest'
import { SAME_VALUE_MW, isReRegistration, isValueChange, splitChanges } from './predChange'

it('tells a moved value from the same value registered again', () => {
  expect(isValueChange({ delta_mw: 0.05 })).toBe(true)
  expect(isValueChange({ delta_mw: -1.2 })).toBe(true)
  expect(isReRegistration({ delta_mw: 0 })).toBe(true)
  expect(isReRegistration({ delta_mw: -0.049 })).toBe(true)
  expect(isValueChange(null) || isReRegistration(undefined)).toBe(false)
  expect(SAME_VALUE_MW).toBeLessThan(0.1)                      // the tables show 0.1 mW: a hidden move never reads as "same"
})

it('counts value changes, re-registrations and first registrations apart, averaging only the moved ones', () => {
  const rows = [{ previous: { delta_mw: 4 } }, { previous: { delta_mw: -2 } }, { previous: { delta_mw: 0 } },
    { previous: { delta_mw: 0.01 } }, { previous: null }, {}]
  const s = splitChanges(rows)
  expect([s.changed.length, s.same.length, s.first]).toEqual([2, 2, 2])
  expect(s.meanDelta).toBe(1)
  expect(splitChanges([{ previous: { delta_mw: 0 } }]).meanDelta).toBeNull()
})
