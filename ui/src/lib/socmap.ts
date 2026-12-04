// Home hero "SoC Live Map": a generic, tilted SoC die whose blocks light up along one scenario type's data flow.
// The block placement is illustrative — NOT a real floorplan. World units: 1120 × 700, die at (80, 50) 960 × 600.
// Everything here is pure (data, router, keyframes, overlay plans); components/SocMap.tsx puts it on screen.
import { CATEGORY_ORDER, primaryCategory } from './guides'
import { num } from './format'

export type Kind = 'rt' | 'm2m' | 'mem' | 'sw' | 'post' | 'out'
/** The Home scenario types (same keys and order as the catalog categories). */
export type MapDomain = (typeof CATEGORY_ORDER)[number]
export type Pt = [number, number]

export const MAP_DOMAINS: readonly MapDomain[] = CATEGORY_ORDER
export const MAP_DOMAIN_LABEL: Record<MapDomain, string> = { camera: 'Camera', video: 'Video', display: 'Display', audio: 'Audio', voice_call: 'Call', game: 'Game' }
export const KIND_COLOR: Record<Kind, string> = { rt: '#2BB3A3', m2m: '#E6A23C', mem: '#6C8EBF', sw: '#D4A93A', post: '#9C8CE0', out: '#4C8DF6' }
export const KIND_LABEL: Record<Kind, string> = { rt: 'RT · OTF', m2m: 'M2M', mem: 'MEMORY', sw: 'SW', post: 'POST', out: 'OUT' }

/** Scenario categories (any case) → map type (camera by default). */
export function mapDomainFor(categories: string[] | undefined): MapDomain {
  const c = primaryCategory(categories?.map((x) => x.toLowerCase()))
  return (MAP_DOMAINS as readonly string[]).includes(c) ? (c as MapDomain) : 'camera'
}

export type BlockId = 'cpu' | 'gpu' | 'npu' | 'ufs' | 'modem' | 'csis' | 'rawf' | 'color' | 'yuvsc' | 'mlsc'
  | 'mtnr' | 'msnr' | 'mcsc' | 'gdc' | 'mem' | 'mfc' | 'dpu' | 'g2d' | 'abox'
export interface Block { x: number; y: number; w: number; h: number; n: string; e: string; k: Kind }
export const BLOCKS: Record<BlockId, Block> = {
  cpu: { x: 110, y: 80, w: 250, h: 170, n: 'CPU CLUSTER', e: 'big · mid · little', k: 'sw' },
  gpu: { x: 380, y: 80, w: 260, h: 170, n: 'GPU', e: 'shader cores', k: 'm2m' },
  npu: { x: 660, y: 80, w: 140, h: 170, n: 'NPU', e: 'MAC array', k: 'post' },
  ufs: { x: 815, y: 80, w: 90, h: 170, n: 'STORAGE', e: 'UFS host', k: 'sw' },
  modem: { x: 915, y: 80, w: 95, h: 170, n: 'MODEM', e: 'CP', k: 'out' },
  csis: { x: 110, y: 310, w: 70, h: 120, n: 'LINK RX', e: 'CSIS', k: 'rt' },
  rawf: { x: 190, y: 310, w: 90, h: 120, n: 'RAW FRONT', e: 'PDP · BYRP', k: 'rt' },
  color: { x: 290, y: 310, w: 70, h: 120, n: 'COLOR', e: 'RGBP', k: 'rt' },
  yuvsc: { x: 370, y: 310, w: 90, h: 120, n: 'YUV·SCALE', e: 'YUVSC', k: 'rt' },
  mlsc: { x: 470, y: 310, w: 90, h: 120, n: 'MULTI-SCALE', e: 'MLSC', k: 'rt' },
  mtnr: { x: 110, y: 445, w: 110, h: 120, n: 'TEMPORAL', e: 'MTNR', k: 'm2m' },
  msnr: { x: 230, y: 445, w: 110, h: 120, n: 'SPATIAL', e: 'MSNR · YUVP', k: 'm2m' },
  mcsc: { x: 350, y: 445, w: 100, h: 120, n: 'OUT SCALE', e: 'MCSC', k: 'm2m' },
  gdc: { x: 460, y: 445, w: 100, h: 120, n: 'GEOMETRY', e: 'GDC', k: 'post' },
  mem: { x: 580, y: 310, w: 140, h: 255, n: 'SYSTEM CACHE', e: 'LLC · MIF', k: 'mem' },
  mfc: { x: 740, y: 310, w: 130, h: 120, n: 'VIDEO CODEC', e: 'MFC', k: 'out' },
  dpu: { x: 880, y: 310, w: 130, h: 120, n: 'DISPLAY', e: 'DPU', k: 'out' },
  g2d: { x: 740, y: 445, w: 130, h: 120, n: '2D · SCALER', e: 'G2D · MSCL', k: 'post' },
  abox: { x: 880, y: 445, w: 130, h: 120, n: 'AUDIO DSP', e: 'ABOX', k: 'rt' },
}

export type PadId = 'sensor' | 'panel' | 'audio' | 'rf' | 'storage'
export type Pad = { to: BlockId; n: string } & ({ side: 'l' | 'r'; x0: number; y: number } | { side: 't'; x: number; y0: number })
/** Where data crosses the chip boundary. */
export const PADS: Record<PadId, Pad> = {
  sensor: { side: 'l', x0: 18, y: 370, to: 'csis', n: 'SENSOR' },
  panel: { side: 'r', x0: 1102, y: 370, to: 'dpu', n: 'PANEL' },
  audio: { side: 'r', x0: 1102, y: 505, to: 'abox', n: 'MIC · SPK' },
  rf: { side: 'r', x0: 1102, y: 120, to: 'modem', n: 'RF' },
  storage: { side: 't', x: 860, y0: 14, to: 'ufs', n: 'UFS' },
}
export type MapNode = BlockId | `pad:${PadId}`
const isPad = (n: MapNode): n is `pad:${PadId}` => n.startsWith('pad:')
const padOf = (n: `pad:${PadId}`) => PADS[n.slice(4) as PadId]
export const nodeName = (n: MapNode) => (isPad(n) ? padOf(n).n : BLOCKS[n].n)

/** Data flow per type; each leg is drawn as one route and coloured by its kind. Rates are examples. */
export const FLOWS: Record<MapDomain, { rate: string; legs: readonly (readonly [MapNode, MapNode, Kind])[] }> = {
  camera: { rate: '30 fps', legs: [['pad:sensor', 'csis', 'rt'], ['csis', 'rawf', 'rt'], ['rawf', 'color', 'rt'], ['color', 'yuvsc', 'rt'], ['yuvsc', 'mlsc', 'rt'], ['mlsc', 'mem', 'mem'], ['mem', 'mtnr', 'm2m'], ['mtnr', 'msnr', 'm2m'], ['msnr', 'mcsc', 'm2m'], ['mcsc', 'mem', 'mem'], ['mem', 'cpu', 'sw'], ['mem', 'gdc', 'post'], ['gdc', 'dpu', 'out'], ['dpu', 'pad:panel', 'out'], ['gdc', 'mfc', 'out'], ['mfc', 'ufs', 'out'], ['ufs', 'pad:storage', 'out']] },
  video: { rate: '60 fps', legs: [['pad:storage', 'ufs', 'sw'], ['ufs', 'cpu', 'sw'], ['cpu', 'mem', 'mem'], ['mem', 'mfc', 'm2m'], ['mfc', 'mem', 'mem'], ['mem', 'g2d', 'post'], ['g2d', 'dpu', 'out'], ['dpu', 'pad:panel', 'out'], ['cpu', 'abox', 'sw'], ['abox', 'pad:audio', 'out']] },
  display: { rate: '120 Hz', legs: [['cpu', 'gpu', 'sw'], ['gpu', 'mem', 'mem'], ['mem', 'dpu', 'out'], ['dpu', 'pad:panel', 'out']] },
  audio: { rate: '10 ms 주기', legs: [['pad:audio', 'abox', 'rt'], ['abox', 'mem', 'mem'], ['mem', 'cpu', 'sw'], ['cpu', 'abox', 'sw'], ['abox', 'pad:audio', 'out']] },
  voice_call: { rate: '20 ms frame', legs: [['pad:audio', 'abox', 'rt'], ['abox', 'modem', 'sw'], ['modem', 'pad:rf', 'out'], ['pad:rf', 'modem', 'rt'], ['modem', 'abox', 'sw'], ['abox', 'pad:audio', 'out']] },
  game: { rate: '120 fps', legs: [['cpu', 'gpu', 'sw'], ['gpu', 'npu', 'post'], ['npu', 'mem', 'mem'], ['gpu', 'mem', 'mem'], ['mem', 'dpu', 'out'], ['dpu', 'pad:panel', 'out'], ['cpu', 'abox', 'sw'], ['abox', 'pad:audio', 'out']] },
}

// ---------------------------------------------------------------- router (Manhattan routes over two buses)
export const LOW_Y = 437.5, SPINE_Y = 280, MEM_X = 650
const TOPROW = new Set<BlockId>(['cpu', 'gpu', 'npu', 'modem', 'ufs'])
const ROWA = new Set<BlockId>(['csis', 'rawf', 'color', 'yuvsc', 'mlsc', 'mfc', 'dpu'])
/** Direct on-the-fly links of the camera RT chain (drawn thick, no memory in between). */
export const OTF = new Set(['csis>rawf', 'rawf>color', 'color>yuvsc', 'yuvsc>mlsc'])

/** Block edge → its bus: the top row hangs off the NoC spine, the middle rows off the low bus. */
function attach(id: BlockId): { bus: 'spine' | 'low'; pts: Pt[] } {
  const b = BLOCKS[id], c = b.x + b.w / 2
  if (TOPROW.has(id)) return { bus: 'spine', pts: [[c, b.y + b.h], [c, SPINE_Y]] }
  if (ROWA.has(id)) return { bus: 'low', pts: [[c, b.y + b.h], [c, LOW_Y]] }
  return { bus: 'low', pts: [[c, b.y], [c, LOW_Y]] }
}
function padRoute(a: MapNode, b: MapNode): Pt[] {
  const pad = padOf((isPad(a) ? a : b) as `pad:${PadId}`), blk = BLOCKS[pad.to]
  const pts: Pt[] = pad.side === 't' ? [[pad.x, pad.y0], [pad.x, blk.y]] : [[pad.x0, pad.y], [pad.side === 'l' ? blk.x : blk.x + blk.w, pad.y]]
  return isPad(a) ? pts : pts.reverse()
}
/** Orthogonal route from a to b (block edges, buses, the memory hub riser at MEM_X). */
export function routeMap(a: MapNode, b: MapNode): Pt[] {
  if (isPad(a) || isPad(b)) return padRoute(a, b)
  const A0 = BLOCKS[a], B0 = BLOCKS[b]
  if (OTF.has(`${a}>${b}`)) return [[A0.x + A0.w, 370], [B0.x, 370]]
  if (OTF.has(`${b}>${a}`)) return [[A0.x, 370], [B0.x + B0.w, 370]]
  if (a === 'mem' || b === 'mem') {
    const at = attach(a === 'mem' ? b : a)
    const pts: Pt[] = at.bus === 'low' ? [...at.pts, [MEM_X, LOW_Y]] : [...at.pts, [MEM_X, SPINE_Y], [MEM_X, 310], [MEM_X, 372]]
    return a === 'mem' ? pts.reverse() : pts
  }
  const A = attach(a), B = attach(b)
  if (A.bus === B.bus) return [...A.pts, ...B.pts.slice().reverse()]
  const top = A.bus === 'spine' ? A : B, low = A.bus === 'spine' ? B : A // spine ↔ low bus: through the memory hub riser
  const pts: Pt[] = [...top.pts, [MEM_X, SPINE_Y], [MEM_X, 310], [MEM_X, LOW_Y], ...low.pts.slice().reverse()]
  return A.bus === 'spine' ? pts : pts.reverse()
}
/** Drop repeated points and the middle of straight runs. */
export function cleanPts(pts: readonly Pt[]): Pt[] {
  const out: Pt[] = []
  for (const p of pts) { const q = out[out.length - 1]; if (q && Math.abs(q[0] - p[0]) < 0.01 && Math.abs(q[1] - p[1]) < 0.01) continue; out.push([p[0], p[1]]) }
  for (let i = out.length - 2; i > 0; i--) {
    const a = out[i - 1], b = out[i], c = out[i + 1]
    if ((Math.abs(a[0] - b[0]) < 0.01 && Math.abs(b[0] - c[0]) < 0.01) || (Math.abs(a[1] - b[1]) < 0.01 && Math.abs(b[1] - c[1]) < 0.01)) out.splice(i, 1)
  }
  return out
}
export function polyLen(pts: readonly Pt[]): number {
  let L = 0
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  return L
}

export interface Leg { a: MapNode; b: MapNode; k: Kind; pts: Pt[] }
export const buildLegs = (d: MapDomain): Leg[] => FLOWS[d].legs.map(([a, b, k]) => ({ a, b, k, pts: cleanPts(routeMap(a, b)) }))
/** Blocks the flow uses, in pipeline order (first appearance). */
export function litOrder(d: MapDomain): Map<BlockId, number> {
  const lit = new Map<BlockId, number>()
  for (const [a, b] of FLOWS[d].legs) for (const id of [a, b]) if (!isPad(id) && !lit.has(id)) lit.set(id, lit.size)
  return lit
}
const OTF_LIKE = new Set([...OTF, 'pad:sensor>csis'])
export interface PacketPath { pts: Pt[]; k: Kind; stream: boolean }
/** Consecutive OTF links (10 units each) merge into one stream path, so packets flow through the RT chain instead of blinking. */
export function packetPaths(legs: readonly Leg[]): PacketPath[] {
  const out: (PacketPath & { end: MapNode })[] = []
  let cur: (PacketPath & { end: MapNode }) | null = null
  for (const L of legs) {
    const otf = OTF_LIKE.has(`${L.a}>${L.b}`)
    if (otf && cur && cur.stream && cur.end === L.a) { cur.pts = cleanPts([...cur.pts, ...L.pts]); cur.end = L.b; continue }
    cur = { pts: L.pts.slice(), k: L.k, stream: otf, end: L.b }
    out.push(cur)
  }
  return out.map(({ pts, k, stream }) => ({ pts, k, stream }))
}
/** Blocks next to a pad: where data enters or leaves the chip. */
export function boundaryBlocks(legs: readonly Leg[]): BlockId[] {
  return [...new Set(legs.filter((x) => isPad(x.a) || isPad(x.b)).map((x) => (isPad(x.a) ? x.b : x.a) as BlockId))]
}

// ---------------------------------------------------------------- keyframes
/** Comet keyframes along a polyline. Head pivot at (L − 3, 3); the tail swings through each corner over ±12 units. */
export function cometFrames(pts: readonly Pt[], len: number, L: number): Keyframe[] {
  const segs: { a: Pt; b: Pt; l: number; ang: number; o: number }[] = []
  let acc = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1])
    segs.push({ a, b, l, ang: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI, o: acc })
    acc += l
  }
  const at = (p: Pt, g: number) => `translate(${num(p[0] - (L - 3), 2)}px, ${num(p[1] - 3, 2)}px) rotate(${num(g, 2)}deg)`
  const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  let g = segs[0].ang
  const kf: Keyframe[] = [{ offset: 0, transform: at(pts[0], g) }]
  for (let i = 0; i < segs.length - 1; i++) {
    const s = segs[i], n = segs[i + 1]
    let d = n.ang - s.ang
    while (d > 180) d -= 360
    while (d < -180) d += 360
    const r = Math.min(12, s.l / 2, n.l / 2), oc = (s.o + s.l) / len
    kf.push({ offset: Math.max(0, oc - r / len), transform: at(lerp(s.a, s.b, 1 - r / s.l), g) })
    kf.push({ offset: oc, transform: at(s.b, g + d / 2) })
    g += d
    kf.push({ offset: Math.min(1, oc + r / len), transform: at(lerp(n.a, n.b, r / n.l), g) })
  }
  kf.push({ offset: 1, transform: at(pts[pts.length - 1], g) })
  return kf
}
/** Comet keyframes plus a short fade at both ends (a packet appears and leaves softly). */
export function cometKeyframes(pts: readonly Pt[], len: number, L: number, fade: boolean): Keyframe[] {
  const kf = cometFrames(pts, len, L)
  if (!fade) return kf
  const f = Math.min(0.08, 30 / len)
  kf.push({ offset: 0, opacity: 0 }, { offset: f, opacity: 1 }, { offset: 1 - f, opacity: 1 }, { offset: 1, opacity: 0 })
  return kf.sort((x, y) => (x.offset as number) - (y.offset as number))
}
/** 4.8 s breathing: 1.4 s rise, 1.5 s fall, then rest — nothing flashes. */
export const BREATH: Keyframe[] = [{ opacity: 0.16 }, { opacity: 0.85, offset: 0.3 }, { opacity: 0.16, offset: 0.62 }, { opacity: 0.16 }]
export const RIPPLE: Keyframe[] = [{ transform: 'scale(1)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 0.7, offset: 0.14 }, { transform: 'scale(1.6)', opacity: 0 }]
export const DIE_RIM: Pt[] = [[96, 50], [1024, 50], [1040, 66], [1040, 634], [1024, 650], [96, 650], [80, 634], [80, 66], [96, 50]]

// ---------------------------------------------------------------- overlay plans (what moves, per tier)
/** high = every effect; lite = half the packets, static glows, no ripples / rim spark / beam / dust; poster = still picture. */
export type OverlayKind = 'high' | 'lite' | 'poster'
export interface Comet { pts: Pt[]; len: number; k: Kind; speed: number; phase: number; L: number; rim: boolean }
export interface OverlayPlan { glows: { id: BlockId; ord: number }[]; comets: Comet[]; ripples: BlockId[]; beam: boolean }

export function overlayPlan(d: MapDomain, kind: OverlayKind): OverlayPlan {
  const legs = buildLegs(d), lite = kind === 'lite'
  const comets: Comet[] = []
  packetPaths(legs).forEach((p, pi) => {
    const len = polyLen(p.pts), n = Math.max(1, Math.round(len / ((p.stream ? 70 : 150) * (lite ? 2 : 1))))
    for (let m = 0; m < n; m++) {
      comets.push({ pts: p.pts, len, k: p.k, speed: p.stream ? 60 : 80, phase: mod((m + 0.37 * pi) / n, 1), L: p.stream ? 20 : 32, rim: false })
    }
  })
  if (!lite) comets.push({ pts: DIE_RIM, len: polyLen(DIE_RIM), k: 'rt', speed: 170, phase: 0.12, L: 74, rim: true }) // one lap ≈ 18 s
  return { glows: [...litOrder(d)].map(([id, ord]) => ({ id, ord })), comets, ripples: lite ? [] : boundaryBlocks(legs), beam: kind === 'high' }
}

export interface Mote { sz: number; x: number; y: number; dx: number; dy: number; rgb: string; dur: number; phase: number }
export const DUST_COUNT = 16
/** Slow light motes over a W × H stage (seeded: the same stage gives the same motes). */
export function dustPlan(W: number, H: number): Mote[] {
  const rnd = seeded(23)
  return Array.from({ length: DUST_COUNT }, () => {
    const sz = 3 + rnd() * 7, x = rnd() * Math.max(1, W - 20), y = 40 + rnd() * Math.max(1, H - 100)
    const dx = (rnd() - 0.5) * 60, dy = 50 + rnd() * 90, rgb = rnd() < 0.7 ? '127,214,200' : '156,195,255'
    return { sz, x, y, dx, dy, rgb, dur: 16000 + rnd() * 12000, phase: rnd() }
  })
}

// ---------------------------------------------------------------- tilt and fit
/** The die's CSS tilt; origin 50 % 55 % of the 1120 × 700 world. */
export const TILT = { css: 'perspective(2200px) rotateX(30deg) rotateZ(-6deg)', d: 2200, rx: 30, rz: -6, ox: 560, oy: 385 }
/** Screen position of a world point under TILT (same as DOMMatrix(TILT.css) about the origin). */
export function tiltProject(x: number, y: number, rx = TILT.rx, rz = TILT.rz): Pt {
  const a = (rz * Math.PI) / 180, b = (rx * Math.PI) / 180, dx = x - TILT.ox, dy = y - TILT.oy
  const x1 = dx * Math.cos(a) - dy * Math.sin(a), y1 = dx * Math.sin(a) + dy * Math.cos(a)
  const w = 1 - (y1 * Math.sin(b)) / TILT.d
  return [x1 / w + TILT.ox, (y1 * Math.cos(b)) / w + TILT.oy]
}
/** What has to stay on screen: the die corners, the pads and the ends of their labels (not the empty world margin). */
export const CONTENT: Pt[] = [[80, 50], [1040, 50], [80, 650], [1040, 650], [14, 361], [18, 370], [1104, 496], [1102, 505], [1102, 370], [1102, 120], [860, 14]]
/** Bounding box of the tilted content. */
export function tiltBounds(points: readonly Pt[] = CONTENT): { x0: number; y0: number; x1: number; y1: number } {
  const ps = points.map(([x, y]) => tiltProject(x, y))
  return { x0: Math.min(...ps.map((p) => p[0])), y0: Math.min(...ps.map((p) => p[1])), x1: Math.max(...ps.map((p) => p[0])), y1: Math.max(...ps.map((p) => p[1])) }
}
/** Place the tilted die inside a W × H stage (left / top in px and scale), keeping room for the legend at the bottom. */
export function fitStage(W: number, H: number, pad = { l: 8, t: 8, r: 8, b: 48 }): { left: number; top: number; scale: number } {
  const B = tiltBounds(), bw = B.x1 - B.x0, bh = B.y1 - B.y0
  const RW = Math.max(1, W - pad.l - pad.r), RH = Math.max(1, H - pad.t - pad.b)
  const scale = Math.max(0.2, Math.min(RW / bw, RH / bh))
  return { left: pad.l + (RW - bw * scale) / 2 - B.x0 * scale, top: pad.t + (RH - bh * scale) / 2 - B.y0 * scale, scale }
}

// ---------------------------------------------------------------- text
export function hoverInfo(d: MapDomain, id: BlockId): { name: string; detail: string; kind: Kind; order: string; ins: string[]; outs: string[] } {
  const b = BLOCKS[id], ord = litOrder(d).get(id), legs = FLOWS[d].legs, label = MAP_DOMAIN_LABEL[d]
  return {
    name: b.n, detail: `${b.e} · ${KIND_LABEL[b.k]}`, kind: b.k,
    order: ord != null ? `${label} pipeline ${ord + 1}번째` : `${label}에서는 쓰지 않음`,
    ins: [...new Set(legs.filter((x) => x[1] === id).map((x) => nodeName(x[0])))],
    outs: [...new Set(legs.filter((x) => x[0] === id).map((x) => nodeName(x[1])))],
  }
}
export function flowSummary(d: MapDomain): { rate: string; kinds: Kind[]; blocks: number; otf: number; viaMemory: number; order: string[] } {
  const legs = FLOWS[d].legs, lit = litOrder(d)
  return {
    rate: FLOWS[d].rate,
    kinds: [...new Set(legs.map((x) => x[2]))],
    blocks: lit.size,
    otf: legs.filter((x) => OTF.has(`${x[0]}>${x[1]}`)).length,
    viaMemory: legs.filter((x) => x[0] === 'mem' || x[1] === 'mem').length,
    order: [...lit.keys()].map((id) => BLOCKS[id].n),
  }
}

// ---------------------------------------------------------------- static SVG (one per layer; ids prefixed per layer)
export const hexA = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})` }
const mixHex = (a: string, b: string, t: number) => {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16), m = (s: number) => Math.round(((x >> s) & 255) * t + ((y >> s) & 255) * (1 - t))
  return `rgb(${m(16)},${m(8)},${m(0)})`
}

function blockDeco(id: BlockId, b: Block, on: boolean, col: string, P: string): string {
  const f = on ? hexA(col, 0.16) : '#132026', s = on ? hexA(col, 0.5) : '#1E2E34'
  const R = (x: number, y: number, w: number, h: number) => `<rect x="${+num(x, 1)}" y="${+num(y, 1)}" width="${+num(w, 1)}" height="${+num(h, 1)}" rx="2" fill="${f}" stroke="${s}"/>`
  let o = ''
  if (id === 'cpu') {
    for (let i = 0; i < 2; i++) o += R(b.x + 12 + i * 54, b.y + 48, 46, 50)
    for (let i = 0; i < 3; i++) o += R(b.x + 124 + i * 40, b.y + 54, 34, 38)
    for (let i = 0; i < 4; i++) o += R(b.x + 12 + i * 28, b.y + 112, 22, 24)
    o += R(b.x + 128, b.y + 106, 108, 52) + `<text x="${b.x + 136}" y="${b.y + 136}" class="sm-be" fill="${on ? '#9FB0B6' : '#3F4F55'}">L3</text>`
  } else if (id === 'gpu') {
    const cw = (b.w - 24) / 6, ch = (b.h - 60) / 3
    for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) o += R(b.x + 12 + i * cw + 2, b.y + 48 + j * ch + 2, cw - 4, ch - 4)
  } else if (id === 'npu') {
    for (let i = 0; i < 9; i++) for (let j = 0; j < 8; j++) o += `<circle cx="${b.x + 18 + i * 13}" cy="${b.y + 56 + j * 14}" r="2.4" fill="${on ? hexA(col, 0.55) : '#1E2E34'}"/>`
  } else if (id === 'mem') {
    for (let c = 0; c < 2; c++) for (let r = 0; r < 7; r++) o += R(b.x + 12 + c * 62, b.y + 48 + r * 29, 54, 22)
  } else if (b.h > 90) {
    o += `<rect x="${b.x + 6}" y="${b.y + 46}" width="${b.w - 12}" height="${b.h - 54}" rx="3" fill="url(#${P}cells)" opacity="${on ? 0.95 : 0.6}"/>`
  }
  return o
}

/**
 * The die, its blocks, buses, routes and glow underlays for one type, as SVG markup.
 * Built only from the constants above (no outside text). `P` prefixes the ids so two layers can coexist during a crossfade.
 */
export function mapSvg(d: MapDomain, P: string): string {
  const legs = buildLegs(d), lit = litOrder(d)
  let defs = `<pattern id="${P}mg" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#132228" stroke-width="1"/></pattern>`
    + `<pattern id="${P}cells" width="12" height="6" patternUnits="userSpaceOnUse"><rect x="0" y="1" width="7" height="1.4" fill="#1A2B31"/><rect x="8" y="4" width="3" height="1.4" fill="#1A2B31"/></pattern>`
    + `<linearGradient id="${P}dieg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#111D22"/><stop offset="1" stop-color="#0A1216"/></linearGradient>`
    + `<linearGradient id="${P}rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7FD6C8" stop-opacity=".7"/><stop offset=".45" stop-color="#7FD6C8" stop-opacity="0"/><stop offset="1" stop-color="#4C8DF6" stop-opacity=".35"/></linearGradient>`
    + `<filter id="${P}sh" x="-20%" y="-20%" width="140%" height="160%"><feGaussianBlur stdDeviation="22"/></filter>`
    + `<filter id="${P}rg" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3.5"/></filter>`
    + `<linearGradient id="${P}sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".08"/><stop offset=".38" stop-color="#FFFFFF" stop-opacity="0"/><stop offset="1" stop-color="#9CC3FF" stop-opacity=".06"/></linearGradient>`
  for (const [k, c] of Object.entries(KIND_COLOR)) defs += `<radialGradient id="${P}ug-${k}"><stop offset="0" stop-color="${c}" stop-opacity=".36"/><stop offset=".55" stop-color="${c}" stop-opacity=".12"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`
  let s = `<svg class="sm-svg" viewBox="0 0 1120 700" width="1120" height="700" aria-hidden="true" focusable="false"><defs>${defs}</defs>`
    + `<rect x="100" y="96" width="930" height="600" rx="24" fill="#000" opacity=".6" filter="url(#${P}sh)"/>`
    + `<rect x="80" y="50" width="960" height="600" rx="16" fill="url(#${P}dieg)" stroke="#2B3D44" stroke-width="2"/>`
    + `<rect x="80" y="50" width="960" height="600" rx="16" fill="url(#${P}mg)" opacity=".75"/>`
    + '<rect x="90" y="60" width="940" height="580" rx="10" fill="none" stroke="#1B2A30" stroke-width="1.5"/>'
    + `<rect x="80" y="50" width="960" height="600" rx="16" fill="none" stroke="url(#${P}rim)" stroke-width="2.5"/>`
    + `<rect x="80" y="50" width="960" height="600" rx="16" fill="url(#${P}sheen)"/>`
  for (let x = 104; x < 1030; x += 24) s += `<rect x="${x}" y="53" width="12" height="4" fill="#24363C"/><rect x="${x}" y="643" width="12" height="4" fill="#24363C"/>`
  for (let y = 74; y < 640; y += 24) s += `<rect x="83" y="${y}" width="4" height="12" fill="#24363C"/><rect x="1033" y="${y}" width="4" height="12" fill="#24363C"/>`
  for (const [x, y, dx, dy] of [[96, 66, 1, 1], [1024, 66, -1, 1], [96, 634, 1, -1], [1024, 634, -1, -1]]) s += `<path d="M${x} ${y + dy * 14}V${y}H${x + dx * 14}" fill="none" stroke="#3A5259" stroke-width="2"/>`
  s += '<rect x="104" y="268" width="912" height="24" rx="4" fill="#0E1B20" stroke="#1D3036"/>'
  for (const y of [274, 280, 286]) s += `<line x1="110" y1="${y}" x2="1010" y2="${y}" stroke="#1F3A40"/>`
  s += '<text x="112" y="263" class="sm-mt">NoC · INTERCONNECT</text>'
  s += `<line x1="104" y1="${LOW_Y}" x2="1016" y2="${LOW_Y}" stroke="#1A2D33" stroke-width="5"/><line x1="104" y1="${LOW_Y}" x2="1016" y2="${LOW_Y}" stroke="#2A4950"/>`
  s += '<rect x="644" y="292" width="12" height="18" fill="#0E1B20" stroke="#1D3036"/>'
  s += '<rect x="100" y="302" width="470" height="272" rx="8" fill="none" stroke="#1E3036" stroke-dasharray="4 4"/>'
  s += '<rect x="600" y="588" width="410" height="40" rx="4" fill="#0E1A1F" stroke="#1D3036"/>'
  for (let x = 606; x < 1004; x += 10) s += `<rect x="${x}" y="594" width="6" height="28" fill="#16252B"/>`
  s += `<text x="600" y="584" class="sm-mt">LPDDR PHY</text><line x1="${MEM_X}" y1="565" x2="${MEM_X}" y2="588" stroke="#1F3A40" stroke-width="3"/>`
  s += `<text x="112" y="630" class="sm-eng">SCENARIO DB · ${MAP_DOMAIN_LABEL[d].toUpperCase()} PIPELINE</text>`
  for (const id of lit.keys()) { const b = BLOCKS[id]; s += `<ellipse cx="${b.x + b.w / 2}" cy="${b.y + b.h / 2}" rx="${b.w / 2 + 64}" ry="${b.h / 2 + 54}" fill="url(#${P}ug-${b.k})"/>` }
  for (const L of legs) {
    const otf = OTF.has(`${L.a}>${L.b}`), path = `M${L.pts.map((p) => `${p[0]} ${p[1]}`).join('L')}`
    s += `<path d="${path}" fill="none" stroke="${KIND_COLOR[L.k]}" stroke-opacity=".55" stroke-width="${otf ? 9 : 6}" stroke-linejoin="round" filter="url(#${P}rg)"/>`
    s += `<path d="${path}" fill="none" stroke="${KIND_COLOR[L.k]}" stroke-opacity="${otf ? 0.6 : 0.5}" stroke-width="${otf ? 3.5 : 2}" stroke-linejoin="round"/>`
  }
  for (const [id, b] of Object.entries(BLOCKS) as [BlockId, Block][]) {
    const on = lit.has(id), col = KIND_COLOR[b.k]
    s += `<g class="sm-blk" data-id="${id}">`
      + `<rect x="${b.x + 2}" y="${b.y + 7}" width="${b.w}" height="${b.h}" rx="6" fill="${on ? mixHex(col, '#05090B', 0.3) : '#05090B'}"/>`
      + `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="6" fill="${on ? mixHex(col, '#0F191E', 0.13) : '#0F191E'}" stroke="${on ? hexA(col, 0.85) : '#22333A'}" stroke-width="${on ? 1.5 : 1}"/>`
      + blockDeco(id, b, on, col, P)
      + `<text x="${b.x + 9}" y="${b.y + 20}" class="sm-bn" fill="${on ? '#E8EEF0' : '#56676D'}">${b.n}</text>`
      + `<text x="${b.x + 9}" y="${b.y + 35}" class="sm-be" fill="${on ? hexA(col, 0.95) : '#3D4D53'}">${b.e}</text></g>`
  }
  for (const [id, p] of Object.entries(PADS) as [PadId, Pad][]) {
    const used = legs.some((L) => L.a === `pad:${id}` || L.b === `pad:${id}`)
    const tx = p.side === 't' ? p.x + 8 : p.side === 'l' ? 14 : 1044, ty = p.side === 't' ? p.y0 + 12 : p.y - 9
    s += `<text x="${tx}" y="${ty}" class="sm-pn" fill="${used ? '#B7C3C8' : '#34454B'}">${p.n}</text>`
  }
  return `${s}</svg>`
}

export const mod = (a: number, n: number) => ((a % n) + n) % n
/** Deterministic random in [0, 1). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
