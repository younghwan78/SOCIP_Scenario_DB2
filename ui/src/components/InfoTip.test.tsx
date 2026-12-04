// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import { InfoTip, popoverStyle } from './InfoTip'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const host = document.createElement('div')
document.body.appendChild(host)
let root = createRoot(host)
afterEach(() => { act(() => root.unmount()); root = createRoot(host) })

const trigger = () => host.querySelector<HTMLButtonElement>('button[aria-label="Lens 설명"]')!
const dialog = () => document.querySelector('[role="dialog"][aria-label="Lens 설명"]')
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) }) // the outside-click listener is armed after a tick

it('opens the explanation from ⓘ and closes it from the trigger, ✕, Esc, an outside click or a scroll', async () => {
  await act(async () => root.render(<div><InfoTip label="Lens 설명">노드: +frame 기준 시작</InfoTip><span className="outside">x</span></div>))
  expect(host.textContent).not.toContain('노드: +frame') // not on the page until asked
  expect(trigger().getAttribute('aria-expanded')).toBe('false')
  await act(async () => trigger().click())
  expect(dialog()?.textContent).toContain('노드: +frame 기준 시작')
  expect(trigger().getAttribute('aria-expanded')).toBe('true')
  expect(trigger().getAttribute('aria-controls')).toBe(dialog()!.id)
  await act(async () => trigger().click()) // the trigger toggles
  expect(dialog()).toBeNull()

  await act(async () => trigger().click())
  await act(async () => dialog()!.querySelector<HTMLButtonElement>('button[aria-label="닫기"]')!.click())
  expect(dialog()).toBeNull()

  await act(async () => trigger().click())
  await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
  expect(dialog()).toBeNull()
  expect(document.activeElement).toBe(trigger()) // focus back on the trigger

  await act(async () => trigger().click())
  await tick()
  await act(async () => { dialog()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
  expect(dialog()).not.toBeNull() // a click inside keeps it
  await act(async () => { host.querySelector('.outside')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
  expect(dialog()).toBeNull()

  await act(async () => trigger().click())
  await act(async () => { dialog()!.dispatchEvent(new Event('scroll')) }) // scrolling its own text keeps it
  expect(dialog()).not.toBeNull()
  await act(async () => { document.dispatchEvent(new Event('scroll')) }) // the anchor scrolled away
  expect(dialog()).toBeNull()
})

it('places the popover under its anchor and keeps it inside the window', () => {
  const at = (left: number, top: number) => ({ left, top, width: 20, height: 20, right: left + 20, bottom: top + 20, x: left, y: top }) as DOMRect
  // jsdom window: 1024 × 768
  expect(popoverStyle(at(100, 40), 420)).toEqual({ left: 100, top: 66, width: 420, maxHeight: 'calc(100vh - 78px)' })
  expect(popoverStyle(at(1000, 40), 420).left).toBe(1024 - 420 - 8) // pushed back from the right edge
  expect(popoverStyle(at(900, 40), 500, 'end').left).toBe(920 - 500) // right edge on the anchor's (the top-bar chip)
  expect(popoverStyle(at(100, 740), 420).top).toBe(768 - 160) // near the bottom: stays on screen
  expect(popoverStyle(at(100, 40), 2000).width).toBe(1024 - 16)
})
