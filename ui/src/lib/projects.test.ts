import { expect, it } from 'vitest'
import { projectShort, projectText, type ProjectInfo } from './projects'

it('shortens the project label for the narrow top bar', () => {
  const p: ProjectInfo = { id: 'proj-sm-s947b', soc: 'Exynos2600', board: 'SM-S947B', name: '', scenarios: 13, variants: 212 }
  expect(projectText(p)).toBe('Exynos2600 · SM-S947B')
  expect(projectShort(p)).toBe('E2600 · S947B')
  expect(projectShort({ ...p, soc: 'SoC 미정', board: 'REF-BOARD' })).toBe('SoC 미정 · REF-BOARD') // nothing to shorten
})
