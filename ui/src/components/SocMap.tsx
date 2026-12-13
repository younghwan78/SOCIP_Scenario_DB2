import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { MotionTier } from '../lib/motion'
import {
  BLOCKS, BREATH, KIND_COLOR, KIND_LABEL, MAP_DOMAIN_LABEL, RIPPLE, TILT, cometKeyframes, dustPlan, fitStage, flowSummary,
  hexA, hoverInfo, mapSvg, overlayPlan, type BlockId, type MapDomain, type OverlayKind,
} from '../lib/socmap'
import { mountChip } from '../lib/homeChip'
import { num } from '../lib/format'

const FADE_MS = 1200 // type switch and tier change: slow crossfade, never a cut
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string) => { const e = document.createElement(tag); e.className = cls; return e }
const kindFor = (t: MotionTier): OverlayKind => (t === 'still' ? 'poster' : t)

interface Overlay { el: HTMLDivElement; kind: OverlayKind; anims: Animation[]; focus: HTMLDivElement }
interface Layer { domain: MapDomain; fit: HTMLDivElement; inner: HTMLDivElement; tilt: HTMLDivElement; ov: Overlay }
export interface SocMapEngine {
  setDomain(d: MapDomain): void
  setTier(t: MotionTier): void
  destroy(): void
  /** Live overlay + dust animations of the current picture (diagnostics / tests). */
  animations(): Animation[]
}

/**
 * Tilted SoC die (static SVG, painted once) with an overlay where only transform / opacity move,
 * so the compositor animates it and the main thread does nothing per frame.
 * Tier changes keep the picture: still pauses every animation where it is and high / lite resume it;
 * only a change of effect set (high ↔ lite) rebuilds the overlay, crossfading the two.
 */
export function createSocMap(scene: HTMLElement, domain0: MapDomain, tier0: MotionTier): SocMapEngine {
  let tier = tier0, seq = 0
  const dustBox = el('div', 'sm-dust'), hover = el('div', 'sm-hover')
  scene.append(dustBox, hover)
  const retiring = new Set<{ stop(): void }>() // overlays / layers fading out
  let dust: Animation[] = [], dustOn = tier !== 'lite', dustFade: Animation | null = null
  let hoverId: BlockId | null = null, hideT = 0, rafP = 0, lastEv: PointerEvent | null = null
  let W = scene.clientWidth, H = scene.clientHeight

  function fitLayer(L: Layer) {
    const f = fitStage(W, H)
    L.fit.style.left = `${num(f.left, 1)}px`; L.fit.style.top = `${num(f.top, 1)}px`; L.fit.style.transform = `scale(${num(f.scale, 4)})`
  }

  function buildOverlay(L: Layer, kind: OverlayKind): Overlay {
    const ov = el('div', 'sm-ov'), anims: Animation[] = [], plan = overlayPlan(L.domain, kind), poster = kind === 'poster'
    const box = (node: HTMLElement, id: BlockId) => { const b = BLOCKS[id]; Object.assign(node.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` }) }
    for (const { id, ord } of plan.glows) {
      const col = KIND_COLOR[BLOCKS[id].k], gl = el('div', 'sm-glow')
      box(gl, id)
      Object.assign(gl.style, { border: `1px solid ${hexA(col, 0.9)}`, background: hexA(col, 0.07), boxShadow: `0 0 22px 3px ${hexA(col, 0.5)}, inset 0 0 16px ${hexA(col, 0.32)}` })
      ov.appendChild(gl)
      // a slow wave along the pipeline: each block 0.32 s after the previous one
      if (kind === 'high') anims.push(gl.animate(BREATH, { duration: 4800, delay: 300 + ord * 320, iterations: Infinity, easing: 'ease-in-out', fill: 'backwards' }))
      else gl.style.opacity = kind === 'lite' ? '0.5' : '0.58'
    }
    for (const c of plan.comets) {
      const node = el('i', 'sm-cm'), col = KIND_COLOR[c.k]
      Object.assign(node.style, c.rim
        ? { width: `${c.L}px`, transformOrigin: `${c.L - 3}px 3px`, background: 'linear-gradient(90deg, rgba(191,245,236,0), rgba(191,245,236,.55) 70%, #FFFFFF)', boxShadow: '0 0 12px 2px rgba(127,214,200,.65)' }
        : { width: `${c.L}px`, transformOrigin: `${c.L - 3}px 3px`, background: `linear-gradient(90deg, ${hexA(col, 0)}, ${hexA(col, 0.6)} 62%, #F2FFFC)`, boxShadow: `0 0 9px 1px ${hexA(col, 0.7)}` })
      ov.appendChild(node)
      const dur = (c.len / c.speed) * 1000
      const a = node.animate(cometKeyframes(c.pts, c.len, c.L, !c.rim), { duration: dur, iterations: Infinity, delay: -c.phase * dur })
      if (poster) a.pause()
      anims.push(a)
    }
    plan.ripples.forEach((id, i) => { // where data crosses the chip boundary
      const col = KIND_COLOR[BLOCKS[id].k], r = el('div', 'sm-rip')
      box(r, id)
      Object.assign(r.style, { borderColor: hexA(col, 0.85), boxShadow: `0 0 14px ${hexA(col, 0.45)}, inset 0 0 10px ${hexA(col, 0.25)}` })
      ov.appendChild(r)
      const a = r.animate(RIPPLE, { duration: 3600, delay: i * 1200, iterations: Infinity, easing: 'cubic-bezier(.2,.6,.3,1)', fill: 'backwards' })
      if (poster) { a.pause(); a.currentTime = i * 1200 + 900 } // a visible ring in the still picture
      anims.push(a)
    })
    if (plan.beam) {
      const clip = el('div', 'sm-clip'), beam = el('div', 'sm-beam')
      clip.appendChild(beam); ov.appendChild(clip)
      anims.push(beam.animate([{ transform: 'translateX(-140px)' }, { transform: 'translateX(1000px)', offset: 0.65 }, { transform: 'translateX(1000px)' }], { duration: 10000, iterations: Infinity, easing: 'ease-in-out' }))
    }
    const focus = el('div', 'sm-focus')
    ov.appendChild(focus)
    L.tilt.appendChild(ov)
    return { el: ov, kind, anims, focus }
  }

  /** Fade an element out, then stop its animations and remove it. */
  function retire(node: HTMLElement, anims: Animation[]) {
    const fa = node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-in-out', fill: 'forwards' })
    const item = { stop() { fa.cancel(); anims.forEach((a) => a.cancel()); node.remove(); retiring.delete(item) } }
    retiring.add(item)
    fa.onfinish = () => item.stop()
  }

  function newLayer(domain: MapDomain, intro: 'rise' | 'fade' | 'none'): Layer {
    const fit = el('div', 'sm-fit'), inner = el('div', 'sm-in'), tilt = el('div', 'sm-tilt')
    tilt.innerHTML = mapSvg(domain, `sm${++seq}-`) // constant markup from lib/socmap, no outside text
    inner.appendChild(tilt); fit.appendChild(inner)
    scene.insertBefore(fit, hover)
    const L = { domain, fit, inner, tilt } as Layer
    fitLayer(L)
    L.ov = buildOverlay(L, kindFor(tier))
    if (intro === 'rise') inner.animate([{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'translateY(0px)' }], { duration: 1400, easing: 'cubic-bezier(.2,.7,.2,1)' })
    else if (intro === 'fade') inner.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'ease-in-out' })
    return L
  }

  function buildDust() {
    dust.forEach((a) => a.cancel()); dustBox.textContent = ''
    dust = dustPlan(W, H).map((m) => {
      const d = el('i', 'sm-mote')
      Object.assign(d.style, { width: `${num(m.sz, 1)}px`, height: `${num(m.sz, 1)}px`, background: `radial-gradient(circle, rgba(${m.rgb},.95), rgba(${m.rgb},0) 70%)`, boxShadow: `0 0 ${num(m.sz * 1.6, 0)}px rgba(${m.rgb},.45)` })
      dustBox.appendChild(d)
      const a = d.animate([
        { transform: `translate(${num(m.x, 1)}px, ${num(m.y, 1)}px)`, opacity: 0 }, { opacity: 0.75, offset: 0.2 }, { opacity: 0.5, offset: 0.75 },
        { transform: `translate(${num(m.x + m.dx, 1)}px, ${num(m.y - m.dy, 1)}px)`, opacity: 0 },
      ], { duration: m.dur, delay: -m.phase * m.dur, iterations: Infinity })
      if (tier !== 'high') a.pause()
      return a
    })
  }
  function showDust(on: boolean) { // lite has no dust: fade the motes out (paused), back in for high
    if (on === dustOn) return
    dustOn = on
    const from = Number(getComputedStyle(dustBox).opacity) || 0
    dustFade?.cancel()
    dustFade = dustBox.animate([{ opacity: from }, { opacity: on ? 1 : 0 }], { duration: FADE_MS, easing: 'ease-in-out', fill: 'forwards' })
    if (on) dust.forEach((a) => a.play())
    else dustFade.onfinish = () => { if (!dustOn) dust.forEach((a) => a.pause()) }
  }

  const resetTilt = () => { if (layer) layer.tilt.style.transform = '' }
  function hideHover() {
    hoverId = null; hover.classList.remove('on')
    layer?.ov.focus.classList.remove('on')
  }
  function setHover(id: BlockId | null) {
    if (id === hoverId) { clearTimeout(hideT); return }
    clearTimeout(hideT)
    if (!id) { hideT = window.setTimeout(hideHover, 140); return }
    hoverId = id
    const h = hoverInfo(layer.domain, id), dot = el('span', 'sm-hover-k'), title = el('b', '')
    dot.style.background = KIND_COLOR[h.kind]
    title.append(dot, h.name)
    const rows = [h.detail, h.order, ...(h.ins.length ? [`← ${h.ins.join(' · ')}`] : []), ...(h.outs.length ? [`→ ${h.outs.join(' · ')}`] : [])]
    hover.replaceChildren(title, ...rows.map((t) => { const r = el('div', 'sm-hover-r'); r.textContent = t; return r }))
    hover.classList.add('on')
    const f = layer.ov.focus, b = BLOCKS[id]
    f.style.transition = f.classList.contains('on') ? '' : 'opacity .4s ease' // glide between blocks, appear in place otherwise
    Object.assign(f.style, { left: `${b.x - 5}px`, top: `${b.y - 5}px`, width: `${b.w + 10}px`, height: `${b.h + 10}px` })
    f.classList.add('on')
  }
  function onFrame() {
    rafP = 0
    const ev = lastEv
    if (!ev) return
    const r = scene.getBoundingClientRect()
    const g = ev.target instanceof Element ? ev.target.closest('g.sm-blk') : null
    setHover(g && layer.fit.contains(g) ? (g.getAttribute('data-id') as BlockId) : null)
    if (hoverId) {
      const x = Math.max(0, Math.min(r.width - 300, ev.clientX - r.left + 18)), y = Math.max(0, Math.min(r.height - 150, ev.clientY - r.top + 18))
      hover.style.transform = `translate(${num(x, 0)}px, ${num(y, 0)}px)`
    }
    if (tier === 'high' && r.width && r.height) { // parallax ±2.5°: the CSS transition (1.4 s) eases it on the compositor
      const dx = ((ev.clientX - r.left) / r.width) * 2 - 1, dy = ((ev.clientY - r.top) / r.height) * 2 - 1
      layer.tilt.style.transform = `perspective(${TILT.d}px) rotateX(${num(TILT.rx + dy * 2.5, 2)}deg) rotateZ(${num(TILT.rz + dx * 2.5, 2)}deg)`
    }
  }
  const onMove = (e: PointerEvent) => { lastEv = e; if (!rafP) rafP = requestAnimationFrame(onFrame) }
  const onLeave = () => setHover(null)

  let layer = newLayer(domain0, tier === 'still' ? 'none' : 'rise')
  buildDust()
  if (!dustOn) { dustBox.style.opacity = '0'; dust.forEach((a) => a.pause()) }
  scene.addEventListener('pointermove', onMove)
  scene.addEventListener('pointerleave', onLeave)
  const ro = new ResizeObserver(() => {
    if (scene.clientWidth === W && scene.clientHeight === H) return
    W = scene.clientWidth; H = scene.clientHeight
    fitLayer(layer)
    buildDust()
  })
  ro.observe(scene)

  return {
    setDomain(d) {
      if (d === layer.domain) return
      const old = layer
      hideHover()
      layer = newLayer(d, tier === 'still' ? 'fade' : 'rise')
      retire(old.fit, old.ov.anims)
    },
    setTier(t) {
      if (t === tier) return
      tier = t
      if (t === 'still') {
        layer.ov.anims.forEach((a) => a.pause()) // freeze where it is: no jump back to a start position
        dust.forEach((a) => a.pause())
        resetTilt()
        return
      }
      if (layer.ov.kind === t) layer.ov.anims.forEach((a) => a.play())
      else {
        const old = layer.ov
        hideHover()
        layer.ov = buildOverlay(layer, t)
        layer.ov.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'ease-in-out' })
        retire(old.el, old.anims)
      }
      if (t === 'high') { showDust(true); dust.forEach((a) => a.play()) } else { showDust(false); resetTilt() }
    },
    destroy() {
      ro.disconnect()
      scene.removeEventListener('pointermove', onMove)
      scene.removeEventListener('pointerleave', onLeave)
      cancelAnimationFrame(rafP); clearTimeout(hideT)
      for (const r of [...retiring]) r.stop()
      layer.ov.anims.forEach((a) => a.cancel())
      dust.forEach((a) => a.cancel())
      dustFade?.cancel()
      scene.replaceChildren()
    },
    animations: () => [...layer.ov.anims, ...(dustOn ? dust : [])],
  }
}

/** Home hero: the SoC Live Map for one scenario type at the governor's tier. */
type MapProps = { domain: MapDomain; tier: MotionTier }

export function SocMap({ domain, tier, compact }: MapProps & { compact?: boolean }) {
  return compact ? <Chip domain={domain} tier={tier} /> : <DetailMap domain={domain} tier={tier} />
}

function Chip({ domain, tier }: MapProps) {
  const board = useRef<HTMLCanvasElement>(null)
  const lights = useRef<HTMLCanvasElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const engine = useRef<ReturnType<typeof mountChip>>(null)
  const [fallback, setFallback] = useState(false)
  useLayoutEffect(() => {
    if (fallback || !board.current || !lights.current || !tip.current) return
    if (typeof CanvasRenderingContext2D === 'undefined' || typeof ResizeObserver === 'undefined') {
      setFallback(true)
      return
    }
    const e = mountChip(board.current, lights.current, tip.current, domain)
    if (!e) { setFallback(true); return }
    engine.current = e
    return () => { e.destroy(); engine.current = null }
  }, [domain, fallback])
  useEffect(() => engine.current?.setTier(tier), [domain, tier])
  if (fallback) return <DetailMap domain={domain} tier={tier} />
  return <div className="hx-chip" role="img" aria-label={MAP_DOMAIN_LABEL[domain] + (domain === 'camera' ? ' · ISP' : '') + ' 처리 경로 예시 · ' + flowSummary(domain).order.join(' → ')}>
    <canvas ref={board} />
    <canvas ref={lights} aria-hidden="true" />
    <div ref={tip} className="hx-tip" hidden />
  </div>
}

function DetailMap({ domain, tier }: MapProps) {
  const ref = useRef<HTMLDivElement>(null)
  const engine = useRef<SocMapEngine | null>(null)
  const latest = useRef({ domain, tier })
  latest.current = { domain, tier }
  // Layout effect: the die is on screen in the first paint.
  useLayoutEffect(() => {
    const e = createSocMap(ref.current!, latest.current.domain, latest.current.tier)
    engine.current = e
    return () => { e.destroy(); engine.current = null }
  }, [])
  useEffect(() => { engine.current?.setDomain(domain) }, [domain])
  useEffect(() => { engine.current?.setTier(tier) }, [tier])

  const f = flowSummary(domain)
  return <>
    <div ref={ref} className="sm-scene" role="img"
      aria-label={`${MAP_DOMAIN_LABEL[domain]} 데이터 흐름 (일반화된 SoC 그림, 실제 floorplan 아님): ${f.order.join(' → ')}`} />
    <div key={domain} className="sm-info" aria-hidden="true">
      <div>{f.kinds.map((k) => <span key={k}><i style={{ background: KIND_COLOR[k] }} />{KIND_LABEL[k]}</span>)}<span className="sm-info-hint">블록에 마우스를 올리면 역할 · 연결</span></div>
      <div><b>{MAP_DOMAIN_LABEL[domain]}</b> · {f.rate} · 블록 {f.blocks} · OTF 직결 {f.otf} · memory 경유 {f.viaMemory} · 일반화된 배치, 실제 floorplan 아님</div>
    </div>
  </>
}
