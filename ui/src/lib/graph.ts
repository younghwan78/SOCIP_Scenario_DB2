// View (Level 1 projection) → hierarchical graph with explicit buffer nodes,
// laid out by ELK layered with orthogonal edge routing.
import type { Dict, ViewResponse, ViewNodeData, ViewEdgeData } from './api'
import type { BufferRow, IpLevers, PipelineModel } from './model'
import { compInfo, compDetail, llcDetail, type LeverKey } from './memLever'

export type NodeKind = 'ip' | 'sw' | 'buffer' | 'external' | 'group'
export type EdgeKind = 'OTF' | 'vOTF' | 'M2M' | 'control'

/** Power-lever pill drawn on a node (LLC / SBWC / vOTF). */
export interface LeverPill { key: LeverKey; text: string; title?: string }

export const edgeKindOf = (flow: string): EdgeKind => (flow === 'M2M' ? 'M2M' : flow === 'control' ? 'control' : flow === 'vOTF' ? 'vOTF' : 'OTF')

/** Pills for a buffer: LLC (with DRAM factor) and compression family. */
export function bufferPills(b: Pick<BufferRow, 'llc' | 'compression' | 'enabled'> | undefined): LeverPill[] {
  if (!b || !b.enabled) return []
  const out: LeverPill[] = []
  if (b.llc) out.push({ key: 'llc', text: b.llc.label, title: `LLC · ${llcDetail(b.llc)}` })
  if (b.compression.on) out.push({ key: 'sbwc', text: b.compression.label, title: `${b.compression.family} · ${compDetail(b.compression)}` })
  return out
}

/** Pills for an IP: which levers its DMA / streaming ports use. */
export function ipPills(l: IpLevers | undefined): LeverPill[] {
  if (!l) return []
  const out: LeverPill[] = []
  if (l.votf.length) out.push({ key: 'votf', text: 'vOTF', title: `vOTF ↔ ${l.votf.join(', ')}` })
  if (l.llc.length) out.push({ key: 'llc', text: `LLC${l.llc.length > 1 ? ` ${l.llc.length}` : ''}`, title: `LLC buffer: ${l.llc.join(', ')}` })
  if (l.sbwc.length) out.push({ key: 'sbwc', text: `압축${l.sbwc.length > 1 ? ` ${l.sbwc.length}` : ''}`, title: `SBWC/AFBC 압축 buffer: ${l.sbwc.join(', ')}` })
  return out
}

/** Strongest lever on a buffer path (edge colour): LLC beats compression. */
export const bufferLever = (b?: Pick<BufferRow, 'llc' | 'compression' | 'enabled'>): LeverKey | undefined =>
  !b || !b.enabled ? undefined : b.llc ? 'llc' : b.compression.on ? 'sbwc' : undefined

export interface GNode {
  id: string
  label: string
  kind: NodeKind
  group: string | null
  width: number
  height: number
  sub?: string            // secondary line (buffer size/format …)
  sub2?: string           // tertiary line (timing …)
  tone?: 'stat' | 'history' | 'optional' | 'warn'
  rdma?: { used: number; total: number | null }
  wdma?: { used: number; total: number | null }
  pipelineId?: string     // canonical pipeline node id (mcsc, gdc_o …) for timing linkage
  data?: ViewNodeData
  memory?: Dict | null
  bufferRef?: string
  /** LLC / SBWC / vOTF pills (power levers) */
  levers?: LeverPill[]
}

export interface GEdge {
  id: string
  source: string
  target: string
  kind: EdgeKind
  label?: string
  ports?: string
  count?: number
  faint?: boolean
  /** memory lever on this path → edge drawn in the lever colour */
  lever?: LeverKey
}

export interface GGroup { id: string; label: string; count: number }

export interface Graph { nodes: GNode[]; edges: GEdge[]; groups: GGroup[] }

const RT = ['csis', 'pdp', 'byrp', 'rgbp', 'yuvsc', 'mlsc']
const NRT = ['mtnr', 'msnr', 'yuvp', 'mcsc']
const GROUP_LABEL: Record<string, string> = {
  'g:isp-front': 'ISP Front · RT OTF',
  'g:isp-nr': 'ISP NR · M2M',
  'g:lme': 'LME',
  'g:vps': 'VPS',
  'g:gdc': 'GDC',
  'g:codec': 'Codec',
  'g:display': 'Display',
  'g:sw': 'CPU · SW',
}

/** Canonical pipeline id from a view node id: ip-gdc-o → gdc_o, ip-sensor-rear → sensor_rear. */
export function pipelineIdOf(viewId: string): string {
  return viewId.replace(/^ip-/, '').replace(/-/g, '_')
}

export function isExternal(n: ViewNodeData): boolean {
  const ref = String(n.ip_ref ?? '')
  return /sensor|display-panel|panel/.test(ref) || /^(SENSOR|PANEL)\b/i.test(n.label)
}

function topGroupOf(n: ViewNodeData, byId: Map<string, ViewNodeData>): string | null {
  let cur: ViewNodeData | undefined = n
  let top: string | null = null
  while (cur?.parent) { top = cur.parent; cur = byId.get(cur.parent) }
  return top
}

export function groupOf(n: ViewNodeData, byId: Map<string, ViewNodeData>): string | null {
  if (n.type === 'sw') return 'g:sw'
  if (isExternal(n)) return null
  const pid = pipelineIdOf(n.id)
  if (RT.includes(pid)) return 'g:isp-front'
  if (NRT.includes(pid)) return 'g:isp-nr'
  if (pid === 'lme') return 'g:lme'
  const top = topGroupOf(n, byId) ?? ''
  const key = top.replace(/^grp-/, '')
  if (key.startsWith('vps')) return 'g:vps'
  if (key.startsWith('gdc')) return 'g:gdc'
  if (key.startsWith('codec')) return 'g:codec'
  if (key.startsWith('display')) return 'g:display'
  if (key.startsWith('isp')) return 'g:isp-nr'
  return key ? `g:${key}` : null
}

export function memoryText(mem: Dict | null | undefined): string {
  if (!mem) return ''
  const size = mem.width && mem.height ? `${mem.width}×${mem.height}` : ''
  const fmt = mem.format ? String(mem.format).replace('YUV', '') : ''
  const bit = mem.bitdepth ? `${mem.bitdepth}b` : ''
  const comp = compInfo(mem.compression).label
  return [size, fmt, bit, comp].filter(Boolean).join(' ')
}

const shortBuffer = (ref: string) => ref.replace(/^PYRAMID_/, 'PYR ').replace(/_INPUT$/, '_IN').replace(/_PREVIEW$/, '_PRV').replace(/_VIDEO$/, '_VID')

export function buildGraph(view: ViewResponse, collapsed: ReadonlySet<string> = new Set(), hiddenKinds: ReadonlySet<string> = new Set(), model?: PipelineModel | null): Graph {
  const all = view.nodes.map((n) => n.data)
  const byId = new Map(all.map((n) => [n.id, n]))
  const units = all.filter((n) => n.type === 'ip' || n.type === 'sw')
  const nodes = new Map<string, GNode>()
  const groupCount = new Map<string, number>()
  const alias = new Map<string, string>() // view id → rendered node id (collapsed groups)

  for (const n of units) {
    const group = groupOf(n, byId)
    if (group) groupCount.set(group, (groupCount.get(group) ?? 0) + 1)
    if (group && collapsed.has(group)) { alias.set(n.id, group); continue }
    const kind: NodeKind = n.type === 'sw' ? 'sw' : isExternal(n) ? 'external' : 'ip'
    if (kind === 'sw' && hiddenKinds.has('sw')) continue
    alias.set(n.id, n.id)
    const ipm = model?.byPid.get(pipelineIdOf(n.id))
    const outs = ipm ? ipm.outSizes.filter((o) => o !== ipm.inSize) : []
    const io = ipm && kind === 'ip' && !hiddenKinds.has('buffer') ? [ipm.inSize, outs.length ? `${outs[0]}${outs.length > 1 ? ` +${outs.length - 1}` : ''}` : ''].filter(Boolean).join(' → ') : ''
    nodes.set(n.id, {
      sub: io || undefined,
      rdma: ipm && kind === 'ip' && (ipm.rdma.used || ipm.rdma.total) ? ipm.rdma : undefined,
      wdma: ipm && kind === 'ip' && (ipm.wdma.used || ipm.wdma.total) ? ipm.wdma : undefined,
      id: n.id, label: n.label.replace(/ /g, '_').replace(/_(ENC|REAR)$/, (m) => ' ' + m.slice(1)).replace(/_/g, ' '),
      kind, group, width: kind === 'sw' ? 108 : kind === 'external' ? 128 : io ? 150 : 108, height: kind === 'sw' ? 24 : kind === 'external' ? 32 : io ? 34 : 28,
      pipelineId: pipelineIdOf(n.id), data: n, levers: kind === 'ip' ? ipPills(ipm?.levers) : undefined,
    })
  }
  for (const g of collapsed) {
    if (!groupCount.has(g)) continue
    nodes.set(g, { id: g, label: `${GROUP_LABEL[g] ?? g} (${groupCount.get(g)})`, kind: 'group', group: null, width: 170, height: 30 })
  }

  const edges: GEdge[] = []
  const seen = new Set<string>()
  const push = (e: GEdge) => {
    if (e.source === e.target || !nodes.has(e.source) || !nodes.has(e.target)) return
    const key = `${e.source}|${e.target}|${e.kind}`
    if (seen.has(key)) return
    seen.add(key)
    edges.push(e)
  }
  for (const { data: e } of view.edges as { data: ViewEdgeData }[]) {
    const src = alias.get(e.source)
    const dst = alias.get(e.target)
    if (!src || !dst) continue
    const kind: EdgeKind = edgeKindOf(e.flow_type)
    if (kind === 'control' && hiddenKinds.has('control')) continue
    const ports = (e.port_pairs ?? []).map((p) => `${p.src}→${p.dst}`).join(', ')
    if (kind === 'M2M' && e.buffer_ref && !hiddenKinds.has('buffer')) {
      const bid = `buf:${e.buffer_ref}`
      const lever = bufferLever(model?.buffers.find((x) => x.name === e.buffer_ref))
      if (!nodes.has(bid)) {
        const b = model?.buffers.find((x) => x.name === e.buffer_ref)
        const rate = b && b.mbFrame !== null ? `${b.mbFrame.toFixed(2)} MB/f${b.wMBs !== null ? ` · ${((b.wMBs ?? 0) + (b.rMBs ?? 0)).toFixed(0)} MB/s` : ''}` : b?.kind === 'stat' ? 'stat · size 미정' : ''
        nodes.set(bid, { id: bid, label: shortBuffer(e.buffer_ref), kind: 'buffer', group: null, width: 140, height: rate ? 40 : 30,
          sub: memoryText(b ? { ...(e.memory ?? {}), compression: b.comp } : e.memory) || (b?.kind === 'stat' ? 'stat' : ''), sub2: rate || undefined, tone: b?.kind === 'stat' ? 'stat' : undefined, memory: e.memory, bufferRef: e.buffer_ref,
          levers: bufferPills(b) })
      }
      push({ id: `${e.id}:w`, source: src, target: bid, kind, ports, lever })
      push({ id: `${e.id}:r`, source: bid, target: dst, kind, ports, lever })
    } else {
      push({ id: e.id, source: src, target: dst, kind, label: kind === 'M2M' ? e.buffer_ref ?? undefined : undefined, ports })
    }
  }
  // history (prev-frame) and catalogued stat / optional DMA buffers from the definition
  if (model && !hiddenKinds.has('buffer')) {
    const byPidId = new Map([...nodes.values()].filter((n) => n.pipelineId).map((n) => [n.pipelineId!, n.id]))
    for (const b of model.buffers) {
      if (b.kind === 'data' || nodes.has(`buf:${b.name}`)) continue
      if (view.edges.some((e) => e.data.buffer_ref === b.name)) continue
      const owner = byPidId.get(b.producerPid)
      if (!owner) continue
      const bid = `buf:${b.name}`
      const mem = { width: b.width, height: b.height, format: b.format, bitdepth: b.bit, compression: b.comp }
      const lever = bufferLever(b)
      nodes.set(bid, { id: bid, label: shortBuffer(b.name), kind: 'buffer', group: null, width: 140, height: 40, bufferRef: b.name, memory: mem, levers: bufferPills(b),
        sub: memoryText(mem) || (b.kind === 'stat' ? 'stat · size 미정' : ''),
        sub2: b.kind === 'history' ? `history f-1${b.mbFrame !== null ? ` · ${b.mbFrame.toFixed(2)} MB/f` : ''}` : b.kind === 'optional' ? 'optional · off' : b.mbFrame !== null ? `${b.mbFrame.toFixed(2)} MB/f` : 'stat',
        tone: b.kind })
      if (b.kind === 'history') {
        if (b.wPorts.length) push({ id: `${bid}:hw`, source: owner, target: bid, kind: 'M2M', ports: b.wPorts.join(', '), lever })
        push({ id: `${bid}:hr`, source: bid, target: owner, kind: 'M2M', ports: b.rPorts.join(', '), lever })
      } else push({ id: `${bid}:w`, source: owner, target: bid, kind: 'M2M', ports: b.wPorts.join(', '), lever })
    }
  }
  const groups = [...groupCount.entries()].map(([id, count]) => ({ id, label: GROUP_LABEL[id] ?? id.replace(/^g:/, ''), count }))
  return { nodes: [...nodes.values()], edges, groups }
}

// ---------------------------------------------------------------------------
// ELK layout
// ---------------------------------------------------------------------------

export interface Placed extends GNode { x: number; y: number }
export interface PlacedGroup extends GGroup { x: number; y: number; width: number; height: number }
export interface PlacedEdge extends GEdge { points: { x: number; y: number }[] }
export interface LaneBand { id: string; label: string; y: number; height: number }
export interface PhaseBand { x: number; width: number; label: string; tone: number; sub?: string }
export interface Layout { nodes: Placed[]; groups: PlacedGroup[]; edges: PlacedEdge[]; width: number; height: number; lanes?: LaneBand[]; bands?: PhaseBand[]; headerH?: number; laneLabelW?: number }

interface ElkNode { id: string; x?: number; y?: number; width?: number; height?: number; children?: ElkNode[]; edges?: ElkEdge[]; layoutOptions?: Record<string, string>; labels?: { text: string }[] }
interface ElkEdge { id: string; sources: string[]; targets: string[]; sections?: { startPoint: { x: number; y: number }; endPoint: { x: number; y: number }; bendPoints?: { x: number; y: number }[] }[]; container?: string }

export interface ElkOptions { stackColumns?: number }

/**
 * Buffers written by the same producer all land in one ELK layer, which makes the
 * graph very wide (MLSC → 9 buffers). Stack them into `stackColumns` columns with
 * invisible ordering edges so the pipeline stays tall and narrow (split view).
 */
function stackingEdges(graph: Graph, cols: number): ElkEdge[] {
  if (cols <= 0) return []
  const byProducer = new Map<string, string[]>()
  for (const e of graph.edges) {
    if (!e.target.startsWith('buf:')) continue
    const list = byProducer.get(e.source) ?? []
    if (!list.includes(e.target)) list.push(e.target)
    byProducer.set(e.source, list)
  }
  const out: ElkEdge[] = []
  for (const [p, bufs] of byProducer) {
    if (bufs.length <= cols) continue
    bufs.forEach((b, i) => {
      if (i + cols < bufs.length) out.push({ id: `inv:${p}:${i}`, sources: [b], targets: [bufs[i + cols]] })
    })
  }
  return out
}

export function toElk(graph: Graph, opts: ElkOptions = {}): ElkNode {
  const byGroup = new Map<string, GNode[]>()
  const root: ElkNode[] = []
  for (const n of graph.nodes) {
    const el: ElkNode = { id: n.id, width: n.width, height: n.height }
    if (n.group && n.kind !== 'group') {
      if (!byGroup.has(n.group)) byGroup.set(n.group, [])
      byGroup.get(n.group)!.push(n)
    } else root.push(el)
  }
  for (const [g, members] of byGroup) {
    root.push({
      id: g,
      // top leaves room for the group title + power-lever pills above the first node
      layoutOptions: { 'elk.padding': '[top=36,left=12,bottom=12,right=12]' },
      children: members.map((m) => ({ id: m.id, width: m.width, height: m.height })),
    })
  }
  return {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.layered.spacing.nodeNodeBetweenLayers': '34',
      'elk.spacing.nodeNode': '18',
      'elk.layered.spacing.edgeNodeBetweenLayers': '14',
      'elk.spacing.edgeEdge': '10',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.padding': '[top=16,left=16,bottom=16,right=16]',
    },
    children: root,
    edges: [...graph.edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })), ...stackingEdges(graph, opts.stackColumns ?? 0)],
  }
}

type ElkApi = { layout: (g: ElkNode) => Promise<ElkNode> }
type ElkCtor = new (opts?: { workerFactory?: (url?: string) => Worker }) => ElkApi

/** O-06: ELK runs in a Web Worker (elk-api + elk-worker), so a large pipeline layout no longer blocks the
 * main thread. Without Worker (tests, very old browsers) or when the worker cannot start, the bundled
 * main-thread build is used — the same algorithm and options, so the same layout. */
let bundledPromise: Promise<ElkApi> | null = null
function bundledElk(): Promise<ElkApi> {
  bundledPromise ??= import('elkjs/lib/elk.bundled.js').then((m) => new ((m as unknown as { default: ElkCtor }).default)())
  return bundledPromise
}
/** elk-api does not turn a Worker `error` (script 404, runtime error) into a rejected layout: the request
 * would stay pending. Every layout races a promise that rejects on the worker's first error, so the
 * caller falls back to the bundled build instead of waiting forever. */
export function failFastElk(Ctor: ElkCtor, makeWorker: () => Worker): ElkApi {
  let broken: unknown = null                     // the first worker error: later layouts reject at once
  const pending = new Set<(reason: unknown) => void>()   // only in-flight requests hold a rejecter
  const elk = new Ctor({
    workerFactory: () => {
      const worker = makeWorker()
      const onError = (event: Event) => {
        worker.terminate()
        broken ??= event instanceof ErrorEvent && event.error ? event.error : new Error('ELK worker failed')
        for (const reject of pending) reject(broken)
        pending.clear()
      }
      worker.addEventListener('error', onError)
      worker.addEventListener('messageerror', onError)
      return worker
    },
  })
  return {
    layout: (g) => {
      if (broken) return Promise.reject(broken)
      return new Promise<ElkNode>((resolve, reject) => {
        pending.add(reject)
        elk.layout(g).then(resolve, reject).finally(() => pending.delete(reject))
      })
    },
  }
}

let workerPromise: Promise<ElkApi> | null = null
function workerElk(): Promise<ElkApi> {
  workerPromise ??= Promise.all([import('elkjs/lib/elk-api.js'), import('elkjs/lib/elk-worker.min.js?url')]).then(([api, url]) => {
    const Ctor = (api as unknown as { default: ElkCtor }).default
    const workerUrl = (url as { default: string }).default
    return failFastElk(Ctor, () => new Worker(workerUrl))
  })
  return workerPromise
}
export const elkUsesWorker = () => typeof Worker !== 'undefined'

async function runLayout(input: ElkNode): Promise<ElkNode> {
  if (!elkUsesWorker()) return (await bundledElk()).layout(input)
  try {
    return await (await workerElk()).layout(structuredClone(input))
  } catch {
    workerPromise = null                         // the worker could not run: fall back for good
    ;(globalThis as { __elkNoWorker?: boolean }).__elkNoWorker = true
    return (await bundledElk()).layout(input)
  }
}

/** Laid-out ELK graphs by their input (ids, sizes, edges, options): reopening a pipeline, toggling a lens back
 * or re-rendering the same structure skips the layout. Labels / metadata come from the current graph. */
const LAYOUT_CACHE_MAX = 24
const layoutCache = new Map<string, ElkNode>()
export function layoutCacheSize(): number { return layoutCache.size }
export function clearLayoutCache(): void { layoutCache.clear() }

export function fromElk(graph: Graph, laid: ElkNode): Layout {
  const abs = new Map<string, { x: number; y: number }>()
  const nodes: Placed[] = []
  const groups: PlacedGroup[] = []
  const gById = new Map(graph.nodes.map((n) => [n.id, n]))
  const gGroups = new Map(graph.groups.map((g) => [g.id, g]))
  const walk = (n: ElkNode, ox: number, oy: number) => {
    const x = ox + (n.x ?? 0)
    const y = oy + (n.y ?? 0)
    abs.set(n.id, { x, y })
    if (n.id !== 'root') {
      const gn = gById.get(n.id)
      if (gn) nodes.push({ ...gn, x, y })
      else if (gGroups.has(n.id)) groups.push({ ...gGroups.get(n.id)!, x, y, width: n.width ?? 0, height: n.height ?? 0 })
    }
    for (const c of n.children ?? []) walk(c, x, y)
  }
  walk(laid, -(laid.x ?? 0), -(laid.y ?? 0))
  const edgeMeta = new Map(graph.edges.map((e) => [e.id, e]))
  const edges: PlacedEdge[] = []
  const collect = (n: ElkNode) => {
    for (const e of n.edges ?? []) {
      const meta = edgeMeta.get(e.id)
      const s = e.sections?.[0]
      if (!meta || !s) continue
      const off = abs.get(e.container ?? n.id) ?? { x: 0, y: 0 }
      const pts = [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map((p) => ({ x: p.x + off.x, y: p.y + off.y }))
      edges.push({ ...meta, points: pts })
    }
    for (const c of n.children ?? []) collect(c)
  }
  collect(laid)
  return { nodes, groups, edges, width: laid.width ?? 800, height: laid.height ?? 600 }
}

export async function layoutGraph(graph: Graph, opts: ElkOptions = {}): Promise<Layout> {
  const input = toElk(graph, opts)
  const key = JSON.stringify(input)
  let laid = layoutCache.get(key)
  if (laid) {
    layoutCache.delete(key); layoutCache.set(key, laid)  // most recently used last
  } else {
    const t0 = performance.now()
    laid = (globalThis as { __elkNoWorker?: boolean }).__elkNoWorker ? await (await bundledElk()).layout(input) : await runLayout(input)
    try { performance.measure('elk-layout', { start: t0, end: performance.now() }) } catch { /* measure unsupported */ }
    layoutCache.set(key, laid)
    if (layoutCache.size > LAYOUT_CACHE_MAX) layoutCache.delete(layoutCache.keys().next().value as string)
  }
  return fromElk(graph, laid)
}

export function edgePath(points: { x: number; y: number }[]): string {
  return points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
}

// ---------------------------------------------------------------------------
// DMA table rows (buffer centric)
// ---------------------------------------------------------------------------

export interface DmaRow { buffer: string; producer: string; consumer: string; ports: string; size: string; format: string; bit: string; compression: string; llc: string; mb: number | null }

const PLANE: Record<string, number> = { Y: 1, BAYER: 1, RAW_BAYER: 1, YUV420: 1.5, NV12: 1.5, NV21: 1.5, YUV422: 2, YUV444: 3, RGB: 3, RGB888: 3, P010: 1.5, P210: 2 }

export function frameMb(mem: Dict | null | undefined): number | null {
  if (!mem) return null
  if (typeof mem.size_bytes === 'number' && Number.isFinite(mem.size_bytes) && mem.size_bytes >= 0) return mem.size_bytes / 1e6
  // Compression/padding cannot be recovered from dimensions alone.
  if (mem.compression && !['COMP_OFF', 'NONE', 'OFF'].includes(String(mem.compression).toUpperCase())) return null
  if (mem.stride_bytes || mem.alignment) return null
  const w = Number(mem.width), h = Number(mem.height)
  const fmt = String(mem.format ?? '').toUpperCase()
  const f = PLANE[fmt]
  const raw = /^RAW(8|10|12|14|16)$/.exec(fmt)
  const depth = Number(mem.bitdepth ?? 8)
  const bpp = /^RGBA(8888|1010102)$/.test(fmt) ? 4 : raw ? Number(raw[1]) / 8 : f * (fmt === 'P010' || fmt === 'P210' ? 2 : depth / 8)
  if (![w, h, bpp].every((n) => Number.isFinite(n) && n > 0)) return null
  // Keep precision until display/aggregation; labels use decimal MB, not MiB.
  return w * h * bpp / 1e6
}

export function dmaRows(view: ViewResponse): DmaRow[] {
  const label = new Map(view.nodes.map((n) => [n.data.id, n.data.label]))
  return view.edges.map((e) => e.data).filter((e) => e.flow_type === 'M2M').map((e) => {
    const mem = e.memory ?? {}
    return {
      buffer: e.buffer_ref ?? '—',
      producer: label.get(e.source) ?? e.source,
      consumer: label.get(e.target) ?? e.target,
      ports: (e.port_pairs ?? []).map((p) => `${p.src} → ${p.dst}`).join(', '),
      size: mem.width && mem.height ? `${mem.width}×${mem.height}` : '',
      format: String(mem.format ?? ''),
      bit: mem.bitdepth ? String(mem.bitdepth) : '',
      compression: String(mem.compression ?? ''),
      llc: e.placement?.llc_allocated === true ? `LLC${e.placement.llc_weight ? ` ×${e.placement.llc_weight}` : ''}` : '',
      mb: frameMb(mem),
    }
  }).sort((a, b) => a.producer.localeCompare(b.producer) || a.buffer.localeCompare(b.buffer))
}
