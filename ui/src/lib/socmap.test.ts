import { describe, expect, it } from 'vitest'
import {
  BLOCKS, DUST_COUNT, FLOWS, MAP_DOMAINS, PADS, buildLegs, cleanPts, cometKeyframes, dustPlan, fitStage, flowSummary, hoverInfo,
  litOrder, mapDomainFor, mapSvg, overlayPlan, packetPaths, polyLen, tiltBounds, tiltProject, type BlockId, type MapNode, type Pt,
} from './socmap'

const isPad = (n: MapNode) => n.startsWith('pad:')
const onEdge = (p: Pt, id: BlockId) => {
  const b = BLOCKS[id], inX = p[0] >= b.x - 0.01 && p[0] <= b.x + b.w + 0.01, inY = p[1] >= b.y - 0.01 && p[1] <= b.y + b.h + 0.01
  const xEdge = Math.abs(p[0] - b.x) < 0.01 || Math.abs(p[0] - b.x - b.w) < 0.01, yEdge = Math.abs(p[1] - b.y) < 0.01 || Math.abs(p[1] - b.y - b.h) < 0.01
  return (xEdge && inY) || (yEdge && inX)
}
const inside = (p: Pt, id: BlockId) => { const b = BLOCKS[id]; return p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h }
const padAnchor = (n: MapNode): Pt => { const p = PADS[n.slice(4) as keyof typeof PADS]; return p.side === 't' ? [p.x, p.y0] : [p.x0, p.y] }

describe('flows and routes', () => {
  it('every scenario type has a flow over known blocks and pads', () => {
    for (const d of MAP_DOMAINS) {
      expect(FLOWS[d].legs.length).toBeGreaterThan(0)
      for (const [a, b] of FLOWS[d].legs) for (const n of [a, b]) expect(isPad(n) ? PADS[n.slice(4) as keyof typeof PADS] : BLOCKS[n as BlockId]).toBeDefined()
    }
  })

  it('routes are orthogonal, inside the world, and start / end at their blocks (memory: at its hub inside the block)', () => {
    for (const d of MAP_DOMAINS) for (const L of buildLegs(d)) {
      expect(L.pts.length).toBeGreaterThanOrEqual(2)
      for (let i = 1; i < L.pts.length; i++) {
        const [a, b] = [L.pts[i - 1], L.pts[i]]
        expect(Math.abs(a[0] - b[0]) < 0.01 || Math.abs(a[1] - b[1]) < 0.01).toBe(true)
      }
      for (const p of L.pts) expect(p[0] >= 0 && p[0] <= 1120 && p[1] >= 0 && p[1] <= 700).toBe(true)
      const ends: [MapNode, Pt][] = [[L.a, L.pts[0]], [L.b, L.pts[L.pts.length - 1]]]
      for (const [n, p] of ends) {
        if (isPad(n)) expect(p).toEqual(padAnchor(n))
        else if (n === 'mem') expect(inside(p, 'mem')).toBe(true)
        else expect(onEdge(p, n as BlockId), `${d} ${L.a}>${L.b} at ${n}`).toBe(true)
      }
    }
  })

  it('cleanPts drops repeats and the middle of straight runs', () => {
    expect(cleanPts([[0, 0], [0, 0], [0, 5], [0, 10], [5, 10]])).toEqual([[0, 0], [0, 10], [5, 10]])
    expect(polyLen([[0, 0], [0, 10], [5, 10]])).toBe(15)
  })

  it('the camera RT chain is one stream from the sensor to MULTI-SCALE (no blinking 10-unit links)', () => {
    const paths = packetPaths(buildLegs('camera'))
    const streams = paths.filter((p) => p.stream)
    expect(streams).toHaveLength(1)
    expect(streams[0].pts[0]).toEqual([18, 370])
    expect(streams[0].pts[streams[0].pts.length - 1]).toEqual([BLOCKS.mlsc.x, 370])
    expect(packetPaths(buildLegs('display')).every((p) => !p.stream)).toBe(true)
  })

  it('lit blocks follow pipeline order', () => {
    expect([...litOrder('camera').keys()].slice(0, 7)).toEqual(['csis', 'rawf', 'color', 'yuvsc', 'mlsc', 'mem', 'mtnr'])
    expect(flowSummary('camera')).toMatchObject({ rate: '30 fps', blocks: 14, otf: 4, viaMemory: 5 })
  })
})

describe('motion plans', () => {
  it('comet keyframe offsets stay in [0, 1] and never go back', () => {
    for (const d of MAP_DOMAINS) for (const c of overlayPlan(d, 'high').comets) {
      const offs = cometKeyframes(c.pts, c.len, c.L, !c.rim).map((k) => k.offset as number)
      expect(offs[0]).toBe(0)
      expect(offs[offs.length - 1]).toBe(1)
      for (let i = 1; i < offs.length; i++) expect(offs[i]).toBeGreaterThanOrEqual(offs[i - 1])
    }
  })

  it('high stays within 90 moving elements (dust included); lite halves the packets and drops the extras', () => {
    for (const d of MAP_DOMAINS) {
      const hi = overlayPlan(d, 'high'), lo = overlayPlan(d, 'lite'), po = overlayPlan(d, 'poster')
      const moving = hi.glows.length + hi.comets.length + hi.ripples.length + (hi.beam ? 1 : 0) + DUST_COUNT
      expect(moving, d).toBeLessThanOrEqual(90)
      expect(lo.ripples).toEqual([])
      expect(lo.beam).toBe(false)
      expect(lo.comets.some((c) => c.rim)).toBe(false)
      expect(lo.comets.length).toBeGreaterThanOrEqual(packetPaths(buildLegs(d)).length) // every route keeps a packet
      expect(lo.comets.length).toBeLessThanOrEqual(0.35 * moving) // lite animates only packets (camera: 65 → 19)
      expect(po).toEqual({ ...hi, beam: false })
    }
  })

  it('dust is seeded and stays on the stage', () => {
    const a = dustPlan(900, 520)
    expect(a).toHaveLength(DUST_COUNT)
    expect(dustPlan(900, 520)).toEqual(a)
    for (const m of a) expect(m.x >= 0 && m.x <= 900 && m.y >= 40 && m.y <= 520).toBe(true)
  })
})

describe('tilt and fit', () => {
  it('matches the CSS transform (values measured with DOMMatrix in Chrome)', () => {
    const near = (p: Pt, q: Pt) => { expect(p[0]).toBeCloseTo(q[0], 2); expect(p[1]).toBeCloseTo(q[1], 2) }
    near(tiltProject(0, 0), [3.824, 123.386])
    near(tiltProject(1120, 0), [1029.579, 37.569])
    near(tiltProject(0, 700), [-12.373, 736.718])
    near(tiltProject(1120, 700), [1186.107, 619.167])
    near(tiltProject(560, 385), [560, 385])
  })

  it('fits the die and pads, not the empty world margin, so the die is drawn larger', () => {
    const B = tiltBounds(), W0 = tiltBounds([[0, 0], [1120, 0], [0, 700], [1120, 700]])
    for (const [x, y] of [[80, 50], [1040, 50], [80, 650], [1040, 650], [18, 370], [1102, 505], [860, 14]] as Pt[]) {
      const [px, py] = tiltProject(x, y)
      expect(px >= B.x0 - 0.01 && px <= B.x1 + 0.01 && py >= B.y0 - 0.01 && py <= B.y1 + 0.01).toBe(true)
    }
    expect(B.y1 - B.y0).toBeLessThan(0.93 * (W0.y1 - W0.y0))
  })

  it('fitStage keeps the whole tilted die inside the stage and above the legend', () => {
    const B = tiltBounds()
    for (const [W, H] of [[900, 520], [1400, 700], [1584, 534], [360, 340]]) {
      const f = fitStage(W, H)
      expect(f.left + B.x0 * f.scale).toBeGreaterThanOrEqual(7.9)
      expect(f.left + B.x1 * f.scale).toBeLessThanOrEqual(W - 7.9)
      expect(f.top + B.y0 * f.scale).toBeGreaterThanOrEqual(7.9)
      expect(f.top + B.y1 * f.scale).toBeLessThanOrEqual(H - 47.9)
    }
  })
})

describe('labels and markup', () => {
  it('scenario categories map to the six types', () => {
    expect(mapDomainFor(['voice_call'])).toBe('voice_call')
    expect(mapDomainFor(['video_playback'])).toBe('video')
    expect(mapDomainFor(['game', 'display'])).toBe(mapDomainFor(['game', 'display']))
    expect(mapDomainFor(['something-else'])).toBe('camera')
    expect(mapDomainFor(undefined)).toBe('camera')
  })

  it('hover text: role, place in the pipeline, inputs and outputs', () => {
    expect(hoverInfo('camera', 'mtnr')).toEqual({ name: 'TEMPORAL', detail: 'MTNR · M2M', kind: 'm2m', order: 'Camera pipeline 7번째', ins: ['SYSTEM CACHE'], outs: ['SPATIAL'] })
    expect(hoverInfo('camera', 'gpu').order).toBe('Camera에서는 쓰지 않음')
    expect(hoverInfo('voice_call', 'modem')).toMatchObject({ ins: ['AUDIO DSP', 'RF'], outs: ['RF', 'AUDIO DSP'] })
  })

  it('the SVG has every block, prefixed ids only, and no script', () => {
    const s = mapSvg('camera', 'x7-')
    for (const id of Object.keys(BLOCKS)) expect(s).toContain(`data-id="${id}"`)
    expect(s).toContain('CAMERA PIPELINE')
    const refs = [...s.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1])
    expect(refs.length).toBeGreaterThan(10)
    expect(refs.every((r) => r.startsWith('x7-'))).toBe(true)
    expect(/<script|\son\w+=/i.test(s)).toBe(false)
  })
})
