// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createSocMap, type SocMapEngine } from './SocMap'
import { DUST_COUNT, overlayPlan } from '../lib/socmap'

/** WAAPI stand-in (jsdom has no Element.animate): records state changes only. */
interface Fake { target: Element; options: KeyframeAnimationOptions; state: 'running' | 'paused' | 'cancelled'; currentTime: number; onfinish: (() => void) | null
  pause(): void; play(): void; cancel(): void }
let made: Fake[] = []
let scene: HTMLDivElement, engine: SocMapEngine | null = null
let frames: FrameRequestCallback[] = []

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  made = []; frames = []
  Object.assign(Element.prototype, {
    animate(this: Element, _k: Keyframe[], options: KeyframeAnimationOptions) {
      const a: Fake = { target: this, options, state: 'running', currentTime: 0, onfinish: null,
        pause() { if (a.state !== 'cancelled') a.state = 'paused' }, play() { if (a.state !== 'cancelled') a.state = 'running' }, cancel() { a.state = 'cancelled' } }
      made.push(a)
      return a
    },
  })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  scene = document.createElement('div')
  Object.defineProperties(scene, { clientWidth: { value: 900 }, clientHeight: { value: 520 } })
  vi.spyOn(scene, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 900, height: 520 } as DOMRect)
  document.body.appendChild(scene)
})
afterEach(() => {
  engine?.destroy(); engine = null; scene.remove()
  Reflect.deleteProperty(Element.prototype, 'animate')
  vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers()
})

const camHigh = overlayPlan('camera', 'high')
const on = (sel: string) => made.filter((a) => a.state !== 'cancelled' && a.target.matches(sel))
const finishFades = () => { for (const a of [...made]) if (a.options.fill === 'forwards' && a.state === 'running') a.onfinish?.() }
const runFrames = () => { const due = frames; frames = []; due.forEach((cb) => cb(0)) }

it('high: breathing glows, packets, ripples, rim spark, beam and dust all run on the compositor', () => {
  engine = createSocMap(scene, 'camera', 'high')
  const live = engine.animations()
  expect(live).toHaveLength(camHigh.glows.length + camHigh.comets.length + camHigh.ripples.length + 1 + DUST_COUNT)
  expect(live).toHaveLength(65)
  expect(live.every((a) => (a as unknown as Fake).state === 'running')).toBe(true)
  expect(on('.sm-in')).toHaveLength(1) // the 1.4 s rise-in
  expect(on('.sm-beam')).toHaveLength(1)
})

it('still at mount is a poster: packets, ripples and motes placed but paused; no breathing, beam or rise-in', () => {
  engine = createSocMap(scene, 'camera', 'still')
  const live = engine.animations() as unknown as Fake[]
  expect(live).toHaveLength(camHigh.comets.length + camHigh.ripples.length + DUST_COUNT)
  expect(live.every((a) => a.state === 'paused')).toBe(true)
  expect(on('.sm-glow')).toHaveLength(0)
  expect([...scene.querySelectorAll<HTMLElement>('.sm-glow')].every((g) => g.style.opacity === '0.58')).toBe(true)
  expect(on('.sm-in')).toHaveLength(0)
  expect(scene.querySelector('.sm-beam')).toBeNull()
  expect(on('.sm-rip').every((a) => a.currentTime > 0)).toBe(true) // a visible ring, not the empty first frame
})

it('going still freezes the same animations where they are, and high resumes them (no rebuild, no jump)', () => {
  engine = createSocMap(scene, 'camera', 'high')
  const before = engine.animations(), count = made.length
  engine.setTier('still')
  expect(before.every((a) => (a as unknown as Fake).state === 'paused')).toBe(true)
  expect(made).toHaveLength(count)
  engine.setTier('high')
  expect(engine.animations()).toEqual(before)
  expect(before.every((a) => (a as unknown as Fake).state === 'running')).toBe(true)
})

it('high → lite crossfades to fewer packets and fades the dust out', () => {
  engine = createSocMap(scene, 'camera', 'high')
  const old = engine.animations()
  engine.setTier('lite')
  expect(scene.querySelectorAll('.sm-ov')).toHaveLength(2) // old one fading out
  finishFades()
  expect(scene.querySelectorAll('.sm-ov')).toHaveLength(1)
  expect(old.every((a) => (a as unknown as Fake).state === 'cancelled' || (a as unknown as Fake).target.matches('.sm-mote'))).toBe(true)
  expect(engine.animations()).toHaveLength(overlayPlan('camera', 'lite').comets.length)
  expect(on('.sm-mote').every((a) => a.state === 'paused')).toBe(true)
  expect(on('.sm-glow')).toHaveLength(0) // lite glows are static
})

it('a type switch rises the new die in and fades the old one out, then removes it', () => {
  engine = createSocMap(scene, 'camera', 'high')
  engine.setDomain('video')
  expect(scene.querySelectorAll('.sm-fit')).toHaveLength(2)
  finishFades()
  expect(scene.querySelectorAll('.sm-fit')).toHaveLength(1)
  expect(scene.querySelector('.sm-svg')?.textContent).toContain('VIDEO PIPELINE')
  expect(engine.animations()).toHaveLength(overlayPlan('video', 'high').glows.length + overlayPlan('video', 'high').comets.length
    + overlayPlan('video', 'high').ripples.length + 1 + DUST_COUNT)
})

it('hover shows the block role card and focus ring; the die leans toward the pointer only on high', () => {
  engine = createSocMap(scene, 'camera', 'high')
  const blk = scene.querySelector('g.sm-blk[data-id="mtnr"]')!
  blk.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 700, clientY: 100 }))
  runFrames()
  const card = scene.querySelector('.sm-hover')!
  expect(card.classList.contains('on')).toBe(true)
  expect(card.textContent).toContain('TEMPORAL')
  expect(card.textContent).toContain('Camera pipeline 7번째')
  expect(card.textContent).toContain('← SYSTEM CACHE')
  expect(scene.querySelector('.sm-focus')?.classList.contains('on')).toBe(true)
  // pointer at (700, 100) of 900 × 520 → ±2.5° toward it from rotateX(30) rotateZ(-6)
  expect(scene.querySelector<HTMLElement>('.sm-tilt')?.style.transform).toBe('perspective(2200px) rotateX(28.46deg) rotateZ(-4.61deg)')
  scene.dispatchEvent(new MouseEvent('pointerleave'))
  vi.advanceTimersByTime(150)
  expect(card.classList.contains('on')).toBe(false)
  engine.setTier('lite')
  finishFades()
  expect(scene.querySelector<HTMLElement>('.sm-tilt')?.style.transform).toBe('')
  scene.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 10, clientY: 10 }))
  runFrames()
  expect(scene.querySelector<HTMLElement>('.sm-tilt')?.style.transform).toBe('')
})

it('destroy cancels every animation and empties the scene', () => {
  engine = createSocMap(scene, 'camera', 'high')
  engine.setDomain('game')
  engine.destroy(); engine = null
  expect(made.filter((a) => a.state !== 'cancelled' && !a.target.matches('.sm-in'))).toHaveLength(0)
  expect(scene.childElementCount).toBe(0)
})
