// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Ctx } from '../App'
import type { CatalogItem } from '../lib/api'
import type { Domain } from '../lib/tunnel'
import type { MotionTier } from '../lib/motion'
import { resetMotionDecision } from '../lib/motion'
import { HomePage } from './Home'

const tunnel = vi.hoisted(() => ({ props: [] as { domain: Domain; tier: MotionTier }[], mounts: 0 }))
vi.mock('../components/PipelineTunnel', async () => {
  const { useEffect } = await import('react')
  return {
    PipelineTunnel: (p: { domain: Domain; tier: MotionTier }) => {
      tunnel.props.push(p)
      useEffect(() => { tunnel.mounts++ }, [])
      return null
    },
  }
})
vi.mock('../lib/api', async (orig) => ({ ...(await orig<typeof import('../lib/api')>()), getJson: () => new Promise(() => {}) }))
vi.mock('../lib/basis', () => ({ basisApi: { list: () => Promise.resolve(null) } }))
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let host: HTMLDivElement, root: ReturnType<typeof createRoot>
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  tunnel.props = []; tunnel.mounts = 0
  localStorage.clear(); resetMotionDecision()
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers() })

const item = (scenario_id: string, category: string[]) => ({
  project_id: 'p1', scenario_id, scenario_name: scenario_id, category, domain: [], variant_count: 2, severity_counts: {},
  node_count: 0, edge_count: 0, buffer_count: 0, soc_ref: 'soc', default_variant_id: 'v1',
}) as CatalogItem
const ctx = (scenario: string, catalog: CatalogItem[]): Ctx => ({
  catalog, allCatalog: catalog, projects: [], setProject: () => {}, project: 'p1', scenario, variant: '', params: {},
  navigate: () => {}, openPicker: () => {},
})
const last = () => tunnel.props[tunnel.props.length - 1]
const motionButtons = () => [...host.querySelectorAll<HTMLButtonElement>('[aria-label="애니메이션"] button')]
const click = (label: string) => act(() => { [...host.querySelectorAll('button')].find((b) => b.textContent === label)!.click() })

it('4-state motion control: 자동 measures at high; 끔 stops and is remembered', () => {
  act(() => root.render(<HomePage ctx={ctx('s1', [item('s1', ['camera'])])} />))
  expect(motionButtons().map((b) => b.textContent)).toEqual(['자동', '높음', '가벼움', '끔'])
  expect(motionButtons()[0].getAttribute('aria-pressed')).toBe('true')
  expect(motionButtons()[0].title).toContain('지금: 높음 — 측정 중')
  expect(last().tier).toBe('high')
  expect(host.querySelector('.home-pill')).toBeNull()
  click('끔')
  expect(last().tier).toBe('still')
  expect(host.querySelector('.home-hero')?.getAttribute('data-motion-tier')).toBe('still')
  expect(motionButtons()[3].getAttribute('aria-pressed')).toBe('true')
  expect(localStorage.getItem('sdb.home.motion')).toBe('"off"')
  act(() => root.unmount()); root = createRoot(host)
  act(() => root.render(<HomePage ctx={ctx('s1', [item('s1', ['camera'])])} />))
  expect(last().tier).toBe('still')
})

it('the tunnel follows the scenario type until the viewer picks one, without remounting', () => {
  act(() => root.render(<HomePage ctx={ctx('', [])} />)) // catalog not loaded yet
  expect(last().domain).toBe('camera')
  act(() => root.render(<HomePage ctx={ctx('s2', [item('s2', ['video'])])} />))
  expect(last().domain).toBe('video')
  click('Display')
  act(() => root.render(<HomePage ctx={ctx('s3', [item('s3', ['camera'])])} />))
  expect(last().domain).toBe('display')
  expect(tunnel.mounts).toBe(1)
})
