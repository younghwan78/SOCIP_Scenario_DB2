// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { DesignPage } from './Design'
import { parseHash } from '../lib/route'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

it('renders every catalog card without an API', () => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(<DesignPage />))
  expect([...host.querySelectorAll('section.tb-card')].map((s) => s.getAttribute('aria-label'))).toHaveLength(8)
  expect(host.textContent).toContain('—')
  act(() => root.unmount()); host.remove()
})

it('#/design exists in the dev server / tests only (import.meta.env.DEV)', () => {
  expect(parseHash('#/design').page).toBe(import.meta.env.DEV ? 'design' : 'home')
})
