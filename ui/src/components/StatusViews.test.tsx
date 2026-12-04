// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { Busy, EmptyState, Skeleton, StaleView, useKept } from './StatusViews'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
afterEach(() => { vi.useRealTimers() })

function render(node: React.ReactElement) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(node))
  return { host, rerender: (n: React.ReactElement) => act(() => root.render(n)), done: () => { act(() => root.unmount()); host.remove() } }
}

it('names what is computed and for which subject; the elapsed time sits outside the live region', () => {
  vi.useFakeTimers()
  const { host, done } = render(<Busy label="Timing Budget 계산 중" subject="cam-rec-r1-uhd30-vdis" skeleton="cards" />)
  const status = host.querySelector('[role=status]')!
  expect(status.textContent).toBe('Timing Budget 계산 중 · cam-rec-r1-uhd30-vdis')
  expect(host.querySelector('.busy-time')).toBeNull() // a quick answer does not flash a number
  act(() => { vi.advanceTimersByTime(1200) })
  const time = host.querySelector('.busy-time')!
  expect(time.getAttribute('aria-hidden')).toBe('true')
  expect(time.textContent).toMatch(/1\.2 s$/)
  expect(status.textContent).toBe('Timing Budget 계산 중 · cam-rec-r1-uhd30-vdis') // the tick is not re-announced
  expect(host.querySelectorAll('[data-testid=skeleton] > span')).toHaveLength(3)
  done()
})

it('holds the expected space with static bars that assistive technology skips', () => {
  const { host, done } = render(<><Skeleton kind="table" /><Skeleton kind="lines" rows={2} /></>)
  const [table, lines] = [...host.querySelectorAll('[data-testid=skeleton]')]
  expect(table.className).toBe('skel skel-table')
  expect(table.children).toHaveLength(7)
  expect(lines.children).toHaveLength(2)
  expect([table, lines].map((s) => s.getAttribute('aria-hidden'))).toEqual(['true', 'true'])
  done()
})

it('says why a view is empty and what to do next', () => {
  const { host, done } = render(<EmptyState title="이 측정에는 rail 단위 실측이 없습니다" reason="Power CSV에 rail 열이 없습니다."
    action={<a href="#/library?tab=dvfs">보기</a>} />)
  expect(host.querySelector('.empty-state > b')!.textContent).toBe('이 측정에는 rail 단위 실측이 없습니다')
  expect(host.querySelector('.empty-state > p')!.textContent).toBe('Power CSV에 rail 열이 없습니다.')
  expect(host.querySelector('.empty-action a')!.getAttribute('href')).toBe('#/library?tab=dvfs')
  done()
})

function Kept({ data, loading }: { data?: string; loading: boolean }) {
  const k = useKept(data, loading)
  return k.value === undefined ? <i>none</i> : <StaleView stale={k.stale}><b>{k.value}</b></StaleView>
}

it('keeps the last result dimmed and inert while a changed condition recomputes, and drops it after an error', () => {
  const { host, rerender, done } = render(<Kept loading={true} />)
  const view = () => host.querySelector('.stale-view') as (HTMLDivElement & { inert?: boolean }) | null
  expect(host.textContent).toBe('none') // first load: nothing to keep
  rerender(<Kept data="A" loading={false} />)
  expect([view()!.className, view()!.inert, view()!.getAttribute('aria-busy')]).toEqual(['stale-view', false, null])
  rerender(<Kept loading={true} />) // a changed condition: the loader hides the old data while it reloads
  expect(host.textContent).toBe('A')
  expect([view()!.className, view()!.inert, view()!.getAttribute('aria-busy')]).toEqual(['stale-view is-stale', true, 'true'])
  rerender(<Kept data="B" loading={false} />)
  expect([host.textContent, view()!.inert]).toEqual(['B', false])
  rerender(<Kept loading={true} />)
  rerender(<Kept loading={false} />) // the recompute failed: the old result is not passed off as the answer
  expect(host.textContent).toBe('none')
  done()
})
