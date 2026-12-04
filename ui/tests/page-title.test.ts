import { expect, it } from 'vitest'
import { pageTitle } from '../src/App'

it('names the page and the variant in the browser tab (D-4)', () => {
  expect(pageTitle('home', 'v1')).toBe('ScenarioDB')
  expect(pageTitle('pipeline', 'cam-rec-r1-uhd30-vdis')).toBe('Pipeline · cam-rec-r1-uhd30-vdis — ScenarioDB')
  expect(pageTitle('settings', '')).toMatch(/ — ScenarioDB$/)
})
