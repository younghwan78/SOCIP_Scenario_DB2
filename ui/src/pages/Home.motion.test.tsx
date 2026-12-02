// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Ctx } from '../App'
import type { CatalogItem } from '../lib/api'
import type { MapDomain } from '../lib/socmap'
import type { MotionTier } from '../lib/motion'
import { resetMotionDecision } from '../lib/motion'
import { HomePage } from './Home'

const hero = vi.hoisted(() => ({ props: [] as { domain: MapDomain; tier: MotionTier }[], mounts: 0 }))
vi.mock('../components/SocMap', async () => {
  const { useEffect } = await import('react')
  return {
    SocMap: (p: { domain: MapDomain; tier: MotionTier }) => {
      hero.props.push(p)
      useEffect(() => { hero.mounts++ }, [])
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
  hero.props = []; hero.mounts = 0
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
const last = () => hero.props[hero.props.length - 1]
const group = (label: string) => [...host.querySelectorAll<HTMLButtonElement>(`[aria-label="${label}"] button`)]
const click = (label: string) => act(() => { [...host.querySelectorAll('button')].find((b) => b.textContent === label)!.click() })

it('4-state motion control: 자동 measures at high; 끔 stops and is remembered', () => {
  act(() => root.render(<HomePage ctx={ctx('s1', [item('s1', ['camera'])])} />))
  expect(group('애니메이션').map((b) => b.textContent)).toEqual(['자동', '높음', '가벼움', '끔'])
  expect(group('애니메이션')[0].getAttribute('aria-pressed')).toBe('true')
  expect(group('애니메이션')[0].title).toContain('지금: 높음 — 측정 중')
  expect(last().tier).toBe('high')
  click('끔')
  expect(last().tier).toBe('still')
  expect(host.querySelector('.home-stage')?.getAttribute('data-motion-tier')).toBe('still')
  expect(group('애니메이션')[3].getAttribute('aria-pressed')).toBe('true')
  expect(localStorage.getItem('sdb.home.motion')).toBe('"off"')
  act(() => root.unmount()); root = createRoot(host)
  act(() => root.render(<HomePage ctx={ctx('s1', [item('s1', ['camera'])])} />))
  expect(last().tier).toBe('still')
})

it('six scenario types; the map follows the scenario until the viewer picks one, without remounting', () => {
  act(() => root.render(<HomePage ctx={ctx('', [])} />)) // catalog not loaded yet
  expect(group('scenario type').map((b) => b.textContent)).toEqual(['Camera', 'Video', 'Display', 'Audio', 'Call', 'Game'])
  expect(last().domain).toBe('camera')
  act(() => root.render(<HomePage ctx={ctx('s2', [item('s2', ['video_playback'])])} />))
  expect(last().domain).toBe('video')
  act(() => root.render(<HomePage ctx={ctx('s4', [item('s4', ['voice_call'])])} />))
  expect(last().domain).toBe('voice_call')
  click('Game')
  expect(group('scenario type')[5].getAttribute('aria-pressed')).toBe('true')
  act(() => root.render(<HomePage ctx={ctx('s3', [item('s3', ['camera'])])} />))
  expect(last().domain).toBe('game')
  expect(hero.mounts).toBe(1)
})
