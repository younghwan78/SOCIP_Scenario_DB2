// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { pressButton, pressRow } from './pressable'
import { CompositionBars, RangeBoxes } from '../components/ArchCharts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
if (typeof ResizeObserver === 'undefined') Object.assign(globalThis, { ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } })

function render(node: React.ReactElement) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(node))
  return { host, done: () => { act(() => root.unmount()); host.remove() } }
}
function key(el: Element, k: string) {
  const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
  act(() => { el.dispatchEvent(ev) })
  return ev
}

it('makes a hand-made row focusable and opens it with Enter or Space, not with keys meant for a control inside', () => {
  const open = vi.fn()
  const { host, done } = render(<table><tbody><tr {...pressRow(open)}><td>cam-a</td><td><button type="button">보기</button></td></tr></tbody></table>)
  const tr = host.querySelector('tr')!
  expect([tr.tabIndex, tr.getAttribute('aria-label')]).toEqual([0, null]) // the cells stay the row's accessible text
  expect(tr.hasAttribute('data-press')).toBe(true) // the focus style hook: other focusable rows and diagram nodes keep theirs
  expect(key(tr, 'Enter').defaultPrevented).toBe(true)
  expect(key(tr, ' ').defaultPrevented).toBe(true) // no page scroll
  key(tr, 'a')
  expect(open).toHaveBeenCalledTimes(2)
  key(host.querySelector('button')!, 'Enter')
  expect(open).toHaveBeenCalledTimes(2)
  done()
})

it('gives a chart row a button role, a name and its pressed state', () => {
  const pick = vi.fn()
  const { host, done } = render(<svg role="group"><g {...pressButton(pick, 'cam-a 선택', true)}><rect /></g></svg>)
  const g = host.querySelector('g')!
  expect(['role', 'aria-label', 'aria-pressed', 'tabindex'].map((a) => g.getAttribute(a))).toEqual(['button', 'cam-a 선택', 'true', '0'])
  key(g, 'Enter')
  expect(pick).toHaveBeenCalledTimes(1)
  done()
})

it('lets the keyboard pick a variant in the range and composition charts; a chart without a pick stays an image', () => {
  const pick = vi.fn()
  const rows = [{ id: 'v1', label: 'v1', dist: null, ok: true }, { id: 'v2', label: 'v2', dist: null, ok: false }]
  const a = render(<><RangeBoxes rows={rows} unit="mW" onPick={pick} selected="v2" /><CompositionBars rows={[{ id: 'v3', label: 'v3', p: null }]} onPick={pick} /></>)
  const buttons = [...a.host.querySelectorAll('g[role=button]')]
  expect(buttons.map((g) => [g.getAttribute('aria-label'), g.getAttribute('aria-pressed')])).toEqual([['v1 선택', 'false'], ['v2 선택', 'true'], ['v3 선택', 'false']])
  expect([...a.host.querySelectorAll('svg')].filter((s) => s.querySelector('g[role=button]')).map((s) => s.getAttribute('role'))).toEqual(['group', 'group'])
  key(buttons[2], 'Enter')
  expect(pick).toHaveBeenLastCalledWith('v3')
  a.done()
  const b = render(<RangeBoxes rows={rows} unit="mW" />)
  expect([b.host.querySelector('svg')!.getAttribute('role'), b.host.querySelector('g[role=button], g[tabindex]')]).toEqual(['img', null])
  b.done()
})
