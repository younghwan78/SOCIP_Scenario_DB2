// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { ExperimentWorkspaceBar, activeTabHref, draftNote, experimentTab, experimentTabHref, isExperimentPage } from './ExperimentWorkspace'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

it('keeps only the context keys in the tab links and remembers the tab the nav item opens', () => {
  expect(experimentTabHref('explore', { project: 'p', scenario: 's', variant: 'v', experiment: undefined })).toBe('#/explore?project=p&scenario=s&variant=v')
  expect(isExperimentPage('cpu')).toBe(true)
  expect(isExperimentPage('timing')).toBe(false)
  expect(experimentTab('timing')).toBe('whatif') // nothing used yet
  expect(experimentTab('explore')).toBe('explore')
  expect(experimentTab('reports')).toBe('explore') // the last one used
})

it('shows the three pages as links with the current one marked, the active question and the selection', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<ExperimentWorkspaceBar page="explore" project="p" scenario="s" variant="cam-v" />))
  expect(host.querySelector('[role=tab], [role=tablist]')).toBeNull()
  const tabs = [...host.querySelectorAll('nav a')]
  expect(tabs.map((t) => [t.textContent, t.getAttribute('aria-current'), t.getAttribute('href')])).toEqual([
    ['한 조건 바꿔보기 · What-if', null, '#/whatif?project=p&scenario=s&variant=cam-v'],
    ['범위 탐색 · 조합 탐색', 'page', '#/explore?project=p&scenario=s&variant=cam-v'],
    ['CPU 배치 · CPU what-if', null, '#/cpu?project=p&scenario=s&variant=cam-v'],
  ])
  // one line: the active tab's question opens from ⓘ and is each tab's tooltip
  expect(host.textContent).not.toContain('SW · 압축 · DVFS 조합 중')
  expect(tabs[1].getAttribute('title')).toContain('SW · 압축 · DVFS 조합 중 spec을 만족하는 최저 power')
  await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="범위 탐색 — 이 탭이 답하는 질문"]')!.click())
  expect(host.querySelector('[role="dialog"]')?.textContent).toContain('SW · 압축 · DVFS 조합 중 spec을 만족하는 최저 power')
  expect(host.textContent).not.toContain('레버 축')
  expect(host.textContent).toContain('현재 선택: cam-v')
  await act(async () => root.render(<ExperimentWorkspaceBar page="whatif" project="p" scenario="s" variant="cam-v" />))
  expect(host.textContent).toContain('기준: cam-v')
  act(() => root.unmount())
})

it('keeps the current URL on the active tab, so an open exploration run is not dropped', () => {
  const keep = { project: 'p', scenario: 's', variant: 'v' }
  window.location.hash = '#/explore?project=p&run=r1&cfg=c'
  expect(activeTabHref('explore', keep)).toBe('#/explore?project=p&run=r1&cfg=c')
  window.location.hash = '#/explorer'
  expect(activeTabHref('explore', keep)).toBe('#/explore?project=p&scenario=s&variant=v')
  window.location.hash = ''
})

it('names the What-if draft basis as the draft on the other tabs, not as their calculation basis', () => {
  const ctx = { basis_label: 'model A', changes: [{}], candidates: [] }
  expect(draftNote('whatif', ctx)).toBe(' · 모델 기준 model A · 진행 중인 조건 1개 · 후보 0개')
  expect(draftNote('explore', ctx)).toBe(' · What-if 초안 (모델 기준 model A, 조건 1개 · 후보 0개) — 이 탭의 계산 기준은 아래 설정')
  expect(draftNote('cpu', { basis_label: 'model A', changes: [], candidates: [] })).toBe('')
  expect(draftNote('whatif', null)).toBe('')
})
