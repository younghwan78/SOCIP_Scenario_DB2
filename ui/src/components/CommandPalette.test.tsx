// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('../lib/api', () => ({ api: { variants: vi.fn(async () => ({ items: [{ id: 'uhd30-vdis', tags: ['eis'] }, { id: 'fhd60' }], total: 2 })) } }))
vi.mock('../lib/archExplore', () => ({ archApi: { reports: vi.fn(async () => [{ id: 'rpt-1', title: 'E2600 camera 검토', status: 'final', generated_at: '2026-12-01T00:00:00Z', project_ref: 'p' }]) } }))
vi.mock('../lib/library', () => ({ libraryApi: { ips: vi.fn(async () => ({ items: [{ id: 'ip-isp-v1', category: 'camera' }] })) } }))

import { CommandPalette, type PaletteProps } from './CommandPalette'
import { ShortcutHelp, SHORTCUTS } from './ShortcutHelp'
import { readViews } from '../lib/views'
import type { CatalogItem } from '../lib/api'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const cleanups: (() => void)[] = []
beforeEach(() => { window.location.hash = '#/timing?variant=uhd30-vdis&scenario=cam' })
afterEach(() => { cleanups.splice(0).forEach((f) => f()); localStorage.clear(); vi.clearAllMocks() })

async function render(node: React.ReactElement) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => { root.render(node) })
  await act(async () => { await Promise.resolve() })
  cleanups.push(() => { act(() => root.unmount()); host.remove() })
}
const catalog = [{ scenario_id: 'cam', scenario_name: 'Camera recording', project_id: 'p', variant_count: 2, category: ['camera'], domain: ['mm'] }] as unknown as CatalogItem[]
function props(over: Partial<PaletteProps> = {}): PaletteProps {
  return { open: true, onClose: vi.fn(), pages: [{ page: 'timing', label: 'Timing Budget', keywords: 'dvfs clock' }, { page: 'library', label: 'Library', keywords: 'ip glossary' }],
    link: (p) => `#/${p}`, variantHash: (s, v) => `#/timing?scenario=${s}&variant=${v}`, catalog, scenario: 'cam', variant: 'uhd30-vdis', currentLabel: 'Timing Budget · uhd30-vdis',
    onPicker: vi.fn(), onCompareAdd: vi.fn(), onToggleSidebar: vi.fn(), onHelp: vi.fn(), ...over }
}
const input = () => document.querySelector<HTMLInputElement>('.cmdk-input')!
const options = () => [...document.querySelectorAll('[role="option"]')].map((o) => o.querySelector('.cmdk-label')!.textContent).filter((t) => !t!.startsWith('지금 보기를'))
async function type(text: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    set.call(input(), text); input().dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const key = (k: string, init: KeyboardEventInit = {}) => act(() => { input().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init })) })

it('shows actions and screens when empty, focuses the combobox and points at the active option', async () => {
  await render(<CommandPalette {...props()} />)
  expect(document.activeElement).toBe(input())
  expect(input().getAttribute('role')).toBe('combobox')
  expect(options()).toContain('Timing Budget')
  expect(options()).not.toContain('uhd30-vdis') // variants only when typing
  expect(input().getAttribute('aria-activedescendant')).toBe('cmdk-0')
  await key('ArrowDown')
  expect(input().getAttribute('aria-activedescendant')).toBe('cmdk-1')
  expect(document.getElementById('cmdk-1')!.getAttribute('aria-selected')).toBe('true')
})

it('finds variants, scenarios, reports and IPs by typed words and opens one with Enter', async () => {
  const p = props()
  await render(<CommandPalette {...p} />)
  await type('fhd60')
  expect(options()).toEqual(['fhd60'])
  await key('Enter')
  expect(window.location.hash).toBe('#/timing?scenario=cam&variant=fhd60')
  expect(p.onClose).toHaveBeenCalled()
  await type('isp')
  expect(options()).toEqual(['ip-isp-v1'])
  await key('Enter')
  expect(window.location.hash).toBe('#/library?tab=ip&sel=ip-isp-v1') // props link() carries no context here
  await type('카메라 검토')
  expect(options()).toEqual([])
  await type('camera 검토')
  expect(options()).toContain('E2600 camera 검토')
})

it('pins with Alt+P and saves the current view under the typed name', async () => {
  await render(<CommandPalette {...props()} />)
  await type('library')
  await key('p', { altKey: true })
  expect(readViews('pinned').map((v) => [v.hash, v.label])).toEqual([['#/library', 'Library']])
  await type('내 uhd 검토')
  const save = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent!.includes('저장'))!
  await act(async () => { save.click() })
  expect(readViews('saved').map((v) => [v.label, v.hash])).toEqual([['내 uhd 검토', '#/timing?scenario=cam&variant=uhd30-vdis']])
  expect(document.querySelector('[role="status"]')!.textContent).toContain('저장')
})

it('runs actions through the callbacks', async () => {
  const p = props()
  await render(<CommandPalette {...p} />)
  await type('비교')
  await key('Enter')
  expect(p.onCompareAdd).toHaveBeenCalled()
  await type('picker')
  await key('Enter')
  expect(p.onPicker).toHaveBeenCalled()
})

it('lists every shortcut in the help dialog', async () => {
  await render(<ShortcutHelp open onClose={() => {}} />)
  const rows = document.querySelectorAll('[role="dialog"] tbody tr')
  expect(rows).toHaveLength(SHORTCUTS.length)
  expect(document.querySelector('[role="dialog"]')!.textContent).toContain('Ctrl+K')
})

it('keeps "save as" after the matches so Enter opens the best match', async () => {
  await render(<CommandPalette {...props()} />)
  await type('timing')
  const labels = [...document.querySelectorAll('[role="option"] .cmdk-label')].map((o) => o.textContent)
  expect(labels[0]).toBe('Timing Budget')
  expect(labels[labels.length - 1]).toBe('지금 보기를 "timing"(으)로 저장')
})

it('says which sources failed instead of looking like "no match"', async () => {
  const { libraryApi } = await import('../lib/library')
  vi.mocked(libraryApi.ips).mockRejectedValueOnce(new Error('503'))
  await render(<CommandPalette {...props()} />)
  expect(document.querySelector('.cmdk-list [role="alert"]')!.textContent).toContain('IP 목록을 불러오지 못해')
})

it('opens a tab inside a screen with the current context kept', async () => {
  await render(<CommandPalette {...props({ link: (p) => `#/${p}?project=p&scenario=cam`, pages: [{ page: 'library', label: 'Library › 용어', keywords: 'glossary', query: 'tab=terms' }] })} />)
  await type('glossary')
  await key('Enter')
  expect(window.location.hash).toBe('#/library?project=p&scenario=cam&tab=terms')
})

it('pageHref keeps the context of link() and sets / removes params on top', async () => {
  const { pageHref } = await import('./CommandPalette')
  const link = (p: string) => `#/${p}?project=p&scenario=cam&variant=v1`
  expect(pageHref(link, 'library', { tab: 'ip', sel: 'ip-isp' })).toBe('#/library?project=p&scenario=cam&variant=v1&tab=ip&sel=ip-isp')
  expect(pageHref(link, 'explorer', { project: 'q', scenario: 'gal', variant: '' })).toBe('#/explorer?project=q&scenario=gal')
  expect(pageHref(link, 'library', 'tab=terms')).toBe('#/library?project=p&scenario=cam&variant=v1&tab=terms')
  expect(pageHref(() => '#/home?', 'home')).toBe('#/home')
})
