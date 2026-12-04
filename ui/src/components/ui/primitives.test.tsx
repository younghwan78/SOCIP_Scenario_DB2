// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { Badge } from './Badge'
import { CopyButton, copyText } from './CopyButton'
import { Dialog } from './Dialog'
import { Kpi } from './Kpi'
import { Segmented } from './Segmented'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const cleanups: (() => void)[] = []
afterEach(() => { cleanups.splice(0).forEach((f) => f()); vi.restoreAllMocks() })
function render(node: React.ReactElement) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(node))
  cleanups.push(() => { act(() => root.unmount()); host.remove() })
  return host
}
const key = (el: Element, k: string, shift = false) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true })) })

it('Badge: tone class, reason through a Hint button (not title=)', () => {
  const host = render(<><Badge tone="bad">fail</Badge><Badge tone="warn" hint="가정값입니다">가정값</Badge></>)
  expect(host.querySelector('.badge.tone-bad')?.textContent).toBe('fail')
  expect(host.querySelector('[title]')).toBeNull()
  expect(host.querySelector('button.hint-trigger')?.getAttribute('aria-label')).toBe('가정값: 설명')
})

it('Kpi: value, unit, note, bad colour class; empty unit / note leave no element', () => {
  const host = render(<><Kpi label="Power" value="1,234" unit="mW" note="CPU 410" bad /><Kpi label="x" value="1" /></>)
  const [a, b] = host.querySelectorAll('.tb-kpi')
  expect(a.querySelector('.ui-kpi-value.bad')?.textContent).toBe('1,234')
  expect(a.textContent).toContain('mW')
  expect(b.querySelectorAll('.t-caption')).toHaveLength(1)
})

it('Segmented: pressed state announced, disabled option and the current one do not fire', () => {
  const onChange = vi.fn()
  const host = render(<Segmented label="상세도" value="a" onChange={onChange} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C', disabled: true }]} />)
  const [a, b, c] = host.querySelectorAll('button')
  expect(host.querySelector('[role=group]')?.getAttribute('aria-label')).toBe('상세도')
  expect([a, b].map((x) => x.getAttribute('aria-pressed'))).toEqual(['true', 'false'])
  act(() => { a.click(); c.click(); b.click() })
  expect(onChange.mock.calls).toEqual([['b']])
})

it('Dialog: focus moves in, Tab wraps, Escape closes and focus returns to the opener', () => {
  function Demo() {
    const [open, setOpen] = useState(false)
    return <><button id="opener" onClick={() => setOpen(true)}>open</button>
      <Dialog open={open} onClose={() => setOpen(false)} title="제목"><input aria-label="first" /><button>last</button></Dialog></>
  }
  const host = render(<Demo />)
  const opener = host.querySelector<HTMLButtonElement>('#opener')!
  opener.focus()
  act(() => opener.click())
  const dlg = document.querySelector('[role=dialog]')!
  expect(dlg.getAttribute('aria-modal')).toBe('true')
  expect(document.getElementById(dlg.getAttribute('aria-labelledby')!)?.textContent).toBe('제목')
  expect(document.activeElement?.getAttribute('aria-label')).toBe('first')
  const last = [...dlg.querySelectorAll('button')].find((b) => b.textContent === 'last')!
  last.focus(); key(last, 'Tab')
  expect(document.activeElement?.getAttribute('aria-label')).toBe('닫기') // wrapped to the first focusable (close)
  key(document.activeElement!, 'Tab', true)
  expect(document.activeElement).toBe(last)
  key(last, 'Escape')
  expect(document.querySelector('[role=dialog]')).toBeNull()
  expect(document.activeElement).toBe(opener)
})

it('CopyButton: copies (async clipboard or textarea fallback) and announces the result', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  const host = render(<CopyButton text={() => 'a\tb'} label="표 복사" />)
  await act(async () => { host.querySelector('button')!.click() })
  expect(writeText).toHaveBeenCalledWith('a\tb')
  expect(host.querySelector('[role=status]')?.textContent).toBe('클립보드에 복사했습니다')
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
  Object.assign(document, { execCommand: vi.fn().mockReturnValue(true) })
  expect(await copyText('x')).toBe(true)
  expect(document.querySelector('textarea')).toBeNull()
})
