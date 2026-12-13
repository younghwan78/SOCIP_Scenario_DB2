// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Ctx } from '../App'
import type { CatalogItem } from '../lib/api'
import type { MapDomain } from '../lib/socmap'
import type { MotionTier } from '../lib/motion'
import { resetMotionDecision } from '../lib/motion'
import { rememberPage, readViews } from '../lib/views'
import { HomePage } from './Home'

const hero = vi.hoisted(() => ({ props: [] as { domain: MapDomain; tier: MotionTier }[], mounts: 0 }))
vi.mock('../components/SocMap', async () => {
  const { useEffect } = await import('react')
  return {
    SocMap: (p: { domain: MapDomain; tier: MotionTier }) => {
      hero.props.push(p)
      useEffect(() => {
        hero.mounts++
      }, [])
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
  hero.props = []
  hero.mounts = 0
  localStorage.clear()
  resetMotionDecision()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

const item = (scenario_id: string, category: string[]) =>
  ({
    project_id: 'p1',
    scenario_id,
    scenario_name: scenario_id,
    category,
    domain: [],
    variant_count: 2,
    severity_counts: {},
    node_count: 0,
    edge_count: 0,
    buffer_count: 0,
    soc_ref: 'soc',
    default_variant_id: 'v1',
  }) as CatalogItem
const ctx = (scenario: string, catalog: CatalogItem[]): Ctx => ({
  catalog,
  allCatalog: catalog,
  projects: [],
  setProject: () => {},
  project: 'p1',
  scenario,
  variant: '',
  params: {},
  navigate: () => {},
  openPicker: () => {},
})
const last = () => hero.props[hero.props.length - 1]
const group = (label: string) => [...document.querySelectorAll<HTMLButtonElement>(`[aria-label="${label}"] button`)]
const click = (label: string) =>
  act(() => {
    ;[...document.querySelectorAll('button')].find((b) => b.textContent === label)!.click()
  })

it('4-state motion control: 자동 measures at high; 끔 stops and is remembered', () => {
  act(() => root.render(<HomePage ctx={ctx('s1', [item('s1', ['camera'])])} />))
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="홈 모션 설정"]')!.click())
  expect(group('애니메이션').map((b) => b.textContent)).toEqual(['자동', '높음', '가벼움', '끔'])
  expect(group('애니메이션')[0].getAttribute('aria-pressed')).toBe('true')
  expect(group('애니메이션')[0].title).toContain('지금: 높음 — 측정 중')
  expect(last().tier).toBe('high')
  click('끔')
  expect(last().tier).toBe('still')
  expect(host.querySelector('.home-stage')?.getAttribute('data-motion-tier')).toBe('still')
  expect(group('애니메이션')[3].getAttribute('aria-pressed')).toBe('true')
  expect(localStorage.getItem('sdb.home.motion')).toBe('"off"')
  act(() => root.unmount())
  root = createRoot(host)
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

it('keeps the Exynos hero independent of project ids and connects the selected category to its own scenario', () => {
  const catalog = [item('s1', ['camera']), item('s2', ['video_playback'])]
  act(() => root.render(<HomePage ctx={ctx('s1', catalog)} />))
  expect(host.querySelector('h2')?.textContent).toBe('Exynos')
  expect(host.textContent).toContain('처음 시작하기')
  click('Video')
  const links = host.querySelectorAll<HTMLAnchorElement>('.hx-items a')
  expect(links).toHaveLength(1)
  expect(links[0].hash).toBe('#/explorer?project=p1&scenario=s2')
  click('Game')
  expect(host.textContent).toContain('이 분야의 시나리오가 없습니다')
})

it('separates scenario and variant counts by project and leaves absent categories blank', () => {
  const current = [item('s1', ['camera']), item('s2', ['video_playback'])]
  const other = { ...item('s3', ['camera']), project_id: 'p2', variant_count: 7 }
  const setProject = vi.fn()
  act(() => root.render(<HomePage ctx={{ ...ctx('s1', current), allCatalog: [...current, other], setProject }} />))
  const table = host.querySelector<HTMLTableElement>('.hd-matrix')!
  const values = (row: HTMLTableRowElement) => [...row.querySelectorAll('td')].map((td) => td.textContent)
  expect([...table.tBodies[0].rows].map(values)).toEqual([['1', '1', '2'], ['2', '2', '4']])
  expect([...table.tBodies[1].rows].map(values)).toEqual([['1', '—', '1'], ['7', '—', '7']])
  expect(table.querySelector<HTMLAnchorElement>('thead a')!.hash).toBe('#/explorer?type=camera&project=p1')
  act(() => table.tBodies[1].querySelector('button')!.click())
  expect(setProject).toHaveBeenCalledWith('p2')
})

it('reopens only valid project-local history and shares pin state with the command palette', () => {
  rememberPage('#/pipeline?project=p1&scenario=s1&variant=v1', 'Pipeline')
  rememberPage('#/pipeline?project=p1&scenario=s1&variant=v1&lens=sequence', 'Sequence')
  rememberPage('#/pipeline?project=p2&scenario=s1', 'Another project')
  rememberPage('#/explorer?project=p1&scenario=deleted', 'Stale')
  act(() => root.render(<HomePage ctx={ctx('s1', [item('s1', ['camera'])])} />))
  expect(host.querySelectorAll('.hx-task')).toHaveLength(1)
  expect(host.querySelector<HTMLAnchorElement>('.hx-task a')!.hash).toContain('lens=sequence')
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="Sequence 고정"]')!.click())
  expect(readViews('pinned')[0].label).toBe('Sequence')
  click('고정')
  expect(host.querySelector('.hx-task b')?.textContent).toBe('Sequence')
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="Sequence 고정"]')!.click())
  expect(readViews('pinned')).toHaveLength(0)
})

it('keeps the experiment target and the active scenario and variant on all three shortcuts', () => {
  act(() => root.render(<HomePage ctx={{ ...ctx('s1', [item('s1', ['camera'])]), variant: 'v1' }} />))
  click('조건 실험')
  const links = [...document.querySelectorAll<HTMLAnchorElement>('.hx-targets a')]
  expect(links.map((a) => a.hash)).toEqual(
    ['ip_mode', 'chain_size', 'sensor_mode'].map((k) => '#/whatif?project=p1&scenario=s1&variant=v1&whatif_target=' + k),
  )
})

it('keeps the previous motion setting and shares the chosen domain across both map views', () => {
  act(() => root.render(<HomePage ctx={ctx('s1', [item('s1', ['camera'])])} />))
  const press = (label: string) => act(() => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click())
  press('홈 모션 설정')
  click('가벼움')
  press('닫기')
  press('모션 일시 정지')
  expect(last().tier).toBe('still')
  press('모션 재생')
  expect(last().tier).toBe('lite')
  press('지도 크게 보기')
  click('상세 배치')
  act(() => document.querySelectorAll<HTMLButtonElement>('.hx-detail .hx-domains button')[5].click())
  expect(last().domain).toBe('game')
  press('닫기')
  expect(group('scenario type')[5].getAttribute('aria-pressed')).toBe('true')
})
