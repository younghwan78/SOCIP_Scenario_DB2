import { expect, it } from 'vitest'
import { dedupePrefix, isFpsMismatch, parseApiError } from './errorText'

const FPS = '422 Unprocessable Entity — /cpu/rebalance · timing coupling: timing coupling: CPU fps does not match the scenario variant'

it('drops a server prefix that repeats itself, and nothing else', () => {
  expect(dedupePrefix('timing coupling: timing coupling: CPU fps does not match the scenario variant'))
    .toBe('timing coupling: CPU fps does not match the scenario variant')
  expect(dedupePrefix('a: b: c')).toBe('a: b: c')
})

it('splits both ApiError formats into status, path and detail', () => {
  expect(parseApiError(FPS)).toEqual({ status: 422, path: '/cpu/rebalance', detail: 'timing coupling: CPU fps does not match the scenario variant' })
  expect(parseApiError('409 Conflict — /calibration/runs: run already exists')).toEqual({ status: 409, path: '/calibration/runs', detail: 'run already exists' })
  expect(parseApiError('500 Internal Server Error — /cpu/sweep')).toEqual({ status: 500, path: '/cpu/sweep', detail: '' })
  expect(parseApiError('Failed to fetch')).toEqual({ status: null, path: null, detail: 'Failed to fetch' })
})

it('recognises the fps refusal of the CPU timing coupling only', () => {
  expect(isFpsMismatch(FPS)).toBe(true)
  expect(isFpsMismatch('422 Unprocessable Entity — /cpu/rebalance · unknown cpu profile')).toBe(false)
})
