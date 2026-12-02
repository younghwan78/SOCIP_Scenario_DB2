// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PipelineTunnel } from './PipelineTunnel'
import { DOMAINS, type Domain } from '../lib/tunnel'
import type { MotionTier } from '../lib/motion'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
let host: HTMLDivElement, root: ReturnType<typeof createRoot>
let calls: [string, unknown[]][] = []
let frameT = 0, nextId = 0
const queue = new Map<number, FrameRequestCallback>()

/** 2D context that records every method call; properties are plain fields. */
function fakeContext() {
  const fields: Record<string, unknown> = {}
  return new Proxy(fields, {
    get: (t, k: string) => (k in t ? t[k] : (...args: unknown[]) => { calls.push([k, args]) }),
    set: (t, k: string, v) => { t[k] = v; return true },
  })
}
const count = (name: string) => calls.filter(([k]) => k === name).length
const canvas = () => host.querySelector('canvas')!
const hudName = () => host.querySelector('.tunnel-hud-n')?.textContent
const render = (domain: Domain, tier: MotionTier) => act(() => root.render(<PipelineTunnel domain={domain} tier={tier} />))
function frames(n: number, dt: number) {
  for (let i = 0; i < n; i++) {
    frameT += dt
    const due = [...queue.values()]
    queue.clear()
    act(() => { for (const cb of due) cb(frameT) })
  }
}

beforeEach(() => {
  calls = []; queue.clear(); frameT = 0
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => fakeContext() as unknown as CanvasRenderingContext2D)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { queue.set(++nextId, cb); return nextId })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { queue.delete(id) })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(performance, 'now').mockImplementation(() => frameT)
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 })
  host = document.createElement('div'); document.body.appendChild(host)
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({ width: 1000, height: 600 } as DOMRect)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); Reflect.deleteProperty(window, 'devicePixelRatio'); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('still: one full-quality frame, no animation loop, HUD names the next stage', () => {
  render('camera', 'still')
  expect(count('clearRect')).toBe(1)
  expect(queue.size).toBe(0)
  expect([canvas().width, canvas().height]).toEqual([1500, 900]) // DPR 2 capped at 1.5
  expect(DOMAINS.camera.map((s) => s.n)).toContain(hudName())
  expect(canvas().getAttribute('aria-label')).toContain('CAPTURE')
})

it('the still picture is the same every time (seeded particles)', () => {
  render('camera', 'still')
  const first = calls
  act(() => root.unmount()); root = createRoot(host); calls = []
  render('camera', 'still')
  expect(calls).toEqual(first)
  expect(count('fillRect')).toBeGreaterThan(50)
})

it('high draws at most 60 fps on a 120 Hz display; lite at 30 fps with a smaller backing store', () => {
  render('camera', 'high')
  calls = []
  frames(120, 1000 / 120)
  expect(count('clearRect')).toBeGreaterThanOrEqual(58)
  expect(count('clearRect')).toBeLessThanOrEqual(61)
  render('camera', 'lite')
  expect([canvas().width, canvas().height]).toEqual([750, 450]) // DPR 1 × 0.75
  calls = []
  frames(120, 1000 / 120)
  expect(count('clearRect')).toBeGreaterThanOrEqual(29)
  expect(count('clearRect')).toBeLessThanOrEqual(31)
})

it('switching to still stops the loop where it is and redraws once at full quality', () => {
  render('camera', 'lite')
  frames(30, 1000 / 60)
  calls = []
  render('camera', 'still')
  expect(queue.size).toBe(0)
  expect(count('clearRect')).toBe(1)
  expect([canvas().width, canvas().height]).toEqual([1500, 900])
  frames(10, 1000 / 60)
  expect(count('clearRect')).toBe(1)
})

it('a hidden tab skips drawing and resumes without a jump', () => {
  render('camera', 'high')
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
  calls = []
  frames(30, 1000 / 60)
  expect(count('clearRect')).toBe(0)
  Reflect.deleteProperty(document, 'hidden')
  frames(3, 1000 / 60)
  expect(count('clearRect')).toBe(3)
})

it('a domain switch rebuilds the tunnel and the HUD follows it', () => {
  render('camera', 'still')
  render('video', 'still')
  expect(DOMAINS.video.map((s) => s.n)).toContain(hudName())
  expect(host.querySelector('.tunnel-hud-k')?.textContent).toBe('다음 stage · Video playback')
})
