// Home title animation: motion tiers and the governor that picks one.
// The decision rules are pure functions (unit-tested); useMotion wires them to the browser.
import { useCallback, useEffect, useState, type RefObject } from 'react'
import { usePref } from '../components/Layout'
import { num } from './format'

/** What the viewer chose (stored as `sdb.home.motion`). */
export type MotionPref = 'auto' | 'high' | 'lite' | 'off'
/** What the animation runs at. */
export type MotionTier = 'high' | 'lite' | 'still'
export type PauseReason = 'hidden' | 'offscreen' | 'idle'

export const MOTION_PREFS: readonly MotionPref[] = ['auto', 'high', 'lite', 'off']
export const MOTION_PREF_LABEL: Record<MotionPref, string> = { auto: '자동', high: '높음', lite: '가벼움', off: '끔' }
export const MOTION_PREF_HINT: Record<MotionPref, string> = {
  auto: '이 PC에서 화면 갱신 간격을 재서 높음 · 가벼움 · 정지 중 고름 (다시 누르면 다시 측정)',
  high: '60 fps · 전체 효과',
  lite: '30 fps · 낮은 해상도 · 입자 ½ — 원격 접속(VDI) · 느린 PC용',
  off: '움직이지 않는 한 장의 그림',
}
export const MOTION_TIER_LABEL: Record<MotionTier, string> = { high: '높음', lite: '가벼움', still: '정지' }

/**
 * Probe / pause timings (ms) and rAF-interval p90 thresholds (ms).
 * Set on a dev PC; adjust after measuring on in-house PCs.
 */
export const MOTION = {
  settleMs: 600, // let the first render and data fetches finish before measuring
  probeMs: 1800, // first measurement, animation at high
  confirmMs: 2200, // second measurement, animation at lite
  idleMs: 20_000, // no pointer / key / wheel / touch input → pause
  highMaxP90: 22,
  liteMaxP90: 40,
  liteKeepP90: 45,
  minSamples: 5, // a slow PC (10 fps) still gives ~18 frames in a window: few frames are a result, not a reason to guess
  stallMs: 250, // a gap above this is a stall (background throttling, a long task, debugger), not a slow frame
  maxStall: 0.5, // more of the window than this in stalls → it says nothing about drawing speed: measure again
} as const

/** `stall` is the share of the window spent in stalls. */
export interface FrameStats { n: number; p90: number; p95: number; fps: number; stall: number }
export interface Decision { tier: MotionTier; why: string }

/** rAF interval statistics over a window of `windowMs` that lost `stallMs` to stalls; null below 2 samples. */
export function frameStats(intervals: readonly number[], stallMs = 0, windowMs = 0): FrameStats | null {
  const n = intervals.length
  if (n < 2) return null
  const a = [...intervals].sort((x, y) => x - y)
  const q = (p: number) => a[Math.min(n - 1, Math.round(p * (n - 1)))]
  const mean = a.reduce((s, v) => s + v, 0) / n
  return { n, p90: q(0.9), p95: q(0.95), fps: 1000 / mean, stall: windowMs > 0 ? Math.min(1, stallMs / windowMs) : 0 }
}

/** Whether a window measured drawing speed (enough frames, not mostly stalls). */
export function usable(stats: FrameStats | null): stats is FrameStats {
  return !!stats && stats.n >= MOTION.minSamples && stats.stall <= MOTION.maxStall
}

/** First probe (animation at high): p90 ≤ 22 ms → high, ≤ 40 → lite, else still. null = nothing usable, measure again. */
export function decideTier(stats: FrameStats | null, reduced: boolean): Decision | null {
  if (reduced) return { tier: 'still', why: 'Windows 애니메이션 끔 (prefers-reduced-motion)' }
  if (!usable(stats)) return null
  const p = `p90 ${num(stats.p90, 1)} ms`
  if (stats.p90 <= MOTION.highMaxP90) return { tier: 'high', why: `${p} ≤ ${MOTION.highMaxP90} → 높음` }
  if (stats.p90 <= MOTION.liteMaxP90) return { tier: 'lite', why: `${p} ≤ ${MOTION.liteMaxP90} → 가벼움` }
  return { tier: 'still', why: `${p} > ${MOTION.liteMaxP90} → 정지` }
}

/** Second probe (animation at lite): still too slow (p90 > 45 ms) → still, else keep the first decision. */
export function confirmLite(stats: FrameStats | null, first: Decision): Decision {
  if (usable(stats) && stats.p90 > MOTION.liteKeepP90) {
    return { tier: 'still', why: `가벼움에서도 p90 ${num(stats.p90, 1)} ms > ${MOTION.liteKeepP90} → 정지` }
  }
  return first
}

const PAUSE_WHY: Record<PauseReason, string> = { hidden: '탭이 가려짐', offscreen: '화면 밖', idle: `입력 없음 ${MOTION.idleMs / 1000} s — 움직이면 재생` }

/**
 * The tier the animation runs at.
 * 끔 and pauses (hidden tab, off-screen, idle) → still. A fixed 높음 / 가벼움 is the viewer's explicit
 * choice and wins over the OS reduced-motion setting (VDI policies often force it on); 자동 respects it.
 * `auto` is the probe result, null while the first probe runs (at high).
 */
export function resolveTier(pref: MotionPref, reduced: boolean, auto: Decision | null, pause: PauseReason | null): Decision {
  if (pref === 'off') return { tier: 'still', why: '사용자 끔' }
  if (pause) return { tier: 'still', why: PAUSE_WHY[pause] }
  if (pref !== 'auto') return { tier: pref, why: '사용자 고정' }
  if (reduced) return { tier: 'still', why: 'Windows 애니메이션 끔 (prefers-reduced-motion)' }
  return auto ?? { tier: 'high', why: `측정 중 (높음으로 ${MOTION.probeMs / 1000} s)` }
}

export function isMotionPref(v: unknown): v is MotionPref {
  return typeof v === 'string' && (MOTION_PREFS as readonly string[]).includes(v)
}

/** Collect rAF intervals for `ms` after `settleMs`; stalls are counted apart. Returns a cancel function. */
export function sampleFrames(settleMs: number, ms: number, done: (s: FrameStats | null) => void): () => void {
  const iv: number[] = []
  let raf = 0, last = 0, stall = 0
  const loop = (t: number) => {
    raf = requestAnimationFrame(loop)
    if (last) { const d = t - last; if (d >= MOTION.stallMs || document.hidden) stall += Math.max(0, d); else if (d > 0) iv.push(d) }
    last = t
  }
  let timer = setTimeout(() => {
    raf = requestAnimationFrame(loop)
    timer = setTimeout(() => { cancelAnimationFrame(raf); raf = 0; done(frameStats(iv, stall, ms)) }, ms)
  }, settleMs)
  return () => { clearTimeout(timer); cancelAnimationFrame(raf) }
}

// pending.retry: windows so far that said nothing (a throttled or busy page); the next one measures again
type Probe = { phase: 'pending'; retry: number } | { phase: 'confirm'; first: Decision } | { phase: 'done'; decision: Decision }

// One 자동 measurement per page load: Home remounts and route changes reuse it; choosing 자동 again re-measures.
let sessionDecision: Decision | null = null
/** Forget the 자동 measurement (tests). */
export function resetMotionDecision(): void { sessionDecision = null }

export interface Motion extends Decision {
  pref: MotionPref
  setPref: (p: MotionPref) => void
}

/** Motion governor for the Home hero. `target` is the animated area (paused while < 20 % of it is on screen). */
export function useMotion(target: RefObject<Element | null>): Motion {
  const [stored, setStored] = usePref<MotionPref>('home.motion', 'auto')
  const pref = isMotionPref(stored) ? stored : 'auto'
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const hidden = useDocumentHidden()
  const offscreen = useOffscreen(target)
  const idle = useIdle(MOTION.idleMs)
  const [probe, setProbe] = useState<Probe>(() => (sessionDecision ? { phase: 'done', decision: sessionDecision } : { phase: 'pending', retry: 0 }))
  const pause: PauseReason | null = hidden ? 'hidden' : offscreen ? 'offscreen' : idle ? 'idle' : null

  const setPref = useCallback((p: MotionPref) => {
    if (p === 'auto') { sessionDecision = null; setProbe({ phase: 'pending', retry: 0 }) }
    setStored(p)
  }, [setStored])

  // Measure only while the animation actually runs; an interrupted probe restarts when it runs again.
  const measuring = pref === 'auto' && !reduced && !pause && probe.phase !== 'done'
  useEffect(() => {
    if (!measuring) return
    if (probe.phase === 'pending') {
      const retry = probe.retry
      return sampleFrames(MOTION.settleMs, MOTION.probeMs, (s) => {
        const first = decideTier(s, false)
        if (!first) setProbe({ phase: 'pending', retry: retry + 1 })
        else if (first.tier === 'lite') setProbe({ phase: 'confirm', first })
        else { sessionDecision = first; setProbe({ phase: 'done', decision: first }) }
      })
    }
    if (probe.phase === 'confirm') {
      const first = probe.first
      return sampleFrames(MOTION.settleMs, MOTION.confirmMs, (s) => {
        const decision = confirmLite(s, first)
        sessionDecision = decision
        setProbe({ phase: 'done', decision })
      })
    }
  }, [measuring, probe])

  const auto = probe.phase === 'done' ? probe.decision
    : probe.phase === 'confirm' ? { tier: 'lite' as const, why: `${probe.first.why} (확인 중)` }
      : probe.retry ? { tier: 'high' as const, why: '다시 측정 중 — 화면 갱신이 멈춰 있었음' } : null
  return { ...resolveTier(pref, reduced, auto, pause), pref, setPref }
}

export function useMediaQuery(query: string): boolean {
  const [on, setOn] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches)
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const mq = matchMedia(query)
    const sync = () => setOn(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [query])
  return on
}

function useDocumentHidden(): boolean {
  const [hidden, setHidden] = useState(() => document.hidden)
  useEffect(() => {
    const sync = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])
  return hidden
}

function useOffscreen(target: RefObject<Element | null>): boolean {
  const [off, setOff] = useState(false)
  useEffect(() => {
    const el = target.current
    if (!el || typeof IntersectionObserver !== 'function') return
    // isIntersecting alone stays true below the threshold (no callback fires between 0.2 and 0).
    const io = new IntersectionObserver(([e]) => setOff(!(e.isIntersecting && e.intersectionRatio >= 0.2)), { threshold: [0, 0.2] })
    io.observe(el)
    return () => io.disconnect()
  }, [target])
  return off
}

const ACTIVITY = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'] as const

function useIdle(ms: number): boolean {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    let timer = 0, lastBump = -Infinity, isIdle = false
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => { isIdle = true; setIdle(true) }, ms) }
    const bump = () => {
      const now = performance.now()
      if (!isIdle && now - lastBump < 400) return // pointermove fires per frame: re-arm at most every 0.4 s
      lastBump = now
      if (isIdle) { isIdle = false; setIdle(false) }
      arm()
    }
    arm()
    for (const ev of ACTIVITY) window.addEventListener(ev, bump, { passive: true })
    return () => { clearTimeout(timer); for (const ev of ACTIVITY) window.removeEventListener(ev, bump) }
  }, [ms])
  return idle
}
