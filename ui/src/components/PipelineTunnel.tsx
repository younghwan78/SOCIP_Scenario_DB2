import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { DOMAIN_LABEL, DOMAINS, frameAdvanceMs, type Domain, type Stage } from '../lib/tunnel'
import type { MotionTier } from '../lib/motion'

const COL: Record<Stage['k'], string> = { rt: '#2BB3A3', m2m: '#E6A23C', mem: '#6C8EBF', sw: '#D4A93A', post: '#9C8CE0', out: '#4C8DF6' }
const BAYER = ['#E0584B', '#5BC26B', '#5BC26B', '#4F86E8']
const TAU = Math.PI * 2
const MONO = "ui-monospace, 'IBM Plex Mono', Consolas, monospace"
const SANS = 'system-ui, sans-serif'
const LABEL_PX = [14, 18, 24, 32] // label sizes snap to 4 steps so the glyph cache keeps hitting

/**
 * Drawing budget per tier. high is capped at 60 fps: an ambient title gains nothing from 120/144 Hz redraws.
 * lite: 30 fps, DPR 1, backing store × 0.75, half the particles, no glow strokes.
 */
export const TUNNEL_TIER: Record<MotionTier, { fps: number; scale: number; frac: number; dprMax: number; glow: boolean }> = {
  high: { fps: 60, scale: 1, frac: 1, dprMax: 1.5, glow: true },
  lite: { fps: 30, scale: 0.75, frac: 0.5, dprMax: 1, glow: false },
  still: { fps: 0, scale: 1, frac: 1, dprMax: 1.5, glow: true },
}

/** Deterministic particles: the still picture is the same every time. */
function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface TunnelEngine { setTier(t: MotionTier): void; destroy(): void }

/**
 * Canvas 2D perspective fly-through of a generic multimedia pipeline (no WebGL / no library).
 * The background (colour + vignette) is CSS on the parent, so a frame only clears and strokes.
 * Steady state allocates nothing: particles live in typed arrays and are filled per colour × alpha band.
 * `onNext` reports the index of the next stage ahead when it changes (the HUD is DOM).
 */
export function createTunnel(cv: HTMLCanvasElement, g: CanvasRenderingContext2D, domain: Domain, tier0: MotionTier,
  onNext: (i: number) => void, speed = 0.176): TunnelEngine {
  const ST = DOMAINS[domain]
  const GAP = 460, N = ST.length, LOOP = GAP * N, F = 560, R = 250, VIEW = 3600
  // Same curvature and particle density for every domain: the camera loop (15 stages) is the reference,
  // shorter loops get proportionally fewer path cycles / particles so the flight feels equally fast.
  const REF = GAP * 15
  const K1 = (TAU * Math.max(1, Math.round((2 * LOOP) / REF))) / LOOP, K2 = (TAU * Math.max(1, Math.round((3 * LOOP) / REF))) / LOOP
  const rnd = seeded(7)
  const NP = Math.max(96, Math.round((320 * LOOP) / REF))
  const pz = new Float32Array(NP), pa = new Float32Array(NP), pr = new Float32Array(NP), ps = new Float32Array(NP), pq = new Uint8Array(NP)
  for (let i = 0; i < NP; i++) { pz[i] = rnd() * LOOP; pa[i] = rnd() * TAU; pr[i] = 30 + rnd() * 150; ps[i] = 0.25 + rnd() * 0.35; pq[i] = i % 4 }
  const colors: string[] = [], cidx = new Map<string, number>()
  const addC = (c: string) => { let i = cidx.get(c); if (i === undefined) { i = colors.length; cidx.set(c, i); colors.push(c) } return i }
  BAYER.forEach(addC)
  const stageColor = ST.map((s) => (s.c === 'raw' ? -1 : addC(s.c)))
  const BANDS = [0.3, 0.6, 0.9]
  const bx = colors.map(() => BANDS.map(() => new Float32Array(NP * 3)))
  const bn = colors.map(() => new Int32Array(BANDS.length))
  const RING_LV = 6, ringCol = Array.from({ length: RING_LV }, (_, i) => `rgba(127,214,200,${((0.05 * (i + 1)) / RING_LV).toFixed(4)})`)
  const rX = new Float32Array(32), rY = new Float32Array(32), rR = new Float32Array(32), rL = new Int8Array(32)
  const gd = new Float32Array(N), gi = new Int32Array(N)

  let tier = tier0, T = TUNNEL_TIER[tier0], np = 0
  let W = 0, H = 0, cx = 0, cy = 0, A = 0
  let cam = tier0 === 'still' ? GAP * 1.35 : 0, last = 0, lastDraw = 0, raf = 0, next = -1
  const fade = (d: number) => Math.max(0, Math.min(1, (d - 40) / 260)) * Math.max(0, Math.min(1, (VIEW - d) / 1400))
  const rel = (z: number) => ((((z - cam) % LOOP) + LOOP) % LOOP)

  function drawGate(i: number, d: number, label: boolean, camx: number, camy: number, maxR: number) {
    const st = ST[i], z = cam + d, k = F / d, a = fade(d)
    if (a <= 0.01) return
    const r = R * k
    if (r > maxR) return // nearer than the screen: skip instead of stroking around the whole view
    const X = cx + (A * Math.sin(K1 * z) - camx) * k, Y = cy + (A * 0.5 * Math.sin(K2 * z + 1.3) - camy) * k, col = COL[st.k]
    const glow = T.glow && k < 3
    g.globalAlpha = a; g.strokeStyle = col; g.lineWidth = Math.max(1, 5 * k)
    if (st.k === 'rt' || st.k === 'out') {
      g.beginPath(); g.arc(X, Y, r, 0, TAU); g.stroke()
      if (glow) { g.globalAlpha = a * 0.25; g.lineWidth = Math.max(2, 18 * k); g.stroke() }
      if (st.k === 'out') { g.globalAlpha = a; g.lineWidth = Math.max(1, 3 * k); g.beginPath(); g.arc(X, Y, r * 0.86, 0, TAU); g.stroke() }
    } else if (st.k === 'm2m') {
      const s = r * 0.9
      g.beginPath(); g.rect(X - s, Y - s * 0.72, 2 * s, 1.44 * s); g.stroke()
      if (glow) { g.globalAlpha = a * 0.25; g.lineWidth = Math.max(2, 16 * k); g.stroke() }
    } else if (st.k === 'post') {
      g.beginPath()
      for (let m = 0; m < 6; m++) { const x = X + r * Math.cos(TAU * m / 6 + 0.52), y = Y + r * Math.sin(TAU * m / 6 + 0.52); if (m) g.lineTo(x, y); else g.moveTo(x, y) }
      g.closePath(); g.stroke()
      if (glow) { g.globalAlpha = a * 0.25; g.lineWidth = Math.max(2, 16 * k); g.stroke() }
    } else if (st.k === 'sw') {
      g.setLineDash([12 * k, 10 * k]); g.beginPath(); g.arc(X, Y, r * 0.95, 0, TAU); g.stroke(); g.setLineDash([])
    } else { // memory: 2 layers, no fill once a layer would cover 40 % of the view
      for (let m = 0; m < 2; m++) {
        const dm = d + m * 40
        if (dm > VIEW) continue
        const q = F / dm, zz = cam + dm, w = R * 1.1 * q, h = R * 0.62 * q
        const qx = cx + (A * Math.sin(K1 * zz) - camx) * q, qy = cy + (A * 0.5 * Math.sin(K2 * zz + 1.3) - camy) * q
        if (4 * w * h < W * H * 0.4) { g.globalAlpha = a * (0.2 - m * 0.06); g.fillStyle = col; g.fillRect(qx - w, qy - h, 2 * w, 2 * h) }
        g.globalAlpha = a * 0.7; g.lineWidth = Math.max(1, 2 * q); g.strokeRect(qx - w, qy - h, 2 * w, 2 * h)
      }
    }
    // Labels only on the two nearest gates — far labels pile up at the vanishing point.
    if (label && a > 0.15) {
      const raw = 26 * k * 2.2, fs = raw < 16 ? LABEL_PX[0] : raw < 21 ? LABEL_PX[1] : raw < 28 ? LABEL_PX[2] : LABEL_PX[3]
      g.globalAlpha = a; g.textAlign = 'center'; g.fillStyle = '#F2F6F7'; g.font = `600 ${fs}px ${MONO}`
      const ly = Y - (st.k === 'mem' ? R * 0.62 * k : st.k === 'm2m' ? r * 0.65 : r) - fs * 0.6
      g.fillText(st.n, X, ly)
      if (fs > LABEL_PX[0]) { g.font = `400 ${fs / 2}px ${SANS}`; g.fillStyle = col; g.fillText(st.s, X, ly + fs * 0.62) }
    }
    g.globalAlpha = 1
  }

  function draw() {
    if (!W) return
    g.clearRect(0, 0, W, H)
    const camx = A * Math.sin(K1 * cam), camy = A * 0.5 * Math.sin(K2 * cam + 1.3), maxR = Math.max(W, H) * 1.2
    // tunnel wall: one path
    g.lineWidth = 1; g.strokeStyle = 'rgba(127,214,200,0.07)'; g.beginPath()
    for (let j = 0; j < 14; j++) {
      const ox = 330 * Math.cos(TAU * j / 14), oy = 330 * Math.sin(TAU * j / 14)
      for (let d = VIEW, first = true; d > 30; d -= 180, first = false) {
        const z = cam + d, k = F / d
        const X = cx + (A * Math.sin(K1 * z) + ox - camx) * k, Y = cy + (A * 0.5 * Math.sin(K2 * z + 1.3) + oy - camy) * k
        if (first) g.moveTo(X, Y); else g.lineTo(X, Y)
      }
    }
    g.stroke()
    // rings: positions once, stroked in ≤ 6 alpha groups
    let nr = 0
    for (let d = VIEW - (cam % 160); d > 60 && nr < 32; d -= 160) {
      const a = fade(d)
      if (a <= 0) continue
      const z = cam + d, k = F / d, r = 330 * k
      if (r > maxR) continue
      rX[nr] = cx + (A * Math.sin(K1 * z) - camx) * k; rY[nr] = cy + (A * 0.5 * Math.sin(K2 * z + 1.3) - camy) * k; rR[nr] = r
      rL[nr] = Math.min(RING_LV - 1, Math.floor(a * RING_LV)); nr++
    }
    for (let lv = 0; lv < RING_LV; lv++) {
      let any = false
      g.beginPath()
      for (let m = 0; m < nr; m++) if (rL[m] === lv) { g.moveTo(rX[m] + rR[m], rY[m]); g.arc(rX[m], rY[m], rR[m], 0, TAU); any = true }
      if (any) { g.strokeStyle = ringCol[lv]; g.stroke() }
    }
    // gates far → near (insertion sort into typed arrays)
    let ng = 0
    for (let i = 0; i < N; i++) {
      const d = rel(i * GAP + GAP * 0.55)
      if (d <= 30 || d >= VIEW) continue
      let j = ng++
      while (j > 0 && gd[j - 1] < d) { gd[j] = gd[j - 1]; gi[j] = gi[j - 1]; j-- }
      gd[j] = d; gi[j] = i
    }
    for (let m = 0; m < ng; m++) drawGate(gi[m], gd[m], m >= ng - 2, camx, camy, maxR)
    // particles: bucket by colour × alpha band → one fillStyle / globalAlpha change per bucket
    for (let c = 0; c < colors.length; c++) bn[c].fill(0)
    for (let i = 0; i < np; i++) {
      const d = rel(pz[i])
      if (d <= 30 || d >= VIEW) continue
      const a = fade(d) * 0.9
      if (a < 0.05) continue
      const z = pz[i], k = F / d
      const X = cx + (A * Math.sin(K1 * z) + pr[i] * Math.cos(pa[i]) - camx) * k
      const Y = cy + (A * 0.5 * Math.sin(K2 * z + 1.3) + pr[i] * Math.sin(pa[i]) - camy) * k
      if (X < -10 || Y < -10 || X > W + 10 || Y > H + 10) continue
      const sz = Math.max(1, Math.min(9, 7 * k))
      const sc = stageColor[Math.floor((((z % LOOP) + LOOP) % LOOP) / GAP)], c = sc < 0 ? pq[i] : sc
      const b = a < 0.45 ? 0 : a < 0.75 ? 1 : 2
      const n = bn[c][b]++, arr = bx[c][b]
      arr[n * 3] = X - sz / 2; arr[n * 3 + 1] = Y - sz / 2; arr[n * 3 + 2] = sz
    }
    for (let c = 0; c < colors.length; c++) {
      g.fillStyle = colors[c]
      for (let b = 0; b < BANDS.length; b++) {
        const n = bn[c][b]
        if (!n) continue
        g.globalAlpha = BANDS[b]
        const arr = bx[c][b]
        for (let m = 0; m < n; m++) g.fillRect(arr[m * 3], arr[m * 3 + 1], arr[m * 3 + 2], arr[m * 3 + 2])
      }
    }
    g.globalAlpha = 1
    let ni = -1, nd = Infinity
    for (let i = 0; i < N; i++) { const d = rel(i * GAP + GAP * 0.55); if (d > 40 && d < nd) { nd = d; ni = i } }
    if (ni !== next && ni >= 0) { next = ni; onNext(ni) }
  }

  function resize() {
    // Measure the container, not the canvas: if the stylesheet is missing the canvas would
    // otherwise size itself from its own backing store and grow without bound.
    const r = (cv.parentElement ?? cv).getBoundingClientRect()
    W = Math.min(4096, Math.max(320, r.width)); H = Math.min(4096, Math.max(240, r.height))
    const s = Math.min(T.dprMax, window.devicePixelRatio || 1) * T.scale
    const bw = Math.round(W * s), bh = Math.round(H * s)
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh } // same size: keep the bitmap, draw() clears it
    g.setTransform(s, 0, 0, s, 0, 0)
    cx = W * 0.62; cy = H * 0.48; A = Math.min(220, W * 0.18)
    draw()
  }

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop)
    if (document.hidden) { last = now; return }
    if (now - lastDraw < 1000 / T.fps - 3) return // fps cap with 3 ms tolerance for rAF jitter
    const dt = frameAdvanceMs(now - last) // real time at low FPS; skip stalls
    last = now; lastDraw = now
    const step = dt * speed * 3
    cam = (cam + step) % LOOP
    for (let i = 0; i < np; i++) { pz[i] = (pz[i] + step * (1 + ps[i])) % LOOP; pa[i] += dt * 0.0002 }
    draw()
  }
  function apply() {
    cancelAnimationFrame(raf); raf = 0
    np = Math.max(48, Math.round(NP * T.frac))
    resize() // backing store follows the tier; still redraws once at full quality where it stopped
    if (T.fps > 0) { last = lastDraw = performance.now(); raf = requestAnimationFrame(loop) }
  }
  apply()
  const ro = new ResizeObserver(() => resize())
  ro.observe(cv.parentElement ?? cv)
  return {
    setTier(t) { if (t !== tier) { tier = t; T = TUNNEL_TIER[t]; apply() } },
    destroy() { cancelAnimationFrame(raf); raf = 0; ro.disconnect() },
  }
}

/** Home hero: the pipeline tunnel at the governor's tier, with a DOM HUD for the next stage. */
export function PipelineTunnel({ domain, tier, speed }: { domain: Domain; tier: MotionTier; speed?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const engine = useRef<TunnelEngine | null>(null)
  const tierRef = useRef(tier)
  tierRef.current = tier
  const [next, setNext] = useState<{ domain: Domain; i: number } | null>(null)

  // Layout effect: the first frame is on screen before the browser paints the empty canvas.
  useLayoutEffect(() => {
    const cv = ref.current
    const g = cv?.getContext('2d')
    if (!cv || !g) return
    const e = createTunnel(cv, g, domain, tierRef.current, (i) => setNext({ domain, i }), speed)
    engine.current = e
    return () => { e.destroy(); engine.current = null }
  }, [domain, speed])
  useEffect(() => { engine.current?.setTier(tier) }, [tier])

  const st = next && next.domain === domain ? DOMAINS[domain][next.i] : undefined
  return <>
    <canvas ref={ref} className="tunnel-canvas" role="img"
      aria-label={`${DOMAIN_LABEL[domain]} pipeline을 따라 날아가는 애니메이션: ${DOMAINS[domain].map((s) => s.n).join(', ')}`} />
    {st && <div className="tunnel-hud" aria-hidden="true">
      <div className="tunnel-hud-k">다음 stage · {DOMAIN_LABEL[domain]}</div>
      <div className="tunnel-hud-n" style={{ color: COL[st.k] }}>{st.n}</div>
      <div className="tunnel-hud-s">{st.s} · {st.i}</div>
      <div className="tunnel-hud-e">IP 매핑 예: {st.e} (DB scenario 기준)</div>
    </div>}
  </>
}
