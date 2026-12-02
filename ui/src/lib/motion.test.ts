// @vitest-environment jsdom
import { act, createElement, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { confirmLite, decideTier, frameStats, isMotionPref, MOTION, resetMotionDecision, resolveTier, useMotion, type Motion } from './motion'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const stats = (p90: number, n = 100, stall = 0) => ({ n, p90, p95: p90, fps: 1000 / p90, stall })

describe('decision rules', () => {
  it('frameStats: p90 / p95 / fps from rAF intervals and the stalled share of the window; null below 2 samples', () => {
    expect(frameStats([])).toBeNull()
    expect(frameStats([16])).toBeNull()
    const s = frameStats([...Array(90).fill(10), ...Array(10).fill(40)], 450, 1800)!
    expect(s.n).toBe(100)
    expect(s.p90).toBe(10)
    expect(s.p95).toBe(40)
    expect(s.fps).toBeCloseTo(1000 / 13, 6)
    expect(s.stall).toBe(0.25)
  })

  it('decideTier: ≤ 22 ms high, ≤ 40 lite, else still; reduced-motion; unusable windows measure again', () => {
    expect(decideTier(stats(8.3), false)?.tier).toBe('high')
    expect(decideTier(stats(22), false)?.tier).toBe('high')
    expect(decideTier(stats(22.1), false)?.tier).toBe('lite')
    expect(decideTier(stats(40), false)?.tier).toBe('lite')
    expect(decideTier(stats(40.1), false)?.tier).toBe('still')
    expect(decideTier(stats(8.3), true)?.tier).toBe('still')
    expect(decideTier(stats(33.3), false)?.why).toBe('p90 33.3 ms ≤ 40 → 가벼움')
    // a 10 fps PC gives ~18 frames per window: few frames are the answer, not "not enough data"
    expect(decideTier(stats(100, 18), false)?.tier).toBe('still')
    expect(decideTier(null, false)).toBeNull()
    expect(decideTier(stats(16.7, MOTION.minSamples - 1), false)).toBeNull()
    expect(decideTier(stats(16.7, 50, 0.6), false)).toBeNull() // mostly stalls: throttled or blocked, says nothing
  })

  it('confirmLite: still only when lite is measured slower than 45 ms', () => {
    const first = decideTier(stats(33), false)!
    expect(confirmLite(stats(45), first)).toBe(first)
    expect(confirmLite(stats(45.1), first).tier).toBe('still')
    expect(confirmLite(stats(90, 10), first).tier).toBe('still')
    expect(confirmLite(stats(90, MOTION.minSamples - 1), first)).toBe(first)
    expect(confirmLite(stats(90, 50, 0.6), first)).toBe(first)
    expect(confirmLite(null, first)).toBe(first)
  })

  it('resolveTier: 끔 and pauses stop; fixed tiers win over reduced-motion; 자동 follows the probe', () => {
    const lite = { tier: 'lite' as const, why: 'probe' }
    expect(resolveTier('off', false, lite, null).tier).toBe('still')
    expect(resolveTier('high', false, null, 'idle')).toEqual({ tier: 'still', why: '입력 없음 20 s — 움직이면 재생' })
    expect(resolveTier('auto', false, lite, 'hidden').tier).toBe('still')
    expect(resolveTier('lite', true, null, null)).toEqual({ tier: 'lite', why: '사용자 고정' })
    expect(resolveTier('auto', true, lite, null).tier).toBe('still')
    expect(resolveTier('auto', false, lite, null)).toBe(lite)
    expect(resolveTier('auto', false, null, null).tier).toBe('high') // measuring
  })

  it('isMotionPref rejects stored garbage', () => {
    expect(['auto', 'high', 'lite', 'off'].every(isMotionPref)).toBe(true)
    expect(isMotionPref('fast')).toBe(false)
    expect(isMotionPref(true)).toBe(false)
  })
})

describe('useMotion', () => {
  let host: HTMLDivElement, root: ReturnType<typeof createRoot>, state: Motion
  let reduced = false, hidden = false, frameT = 0, nextId = 0
  const queue = new Map<number, FrameRequestCallback>()
  const mq = new Set<() => void>()
  let io: { cb: IntersectionObserverCallback; el?: Element } | null = null

  function Probe() {
    const ref = useRef<HTMLDivElement>(null)
    state = useMotion(ref)
    return createElement('div', { ref })
  }
  /** Run `count` animation frames `dt` ms apart, advancing timers in step. */
  function frames(count: number, dt: number) {
    for (let i = 0; i < count; i++) {
      frameT += dt
      const due = [...queue.values()]
      queue.clear()
      act(() => { for (const cb of due) cb(frameT); vi.advanceTimersByTime(dt) })
    }
  }
  const mount = () => act(() => root.render(createElement(Probe)))
  const settle = () => act(() => { vi.advanceTimersByTime(MOTION.settleMs) })
  const visibility = (h: boolean) => { hidden = h; act(() => { document.dispatchEvent(new Event('visibilitychange')) }) }
  const inView = (ratio: number) => act(() => io!.cb([{ isIntersecting: ratio > 0, intersectionRatio: ratio } as IntersectionObserverEntry], {} as IntersectionObserver))

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    reduced = false; hidden = false; frameT = 1000; queue.clear(); mq.clear(); io = null
    localStorage.clear(); resetMotionDecision()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { queue.set(++nextId, cb); return nextId })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { queue.delete(id) })
    vi.stubGlobal('matchMedia', (media: string) => ({ media, get matches() { return reduced }, addEventListener: (_: string, f: () => void) => mq.add(f), removeEventListener: (_: string, f: () => void) => mq.delete(f) }))
    vi.stubGlobal('IntersectionObserver', class { constructor(cb: IntersectionObserverCallback) { io = { cb } } observe(el: Element) { io!.el = el } disconnect() {} })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount()); host.remove()
    Reflect.deleteProperty(document, 'hidden')
    vi.unstubAllGlobals(); vi.useRealTimers()
  })

  it('자동 measures at high, then settles on the probe result (fast PC → high)', () => {
    mount()
    expect(state).toMatchObject({ pref: 'auto', tier: 'high' })
    expect(state.why).toContain('측정 중')
    settle()
    frames(Math.ceil(MOTION.probeMs / 16.7) + 2, 16.7)
    expect(state).toMatchObject({ tier: 'high', why: 'p90 16.7 ms ≤ 22 → 높음' })
    expect(queue.size).toBe(0) // the probe's rAF loop is gone
  })

  it('slow PC: high → lite, then still when lite is still too slow', () => {
    mount(); settle()
    frames(Math.ceil(MOTION.probeMs / 33) + 2, 33)
    expect(state.tier).toBe('lite')
    expect(state.why).toContain('확인 중')
    settle()
    frames(Math.ceil(MOTION.confirmMs / 50) + 2, 50)
    expect(state.tier).toBe('still')
    expect(state.why).toBe('가벼움에서도 p90 50.0 ms > 45 → 정지')
  })

  it('a 10 fps PC goes still on the first window', () => {
    mount(); settle()
    frames(Math.ceil(MOTION.probeMs / 100) + 2, 100)
    expect(state).toMatchObject({ tier: 'still', why: 'p90 100.0 ms > 40 → 정지' })
  })

  it('a throttled window (1 Hz, page painted elsewhere) measures again instead of guessing', () => {
    mount(); settle()
    frames(3, 1000)
    expect(state).toMatchObject({ tier: 'high', why: '다시 측정 중 — 화면 갱신이 멈춰 있었음' })
    settle()
    frames(Math.ceil(MOTION.probeMs / 16.7) + 2, 16.7)
    expect(state).toMatchObject({ tier: 'high', why: 'p90 16.7 ms ≤ 22 → 높음' })
  })

  it('the decision survives a remount; choosing 자동 again measures again', () => {
    mount(); settle()
    frames(Math.ceil(MOTION.probeMs / 33) + 2, 33); settle()
    frames(Math.ceil(MOTION.confirmMs / 33) + 2, 33)
    expect(state).toMatchObject({ tier: 'lite', why: 'p90 33.0 ms ≤ 40 → 가벼움' })
    act(() => root.unmount()); root = createRoot(host); mount()
    expect(state.tier).toBe('lite')
    act(() => state.setPref('auto'))
    expect(state.tier).toBe('high')
    expect(state.why).toContain('측정 중')
  })

  it('끔 and fixed tiers skip the probe and persist as sdb.home.motion', () => {
    mount()
    act(() => state.setPref('off'))
    expect(state.tier).toBe('still')
    expect(localStorage.getItem('sdb.home.motion')).toBe('"off"')
    settle(); frames(10, 16.7)
    expect(queue.size).toBe(0)
    act(() => state.setPref('lite'))
    expect(state).toMatchObject({ tier: 'lite', why: '사용자 고정' })
  })

  it('reduced-motion stops 자동 but not a fixed choice; garbage in storage reads as 자동', () => {
    localStorage.setItem('sdb.home.motion', '"turbo"')
    reduced = true
    mount()
    expect(state).toMatchObject({ pref: 'auto', tier: 'still' })
    act(() => state.setPref('high'))
    expect(state.tier).toBe('high')
  })

  it('pauses while hidden, off-screen (< 20 %) or idle, and resumes the same tier', () => {
    localStorage.setItem('sdb.home.motion', '"high"')
    mount()
    visibility(true)
    expect(state).toMatchObject({ tier: 'still', why: '탭이 가려짐' })
    visibility(false)
    expect(state.tier).toBe('high')
    inView(0.1)
    expect(state).toMatchObject({ tier: 'still', why: '화면 밖' })
    inView(0.5)
    expect(state.tier).toBe('high')
    act(() => { vi.advanceTimersByTime(MOTION.idleMs - 100) })
    expect(state.tier).toBe('high')
    act(() => { vi.advanceTimersByTime(200) })
    expect(state.tier).toBe('still')
    act(() => { window.dispatchEvent(new Event('pointermove')) })
    expect(state.tier).toBe('high')
  })

  it('an interrupted probe restarts when the animation runs again', () => {
    mount(); settle()
    frames(20, 33)
    visibility(true)
    expect(queue.size).toBe(0)
    visibility(false)
    expect(state.why).toContain('측정 중')
    settle()
    frames(Math.ceil(MOTION.probeMs / 16.7) + 2, 16.7)
    expect(state.tier).toBe('high') // the 33 ms frames before the pause were discarded
  })
})
