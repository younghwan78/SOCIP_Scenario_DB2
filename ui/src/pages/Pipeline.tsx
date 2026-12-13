import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './DiagramTheme.css'
import type { Ctx } from '../App'
import { api, traceIndex, useEvidenceDetail, type Evidence, type EvidenceSummary } from '../lib/api'
import { useAsync } from '../lib/route'
import { bufferPills, buildGraph, ipPills, layoutGraph, memoryText, pipelineIdOf, type Layout } from '../lib/graph'
import { libraryApi } from '../lib/library'
import { compDetail, llcDetail, LEVER_COLOR } from '../lib/memLever'
import { LeverTag, LeverTags } from '../components/LeverTag'
import { buildTimeline, type Slice } from '../lib/timeline'
import { evidenceSource } from '../lib/conditions'
import { buildModel, LANE_LABEL, type BufferRow, type IpModel } from '../lib/model'
import { sequenceLayout, sequenceOrder } from '../lib/sequence'
import { stageTimings, type StageTiming } from '../lib/cadence'
import { modeNotes } from '../lib/modes'
import { calibrationApi, dayOf, errClass } from '../lib/calibration'
import { GraphView } from '../components/GraphView'
import { FrameColorLegend, TimelineView } from '../components/TimelineView'
import { IpInternalView, LeverLegend } from '../components/IpInternalView'
import { SimInputsView } from '../components/SimInputsView'
import { CadenceView, TimingContextStrip } from '../components/CadenceView'
import { TimingCompare } from '../components/TimingCompare'
import { BufferTooltip, IpTooltip } from '../components/NodeTooltip'
import { PowerChip } from '../components/MeasurePopover'
import { InfoTip } from '../components/InfoTip'
import { DataTable, type Column } from '../components/DataTable'
import { useWidth } from '../components/Charts'
import { rememberRecent } from '../components/Picker'
import { PageLayout, Resizer, usePref } from '../components/Layout'
import { addItem, formatItems, loadCompareSet, parseItems } from '../lib/projects'
import { usePipelineNavigation, type Lens, type Mode } from '../lib/pipelineNavigation'
import { num } from '../lib/format'

type TimingView = 'trace' | 'cadence' | 'compare'

const LENS: { id: Lens; label: string; hint: string }[] = [
  { id: 'sequence', label: 'Sequence · HW/SW 순서', hint: 'Sensor → Panel/Storage 실행 순서. 같은 열 = OTF streaming(같은 시점), 다음 열 = M2M 또는 SW hand-off. RT 이후 어떤 SW가 NRT를 열고, NRT 이후 어떤 SW가 출력단을 여는지 확인. 노드: +frame 기준 시작 · 소요(ms) / 처리 크기' },
  { id: 'dma', label: 'DMA · Memory', hint: 'Buffer 중심: IP WDMA → Buffer → RDMA. W×H · format · bit · 압축 · MB/frame · MB/s, IP 입력→출력 크기, history(f-1) · stat · optional DMA 포함. 상세 값은 하단 DMA 표' },
  { id: 'ip', label: 'IP 내부', hint: '위: 전체 IP 연결 구조 (Sensor → RT → Pre-NRT(CPU SW · M2M) → NRT → Post-NRT(CPU SW · M2M) → Codec → Display, 색 = Voltage domain 또는 BLK). IP 클릭 → 아래: OTF in / RDMA / history read → Core(처리 크기, crop·scale·mode) → OTF out / WDMA / stat 출력과 port 전체 표' },
  { id: 'sim', label: 'Sim 입력', hint: 'simulation이 node마다 쓰는 값: 주기(frame 경로 · 독립 cadence) · frame당 횟수 · 실행 시간 · 부하 항(SW CPU ms/s, HW duty %) · power · BW, 그리고 정의 ↔ 실측 점검. 행 클릭 → Timing의 같은 IP' },
]
const OUT_NODES = /^(panel|dpu|mfc|apv)/

/** Which condition produced a timing trace (simulation tool / profile / date, or measurement). */
export function traceCondition(ev: Evidence): { text: string; tip: string } {
  const run = (ev.run_info ?? {}) as Record<string, unknown>
  const day = String(run.timestamp ?? ev.measured_at ?? '').slice(0, 10)
  if (ev.kind !== 'evidence.simulation') return { text: `실측${day ? ` · ${day}` : ''}`, tip: '측정 trace' }
  const tb = run.tool === 'scenariodb-timing-budget'
  const prof = run.config_profile_ref ? String(run.config_profile_ref) : null
  return {
    text: `${tb ? 'Timing Budget 조건' : 'Simulate 기본 조건'}${prof ? ` · ${prof}` : ''}${day ? ` · ${day}` : ''}`,
    tip: tb ? 'Timing Budget에서 정한 조건(SW 통계 · CPU · 처리량 · margin · DVFS override)으로 저장된 결과'
      : '기본 조건 simulation (variant SW timing · 계산 clock 최소 level · 처리량 / margin rule 미적용) — 예측 조건과 다를 수 있음' + (run.writer ? ` · by ${run.writer}` : ''),
  }
}

function TraceCondition({ ev }: { ev: Evidence }) {
  const c = traceCondition(ev)
  return <span className="chip" style={{ fontSize: 11, whiteSpace: 'nowrap', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }} title={`${c.text}\n${c.tip}`}>{c.text}</span>
}

// default trace: reaches an output, then covers the most pipeline nodes (own-cadence IPs such as
// ABOX included, so no used HW IP is missing), then has the most frames
export function rankTrace(e: Evidence | EvidenceSummary): number {
  const t = traceIndex(e)
  const outputs = t.nodes.some((n) => OUT_NODES.test(n))
  return (outputs ? 100000 : 0) + t.nodes.length * 1000 + Math.min(t.frames, 99) * 10 + (evidenceSource(e) === 'measured' ? 1 : 0)
}

export function PipelinePage({ ctx, wide, darkDiagram, focusLinks }: { ctx: Ctx; wide?: boolean; darkDiagram?: boolean; focusLinks?: boolean }) {
  const { scenario, variant } = ctx
  const viewQ = useAsync(() => api.view(scenario, variant, 1), [scenario, variant])
  const evidenceQ = useAsync(() => (variant ? api.evidenceList(scenario, variant, ctx.project) : Promise.resolve({ items: [], total: 0 })), [scenario, variant, ctx.project])
  const scnQ = useAsync(() => api.scenario(scenario).catch(() => null), [scenario])
  // measured per-IP bandwidth (PMU / bus monitor counts per IP, not per DMA port) vs newest simulation
  const [bwMeas, setBwMeas] = useState<string>('')
  useEffect(() => setBwMeas(''), [scenario, variant])
  const ipBwQ = useAsync(() => (variant ? calibrationApi.ipBandwidth(scenario, variant, bwMeas || undefined) : Promise.resolve(null)), [scenario, variant, bwMeas])
  const ipBw = useMemo(() => new Map((ipBwQ.data?.rows ?? []).map((r) => [r.node, r])), [ipBwQ.data])
  const hasMeasBw = (ipBwQ.data?.rows ?? []).some((r) => r.meas)
  const varQ = useAsync(() => (variant ? api.variant(scenario, variant).catch(() => null) : Promise.resolve(null)), [scenario, variant])
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [showSw, setShowSw] = usePref('pipeline.sw', true)
  const [elk, setElk] = useState<Layout | null>(null)
  const [layoutErr, setLayoutErr] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [slice, setSlice] = useState<Slice | null>(null)
  const [showFlows, setShowFlows] = useState(true)
  const [traceId, setTraceId] = useState<string>('')
  const [mode, setMode] = usePref<Mode>('pipeline.mode', 'split')
  const { lens, setLens, openIpInternal, origin: drillFrom } = usePipelineNavigation(ctx, mode, setMode)
  const simQ = useAsync(() => (lens === 'sim' && variant ? api.simInputs(scenario, variant) : Promise.resolve(null)), [scenario, variant, lens])
  const [tview, setTview] = usePref<TimingView>('pipeline.timing.view', 'trace')
  const [colorBy, setColorBy] = usePref<'group' | 'frame'>('pipeline.timing.color', 'frame')
  const [split, setSplit] = usePref<number>('pipeline.split', 50)
  const workRef = useRef<HTMLDivElement>(null)
  const splitBase = useRef(50)
  const onSplit = (d: number) => {
    const w = workRef.current?.getBoundingClientRect().width ?? 1000
    setSplit(Math.round(Math.min(78, Math.max(22, splitBase.current + (d / w) * 100))))
  }

  useEffect(() => { if (variant) rememberRecent(scenario, variant) }, [scenario, variant])
  useEffect(() => { setSelected(null); setSlice(null); setTraceId('') }, [scenario, variant])

  const view = viewQ.data
  const ipRefs = useMemo(() => [...new Set((view?.nodes ?? []).map((n) => n.data).filter((n) => n.type === 'ip' && n.ip_ref).map((n) => String(n.ip_ref)))].sort(), [view])
  const catQ = useAsync(() => Promise.all(ipRefs.map((r) => api.ipCatalog(r).then((c) => [r, c] as const).catch(() => null)))
    .then((l) => new Map(l.filter((x): x is readonly [string, NonNullable<typeof x>[1]] => !!x))), [ipRefs.join(',')])
  // SoC compression catalog (SBWC comp_ratio) — same ratio the simulation uses for BW
  const socRef = ctx.allCatalog.find((c) => c.scenario_id === scenario)?.soc_ref ?? null
  const socQ = useAsync(() => libraryApi.socs().catch(() => null), [])
  const compCatalog = useMemo(() => socQ.data?.items.find((x) => x.id === socRef)?.compression_modes ?? null, [socQ.data, socRef])
  const model = useMemo(() => (view ? buildModel(view, scnQ.data, varQ.data, catQ.data, { compCatalog }) : null), [view, scnQ.data, varQ.data, catQ.data, compCatalog])

  // ---- timing evidence
  // full-stack traces (App … HW layers) belong to the Behavior page, not the Pipeline timing
  const traces = useMemo(() => (evidenceQ.data?.items ?? []).filter((e) => traceIndex(e).events > 3 && !traceIndex(e).layered).sort((a, b) => rankTrace(b) - rankTrace(a)),
    [evidenceQ.data])
  const selectedTrace = traces.find((t) => t.id === traceId) ?? traces[0]
  // the selected trace's events (also in compare mode: the stage timings of the graph side read them)
  const detailQ = useEvidenceDetail(selectedTrace)
  const trace = detailQ.data
  const canCompare = traces.some((t) => evidenceSource(t) === 'calculated') && traces.some((t) => evidenceSource(t) !== 'calculated')
  const timeline = useMemo(() => (trace ? buildTimeline(trace.timeline_events ?? [], { maxFrames: 16 }) : null), [trace])
  const timing = useMemo(() => (timeline ? stageTimings(timeline) : undefined), [timeline])
  const activePids = useMemo(() => new Set(model?.ips.map((i) => i.pid) ?? []), [model])
  const notes = useMemo(() => modeNotes(varQ.data?.design_conditions ?? null, activePids, varQ.data?.routing_switch?.disabled_nodes ?? []), [varQ.data, activePids])
  const laneOfPid = useCallback((pid: string) => model?.byPid.get(pid)?.lane ?? (pid.startsWith('sensor') ? 'sensor' : undefined), [model])
  const fps = model?.fps ?? null

  // ---- graphs
  // A new Sequence layout resets the viewport. Keep the current coordinates
  // on panel resize after manual zoom/pan. GraphView still sizes its SVG to the pane.
  const manualView = useRef(false)
  const [paneRef, paneW] = useWidth<HTMLDivElement>(900, lens === 'sequence' ? manualView : undefined)
  const fitW = Math.round(paneW / 40) * 40 // quantise → no relayout on every resize pixel
  const merged = useMemo(() => {
    const m = new Map<string, string>()
    Object.entries(varQ.data?.node_configs ?? {}).forEach(([sw, cfg]) => {
      const inc = ((cfg as { sw_timing?: { includes_hw_nodes?: string[] } }).sw_timing?.includes_hw_nodes) ?? []
      inc.forEach((hw) => m.set(hw, sw))
    })
    return m
  }, [varQ.data])
  // default table order = Sequence order (Sensor → RT → NRT → output), not alphabetical / catalog order
  const seqOrder = useMemo(() => sequenceOrder(view, merged), [view, merged])
  const seqKey = useCallback((pid: string) => seqOrder.get(pid) ?? 9999, [seqOrder])
  const ipsBySeq = useMemo(() => (model ? [...model.ips].sort((a, b) => seqKey(a.pid) - seqKey(b.pid)) : []), [model, seqKey])
  const bufsBySeq = useMemo(() => (model ? [...model.buffers].sort((a, b) => seqKey(a.producerPid) - seqKey(b.producerPid) || Math.min(...a.consumerPids.map(seqKey), 9999) - Math.min(...b.consumerPids.map(seqKey), 9999)) : []), [model, seqKey])
  const seqLayout = useMemo(() => (view && lens === 'sequence' ? sequenceLayout(view, { showSw, timing, model, scenario: scnQ.data, fitWidth: fitW, merged }) : null), [view, lens, showSw, timing, model, scnQ.data, fitW, merged])
  const graph = useMemo(() => {
    if (!view || lens !== 'dma') return null
    const hidden = new Set<string>()
    if (!showSw) { hidden.add('sw'); hidden.add('control') }
    return buildGraph(view, collapsed, hidden, model)
  }, [view, collapsed, lens, showSw, model])
  useEffect(() => {
    if (!graph) return
    let alive = true
    setLayoutErr(null)
    layoutGraph(graph, { stackColumns: showSw ? 3 : 2 }).then((l) => { if (alive) setElk(l) }).catch((e: unknown) => { if (alive) setLayoutErr(String(e)) })
    return () => { alive = false }
  }, [graph]) // eslint-disable-line react-hooks/exhaustive-deps
  const layout = lens === 'sequence' ? seqLayout : lens === 'dma' ? elk : null

  const related = useMemo(() => {
    const s = new Set<string>()
    if (!selected || !layout) return s
    s.add(selected)
    layout.edges.forEach((e) => {
      if (e.source === selected) { s.add(e.target); if (e.target.startsWith('buf:')) layout.edges.filter((x) => x.source === e.target).forEach((x) => s.add(x.target)) }
      if (e.target === selected) { s.add(e.source); if (e.source.startsWith('buf:')) layout.edges.filter((x) => x.target === e.source).forEach((x) => s.add(x.source)) }
    })
    return s
  }, [selected, layout])

  const selectedPid = selected && !selected.startsWith('buf:') ? pipelineIdOf(selected) : null
  const selectedIp: IpModel | undefined = selectedPid ? model?.byPid.get(selectedPid) : undefined
  const selectedBuf: BufferRow | undefined = selected?.startsWith('buf:') ? model?.buffers.find((b) => `buf:${b.name}` === selected) : undefined

  const selectSlice = (s: Slice | null) => {
    setSlice(s)
    if (!s) { setSelected(null); return }
    if (s.nodeId) {
      const ip = model?.byPid.get(pipelineIdOf(s.nodeId.replace(/^stage:/, '')))
      setSelected(ip ? ip.viewId : null)
    }
  }
  const selectNode = (id: string | null) => {
    setSelected(id)
    const pid = id && !id.startsWith('buf:') ? pipelineIdOf(id) : null
    const first = pid && timeline ? timeline.slices.filter((s) => s.nodeId && pipelineIdOf(s.nodeId.replace(/^stage:/, '')) === pid).sort((a, b) => a.start - b.start)[0] : undefined
    setSlice(first ?? null)
  }
  const highlightPid = selectedPid

  const flowsOf = (dir: 'in' | 'out') => (slice && timeline ? timeline.flows.filter((f) => (dir === 'in' ? f.to === slice.id : f.from === slice.id))
    .map((f) => timeline.slices.find((s) => s.id === (dir === 'in' ? f.from : f.to))).filter((s): s is Slice => !!s) : [])

  // the lens description opens from ⓘ next to the lens buttons; its line goes to the Sequence · Timing panes
  const lensInfo = LENS.find((l) => l.id === lens)
  const legend = lens === 'ip' || lens === 'sim' ? null : (
    <div className="legend-mini">
      <span className="legend-item"><svg width="20" height="6"><line x1="0" y1="3" x2="20" y2="3" stroke="#2563EB" strokeWidth="2" /></svg>OTF</span>
      <span className="legend-item" title="virtual OTF — DRAM 왕복 없음"><svg width="20" height="6"><line x1="0" y1="3" x2="20" y2="3" stroke={LEVER_COLOR.votf.line} strokeWidth="3" /></svg>vOTF</span>
      <span className="legend-item"><svg width="20" height="6"><line x1="0" y1="3" x2="20" y2="3" stroke="#F97316" strokeWidth="2" strokeDasharray="5 3" /></svg>M2M</span>
      <span className="legend-item"><svg width="20" height="6"><line x1="0" y1="3" x2="20" y2="3" stroke="#A16207" strokeWidth="1.6" strokeDasharray="2 3" /></svg>SW trigger</span>
      <span className="legend-item"><span className="sw-ip" />IP</span>
      <span className="legend-item" title="IP 우상단 원 = 사용 중 RDMA(파랑)/WDMA(주황) 채널 수 · 흰 원 = 0 · catalog 전체 수와 port 목록은 hover"><svg width="30" height="12"><circle cx="6" cy="6" r="5.5" fill="#2563EB" /><circle cx="22" cy="6" r="5.5" fill="#F97316" /></svg>RDMA / WDMA 사용</span>
      {lens === 'dma' && <><span className="legend-item"><span className="sw-buf" />Buffer</span>
        <span className="legend-item"><span className="sw-buf" style={{ background: '#EEF2FF', borderColor: '#4F46E5' }} />history</span>
        <span className="legend-item"><span className="sw-buf" style={{ background: '#FFF7E6', borderColor: '#B45309', borderStyle: 'dashed' }} />stat</span>
        <span className="legend-item" title="LLC 상주 buffer: 녹색 채움 + 굵은 녹색 테두리 + 알약 · 연결 DMA 선도 녹색"><span className="sw-buf" style={{ background: LEVER_COLOR.llc.fill, borderColor: LEVER_COLOR.llc.line, borderWidth: 2 }} />LLC</span>
        <span className="legend-item" title="SBWC/AFBC 압축 buffer: 분홍 테두리 + 알약 · 연결 DMA 선도 분홍 (LLC와 함께면 안쪽 분홍 점선)"><span className="sw-buf" style={{ borderColor: LEVER_COLOR.sbwc.line, borderWidth: 2 }} />SBWC</span></>}
      {lens === 'sequence' && <LeverLegend />}
    </div>
  )

  // ---- tables
  const hasLlc = (model?.levers.llc ?? 0) > 0
  const ipLevers = (model?.ips ?? []).some((i) => ipPills(i.levers).length > 0)
  const bufCols: Column<BufferRow>[] = [
    { key: 'kind', label: 'Type', width: 76, sort: (b) => b.kind, render: (b) => <span className={`badge buf-${b.kind}`}>{b.kind}</span> },
    { key: 'seq', label: '#', width: 40, align: 'right', headTitle: 'Sequence 순서 (producer 기준) — 기본 정렬', sort: (b) => seqKey(b.producerPid), render: (b) => <span className="mono faint">{seqOrder.has(b.producerPid) ? seqKey(b.producerPid) + 1 : '—'}</span> },
    { key: 'producer', label: 'Producer', width: 110, sort: (b) => b.producer, render: (b) => b.producer },
    { key: 'wport', label: 'WDMA port', width: 170, sort: (b) => b.wPorts.join(','), title: (b) => b.wPorts.join(', '), render: (b) => <span className="mono">{b.wPorts.join(', ') || '—'}</span> },
    { key: 'buffer', label: 'Buffer', width: 150, sort: (b) => b.name, render: (b) => <span className="mono">{b.name}</span> },
    { key: 'rport', label: 'RDMA port', width: 190, sort: (b) => b.rPorts.join(','), title: (b) => b.rPorts.join(', '), render: (b) => <span className="mono">{b.rPorts.join(', ') || '—'}</span> },
    { key: 'consumer', label: 'Consumer', width: 110, sort: (b) => b.consumers.join(','), render: (b) => b.consumers.join(', ') || '—' },
    { key: 'size', label: 'W×H', width: 96, sort: (b) => (b.width && b.height ? b.width * b.height : null), render: (b) => <span className="mono">{b.width ? `${b.width}×${b.height}` : '—'}</span> },
    { key: 'fmt', label: 'Format', width: 80, sort: (b) => b.format || null, render: (b) => b.format || '—' },
    { key: 'bit', label: 'Bit', width: 48, sort: (b) => Number(b.bit) || null, render: (b) => b.bit || '—' },
    // one compact column for both memory levers (table width unchanged: replaces the old Comp column)
    { key: 'lever', label: '압축 · LLC', width: 112, headTitle: 'SBWC/AFBC 압축 (ratio = authored → SoC catalog comp_ratio, simulation BW와 동일) · LLC placement (DRAM × llc_weight)',
      sort: (b) => (b.llc ? 10 : 0) + (b.compression.on ? 1 : 0) || null,
      title: (b) => [b.compression.on ? `${b.comp} · ${compDetail(b.compression)}` : `압축 ${b.comp || 'off'}`, b.llc ? `LLC · ${llcDetail(b.llc)}` : 'DRAM (LLC 없음)'].join('\n'),
      cellClass: (b) => (!b.enabled ? '' : b.llc ? 'cell-llc' : b.compression.on ? 'cell-sbwc' : ''),
      render: (b) => <LeverTags pills={bufferPills(b)} empty={b.comp && b.comp !== 'COMP_OFF' ? b.comp : 'off'} /> },
    { key: 'mb', label: 'MB/f', width: 66, align: 'right', headTitle: '압축 적용 후 MB/frame (hover = 무압축)', sort: (b) => b.mbFrame, title: (b) => (b.mbRaw !== null ? `무압축 ${num(b.mbRaw, 2)} MB/f` : undefined), render: (b) => <span className="mono">{b.mbFrame?.toFixed(2) ?? '—'}</span> },
    { key: 'w', label: 'W MB/s', width: 74, align: 'right', sort: (b) => b.wMBs, render: (b) => <span className="mono">{b.wMBs ?? '—'}</span> },
    { key: 'r', label: 'R MB/s', width: 74, align: 'right', sort: (b) => b.rMBs, render: (b) => <span className="mono">{b.rMBs ?? '—'}</span> },
    // DRAM column only when some buffer is LLC-resident; Note gives up the same width
    ...(hasLlc ? [{ key: 'dram', label: 'DRAM', width: 64, align: 'right' as const, headTitle: 'DRAM MB/s = (W+R) × llc_weight (LLC 없으면 W+R)', sort: (b: BufferRow) => b.dramMBs,
      render: (b: BufferRow) => <span className="mono" style={b.llc ? { color: LEVER_COLOR.llc.text, fontWeight: 700 } : undefined}>{b.dramMBs ?? '—'}</span> }] : []),
    { key: 'note', label: 'Note', width: hasLlc ? 216 : 256, title: (b) => b.note, render: (b) => <span className="faint">{b.enabled ? '' : '[off] '}{b.note}</span> },
  ]
  const ipCols: Column<IpModel>[] = [
    { key: 'seq', label: '#', width: 40, align: 'right', headTitle: 'Sequence 순서 — 기본 정렬', sort: (i) => seqKey(i.pid), render: (i) => <span className="mono faint">{seqOrder.has(i.pid) ? seqKey(i.pid) + 1 : '—'}</span> },
    { key: 'lane', label: 'Lane', width: 90, sort: (i) => i.lane, render: (i) => LANE_LABEL[i.lane] },
    { key: 'ip', label: 'IP / SW', width: 120, sort: (i) => i.label, render: (i) => <b>{i.label}</b> },
    ...(ipLevers ? [{ key: 'lever', label: 'Lever', width: 96, headTitle: 'Memory power lever: LLC 상주 buffer · 압축 buffer · vOTF 연결 (lever가 있는 variant에서만 표시)', sort: (i: IpModel) => ipPills(i.levers).length || null,
      title: (i: IpModel) => ipPills(i.levers).map((p) => p.title ?? p.text).join('\n'), render: (i: IpModel) => <LeverTags pills={ipPills(i.levers)} empty="" /> }] : []),
    { key: 'in', label: 'In (처리)', width: 100, sort: (i) => i.inSize || null, render: (i) => <span className="mono">{i.inSize || '—'}</span> },
    { key: 'out', label: 'Out (WDMA)', width: 170, sort: (i) => i.outSizes.join(',') || null, render: (i) => <span className="mono">{i.outSizes.join(' / ') || '—'}</span> },
    { key: 'ops', label: 'Ops', width: 150, sort: (i) => i.ops.join(',') || null, render: (i) => i.ops.join(' · ') || '—' },
    { key: 'mode', label: 'Mode', width: 110, sort: (i) => i.mode ?? null, title: (i) => i.mode, render: (i) => i.mode ?? '—' },
    { key: 'rd', label: 'RDMA', width: 58, align: 'right', sort: (i) => i.ports.filter((p) => p.dir === 'in' && p.via !== 'OTF' && p.via !== 'ctrl').length, render: (i) => i.ports.filter((p) => p.dir === 'in' && p.via !== 'OTF' && p.via !== 'ctrl').length },
    { key: 'wr', label: 'WDMA', width: 58, align: 'right', sort: (i) => i.ports.filter((p) => p.dir === 'out' && p.via !== 'OTF' && p.via !== 'ctrl').length, render: (i) => i.ports.filter((p) => p.dir === 'out' && p.via !== 'OTF' && p.via !== 'ctrl').length },
    ...(ipBwQ.data?.rows.length ? ([['read', 'R'], ['write', 'W']] as const).map(([k, l]): Column<IpModel> => ({
      key: `bw_${k}`, label: `${l} MB/s 예측${hasMeasBw ? ' · 실측' : ''}`, width: hasMeasBw ? 150 : 90, align: 'right' as const, firstDir: -1 as const,
      headTitle: `${k === 'read' ? 'Read' : 'Write'} BW — 예측 = 최신 simulation의 DMA port 합 (IP 단위) · 실측 = IP 단위 측정 (DMA별 측정 아님) · Δ = (예측 − 실측) / 실측`,
      sort: (i) => ipBw.get(i.pid)?.pred[k] ?? null,
      render: (i) => { const b = ipBw.get(i.pid); if (!b) return <span className="faint">—</span>
        const m = b.meas?.[k], d = b.delta_pct?.[k]
        return <span className="mono">{b.pred[k] ? num(b.pred[k], 0) : '0'}{m != null && <span className="faint"> · {num(m, 0)}</span>}
          {d != null && <span className={`badge ${errClass(d)}`} style={{ marginLeft: 4 }}>{d > 0 ? '+' : ''}{num(d, 0)}%</span>}</span> } })) : []),
    ...(hasMeasBw ? [{ key: 'bw_total', label: 'R+W Δ', width: 70, align: 'right' as const, headTitle: '실측이 total만 있으면 R+W 합으로 비교', sort: (i: IpModel) => ipBw.get(i.pid)?.delta_pct?.total ?? null,
      render: (i: IpModel) => { const d = ipBw.get(i.pid)?.delta_pct?.total; return d == null ? <span className="faint">—</span> : <span className={`badge ${errClass(d)}`}>{d > 0 ? '+' : ''}{num(d, 0)}%</span> } }] : []),
    { key: 'start', label: '+start ms', width: 80, align: 'right', sort: (i) => timing?.get(i.pid)?.offset ?? null, render: (i) => <span className="mono">{num(timing?.get(i.pid)?.offset, 2) ?? '—'}</span> },
    { key: 'dur', label: 'dur ms', width: 70, align: 'right', sort: (i) => timing?.get(i.pid)?.dur ?? i.sw?.mean ?? null, render: (i) => <span className="mono">{num(timing?.get(i.pid)?.dur, 2) ?? (i.sw?.mean !== undefined ? `${i.sw.mean}*` : '—')}</span> },
    { key: 'flags', label: 'Config', width: ipLevers ? 164 : 260, title: (i) => i.flags.map(([k, v]) => `${k}=${v}`).join(' · '), render: (i) => <span className="faint">{i.flags.map(([k, v]) => `${k}=${v}`).join(' · ')}</span> },
  ]
  const onIpRow = (i: IpModel) => selectNode(i.viewId)
  const nodeTip = (id: string, pinned: boolean) => {
    if (id.startsWith('buf:')) { const b = model?.buffers.find((x) => `buf:${x.name}` === id); return b ? <BufferTooltip b={b} /> : null }
    const ip = model?.byPid.get(pipelineIdOf(id))
    return ip ? <IpTooltip ip={ip} timing={timing?.get(ip.pid)} expanded={pinned} /> : null
  }
  const st: StageTiming | undefined = selectedPid ? timing?.get(selectedPid) : undefined

  return (
    <PageLayout id="pipeline" wide={wide}
      top={<>
      <div className="toolbar">
        {lens !== 'ip' && <div className="seg" role="group" aria-label="화면 구성">
          {([['split', '나란히'], ['graph', 'Pipeline'], ['timing', 'Timing']] as [Mode, string][]).map(([k, l]) =>
            <button key={k} aria-pressed={mode === k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}
        </div>}
        {lens === 'ip' && drillFrom && <button className="btn" onClick={() => window.history.back()}
          title="IP 내부 보기 전 화면으로 (브라우저 뒤로가기와 같음)">← {LENS.find((l) => l.id === drillFrom.lens)?.label ?? '이전'} 보기로</button>}
        <div className="seg" role="group" aria-label="보기 관점">
          {LENS.map((l) => <button key={l.id} className={lens === l.id ? 'on' : ''} onClick={() => setLens(l.id)} title={l.hint}>{l.label}</button>)}
        </div>
        {lensInfo && <InfoTip label={`${lensInfo.label} 설명`}>{lensInfo.hint}</InfoTip>}
        {lens !== 'ip' && lens !== 'sim' && <label className="muted" style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={showSw} onChange={(e) => setShowSw(e.target.checked)} />SW task</label>}
        {notes.map((n) => <span key={n.id} className={`chip mode-${n.tone}`} title={n.detail}>{n.label}</span>)}
        <span className="grow" />
        {variant && <PowerChip scenarioId={scenario} variantId={variant} project={ctx.project}
          onEvidence={() => ctx.navigate('calibration', { scenario, m: undefined })} />}
        {view && <><span className="chip">{view.summary.subtitle}</span><span className="chip">period {view.summary.period_ms} ms</span>
          {model && <span className="chip" title={`특성화된 buffer W+R 합계 (압축 ratio 적용) · size 미정 ${model.unknownBuffers}개 제외`}>DMA {num(model.totalMBs, 0)} MB/s</span>}
          {model && model.levers.llc > 0 && <span className="chip lv-sum" title="LLC 적용 후 DRAM traffic = Σ (W+R) × llc_weight">DRAM {num(model.totalDramMBs, 0)} MB/s</span>}
          {model && <span className="chip" title="이 variant에서 켜진 memory power lever (buffer / 연결 수)">
            <span className="lv-row">{model.levers.llc > 0 && <LeverTag k="llc" text={`LLC ${model.levers.llc}`} />}{model.levers.sbwc > 0 && <LeverTag k="sbwc" text={`SBWC ${model.levers.sbwc}`} />}
              {model.levers.votf > 0 && <LeverTag k="votf" text={`vOTF ${model.levers.votf}`} />}{!model.levers.llc && !model.levers.sbwc && !model.levers.votf && <span className="faint">LLC · SBWC · vOTF 없음</span>}</span></span>}</>}
        <button className="btn" onClick={() => ctx.navigate('compare', { items: formatItems(addItem(parseItems(loadCompareSet()), { scenario, variant })), variants: undefined })}>Compare에 추가</button>
      </div>
      {graph && lens === 'dma' && mode !== 'timing' && <div className="facet-row">
        <span className="faint" style={{ fontSize: 12, marginRight: 4 }}>그룹 접기</span>
        {graph.groups.map((g) => (
          <button key={g.id} className={`grp-chip ${collapsed.has(g.id) ? 'off' : ''}`} onClick={() => setCollapsed((c) => { const s = new Set(c); if (s.has(g.id)) s.delete(g.id); else s.add(g.id); return s })}>{g.label} · {g.count}</button>
        ))}
      </div>}
      </>}
      main={lens === 'ip' ? (model ? <IpInternalView model={model} selectedPid={selectedPid} onSelect={selectNode} />
        : <div className="empty">{viewQ.error ?? '불러오는 중…'}</div>) :
      <div className="workspace" ref={workRef}>
        {mode !== 'timing' && <section className="panel pane" data-ink={darkDiagram && lens === 'sequence' ? 'sequence' : undefined}
          style={{ flex: mode === 'split' ? `0 0 ${split}%` : '1 1 auto' }}>
          <div className="pane-head"><h2>{lens === 'dma' ? 'DMA · Memory' : lens === 'sim' ? 'Sim 입력' : 'Sequence'}</h2>
            {lens === 'sequence' && trace && <span className="faint" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>timing: {evidenceSource(trace)}</span>}{legend}</div>
          <div className="pane-body" ref={paneRef}>
            {lens === 'sim' ? <SimInputsView data={simQ.data ?? null} error={simQ.error} loading={simQ.loading} selected={selectedPid}
              onSelect={(nodeId) => { const ip = model?.byPid.get(nodeId); selectNode(ip ? ip.viewId : null) }} /> : <>
            {viewQ.error && <div className="err" style={{ margin: 12 }}>{viewQ.error}</div>}
            {lens === 'dma' && layoutErr && <div className="err" style={{ margin: 12 }}>Layout 실패: {layoutErr}</div>}
            {(viewQ.loading || (!layout && !layoutErr && !viewQ.error)) && <div className="empty">Layout 계산 중…</div>}
            {layout && !viewQ.error && <GraphView layout={layout} manualView={manualView} focusLinks={focusLinks && lens === 'sequence'} selected={selected} related={related} onSelect={selectNode} showOps={false} tooltip={nodeTip}
              onToggleGroup={(g) => setCollapsed((c) => { const s = new Set(c); if (s.has(g)) s.delete(g); else s.add(g); return s })} />}
            </>}
          </div>
        </section>}
        {mode === 'split' && <Resizer axis="x" label="Pipeline | Timing 폭" onStart={() => { splitBase.current = split }} onResize={onSplit} onReset={() => setSplit(50)} />}
        {mode !== 'graph' && <section className="panel pane" data-ink={darkDiagram && tview === 'trace' ? 'trace' : undefined}
          style={{ flex: '1 1 0' }}>
          <div className="pane-head">
            <h2>Timing</h2>
            <div className="seg sm" role="group" aria-label="Timing 보기">
              <button className={tview === 'trace' ? 'on' : ''} onClick={() => setTview('trace')}>Trace</button>
              <button className={tview === 'cadence' ? 'on' : ''} onClick={() => setTview('cadence')}>주기 · 지연</button>
              <button className={tview === 'compare' ? 'on' : ''} onClick={() => setTview('compare')} disabled={!canCompare}
                title={canCompare ? '예측(simulation) trace와 실측 trace를 IP·출력 stream별로 비교' : '예측 trace와 실측 trace가 모두 있어야 합니다'}>예측 ↔ 실측</button>
            </div>
            {selectedTrace && tview !== 'compare' && <span className={`badge src-${evidenceSource(selectedTrace)}`}>{evidenceSource(selectedTrace)}</span>}
            {traces.length > 0 && tview !== 'compare' && <select value={selectedTrace?.id ?? ''} onChange={(e) => { setTraceId(e.target.value); setSlice(null) }} aria-label="timing evidence" style={{ minWidth: 0, flex: '0 1 300px' }}>
              {traces.map((t) => <option key={t.id} value={t.id}>{`${evidenceSource(t)} · ${traceIndex(t).frame_values}f · ${t.id}`}</option>)}
            </select>}
            <span className="grow" />
            {trace && <TraceCondition ev={trace} />}
            <button className="btn tb-mini" disabled={!variant} onClick={() => ctx.navigate('timing', { scenario, variant })}
              style={{ whiteSpace: 'nowrap' }} title="예측 조건(SW 통계 · CPU · 처리량 · margin · DVFS override …)은 Timing Budget에서 정하고 실행 · Sim evidence 저장 · 예측 등록">조건 설정 →</button>
          </div>
          {timeline && <TimingContextStrip timeline={timeline} view={view} fps={fps} laneOfPid={laneOfPid} notes={notes}
            extra={<>{slice ? <span className="chip" title="선택한 slice">선택 {slice.label}{slice.frame !== null ? ` · f${slice.frame}` : ''}</span> : null}
              <span className="grow" />
              {/* same controls in every Timing view: color and legend apply to both, Flow only draws in Trace */}
            <span className="timing-opts">
              {colorBy === 'frame' && <FrameColorLegend dark={darkDiagram && tview === 'trace'} />}
              <select value={colorBy} onChange={(e) => setColorBy(e.target.value as 'group' | 'frame')} aria-label="색 기준" title="frame × 분류: 같은 frame = 같은 색 계열, RT·NRT·M2M·SW = 명도·무늬로 구분 (RT(N+1)과 NRT(N) 중첩이 보임)">
                <option value="frame">색: frame × 분류</option><option value="group">색: stage</option></select>
              <label className="muted" style={{ fontSize: 12, display: 'flex', gap: 5, whiteSpace: 'nowrap', opacity: tview === 'trace' ? 1 : 0.45 }} title={tview === 'trace' ? 'slice 간 의존 화살표' : 'Trace 보기에서만 표시'}>
                <input type="checkbox" checked={showFlows} disabled={tview !== 'trace'} onChange={(e) => setShowFlows(e.target.checked)} />Flow</label>
            </span>
            </>} />}
          <div className="pane-body">
            {/* the comparison reads its own two traces: the Trace tab's detail neither gates nor fails it */}
            {(evidenceQ.error || (tview !== 'compare' && detailQ.error)) && <div className="err">{evidenceQ.error || detailQ.error}</div>}
            {(evidenceQ.loading || (selectedTrace && tview !== 'compare' && detailQ.loading)) && <div className="empty">Evidence 불러오는 중…</div>}
            {!evidenceQ.loading && !selectedTrace && <div className="empty">이 variant에는 timeline event가 있는 evidence가 없습니다. Timing Budget에서 조건을 정하고 “Sim evidence 저장”하거나 Camera Profiling에서 trace를 import하세요.</div>}
            {timeline && tview === 'trace' && <TimelineView timeline={timeline} selectedSlice={slice?.id ?? null} colorBy={colorBy}
              highlightNode={slice ? null : highlightPid} showFlows={showFlows} onSelect={selectSlice} dark={darkDiagram} focusLinks={focusLinks} />}
            {tview === 'compare' && canCompare && <div style={{ overflow: 'auto', padding: 12 }}><TimingCompare traces={traces} view={view} fps={fps} laneOfPid={laneOfPid}
              onPickPid={(pid) => { const ip = model?.byPid.get(pid); if (ip) selectNode(ip.viewId) }} /></div>}
            {selectedTrace && tview === 'compare' && !canCompare && <div className="empty">예측(simulation) trace와 실측 trace가 모두 있어야 비교할 수 있습니다.</div>}
            {timeline && tview === 'cadence' && <CadenceView timeline={timeline} view={view} fps={fps} laneOfPid={laneOfPid} colorBy={colorBy}
              picked={slice && slice.frame !== null && slice.nodeId ? { frame: slice.frame, lane: laneOfPid(pipelineIdOf(slice.nodeId.replace(/^stage:/, ''))) ?? '' } : null}
              onPick={(f, lane) => selectSlice(timeline.slices.filter((x) => x.frame === f && x.nodeId && laneOfPid(pipelineIdOf(x.nodeId.replace(/^stage:/, ''))) === lane).sort((a, b) => a.start - b.start)[0] ?? null)} />}
          </div>
        </section>}
      </div>
      }
      bottomTabs={lens === 'ip' ? undefined : [
        { id: 'sel', label: <>선택 상세{selectedIp ? <span className="tab-note"> · {selectedIp.label}</span> : selectedBuf ? <span className="tab-note"> · {selectedBuf.name}</span> : slice ? <span className="tab-note"> · {slice.label}</span> : null}</>, content: (
        <div className="sel-grid">
          <div>
            <h5>Timing slice</h5>
            {slice ? <>
              <div className="kv"><span>Name</span><span className="mono">{slice.label}{slice.frame !== null ? ` · f${slice.frame}` : ''}</span></div>
              <div className="kv"><span>Track</span><span>{slice.group} › {timeline?.groups.flatMap((g) => g.tracks).find((t) => t.id === slice.track)?.name}</span></div>
              <div className="kv"><span>Start / Duration</span><span className="mono">{num(slice.start, 3)} / {num(slice.end - slice.start, 3)} ms</span></div>
              {st && <div className="kv"><span>frame 기준 평균</span><span className="mono">+{num(st.offset, 2)} · {num(st.dur, 2)} ms ({num(st.durMin, 2)}–{num(st.durMax, 2)}, n{st.n})</span></div>}
              <h5 style={{ marginTop: 10 }}>Flows</h5>
              <div style={{ fontSize: 13, lineHeight: 1.8 }}>
                {flowsOf('in').map((s) => <div key={`i${s.id}`}><span className="faint">Preceding</span> · <button type="button" className="link-btn a-like" onClick={() => selectSlice(s)}>{s.label} f{s.frame}</button></div>)}
                {flowsOf('out').map((s) => <div key={`o${s.id}`}><span className="faint">Following</span> · <button type="button" className="link-btn a-like" onClick={() => selectSlice(s)}>{s.label} f{s.frame}</button></div>)}
                {!flowsOf('in').length && !flowsOf('out').length && <span className="faint">연결된 flow 없음</span>}
              </div>
            </> : <div className="faint" style={{ fontSize: 13 }}>timing slice 또는 그래프 노드를 선택하세요.</div>}
          </div>
          <div>
            <h5>{selectedBuf ? `Buffer · ${selectedBuf.name}` : `IP ${selectedIp ? `· ${selectedIp.label}` : ''}`}</h5>
            {selectedBuf ? <>
              <div className="kv"><span>Type</span><span>{selectedBuf.kind}{selectedBuf.enabled ? '' : ' · off'}</span></div>
              <div className="kv"><span>Producer → Consumer</span><span>{selectedBuf.producer} → {selectedBuf.consumers.join(', ') || '—'}</span></div>
              <div className="kv"><span>WDMA</span><span className="mono">{selectedBuf.wPorts.join(', ') || '—'}</span></div>
              <div className="kv"><span>RDMA</span><span className="mono">{selectedBuf.rPorts.join(', ') || '—'}</span></div>
              <div className="kv"><span>Size / fmt</span><span className="mono">{memoryText({ width: selectedBuf.width, height: selectedBuf.height, format: selectedBuf.format, bitdepth: selectedBuf.bit, compression: selectedBuf.comp }) || '미정'}</span></div>
              <div className="kv"><span>MB/f · W / R MB/s</span><span className="mono">{selectedBuf.mbFrame?.toFixed(2) ?? '—'} · {selectedBuf.wMBs ?? '—'} / {selectedBuf.rMBs ?? '—'}</span></div>
              <div className="kv"><span>Power lever</span><span><LeverTags pills={bufferPills(selectedBuf)} empty="없음 (DRAM · 무압축)" /></span></div>
              {selectedBuf.compression.on && <div className="kv"><span>압축</span><span className="mono">{compDetail(selectedBuf.compression)}{selectedBuf.mbRaw !== null ? ` · 무압축 ${num(selectedBuf.mbRaw, 2)} MB/f` : ''}</span></div>}
              {selectedBuf.llc && <div className="kv"><span>LLC · DRAM MB/s</span><span className="mono">{llcDetail(selectedBuf.llc)} · {selectedBuf.dramMBs ?? '—'}</span></div>}
              {selectedBuf.note && <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>{selectedBuf.note}</div>}
            </> : selectedIp ? <>
              <div className="workflow-actions">
                <button className="btn" onClick={() => ctx.navigate('whatif', { whatif_target: 'ip_mode', whatif_node: selectedIp.pid, whatif_ip: selectedIp.ipRef ?? undefined })}>Mode 실험</button>
                <button className="btn" onClick={() => ctx.navigate('whatif', { whatif_target: 'chain_size', whatif_node: selectedIp.pid, whatif_ip: selectedIp.ipRef ?? undefined })}>Crop · scale 실험</button>
                <button className="btn" onClick={() => ctx.navigate('whatif', { whatif_target: 'sensor_mode', whatif_node: selectedIp.pid, whatif_ip: selectedIp.ipRef ?? undefined })}>센서 지원 확인</button>
              </div>
              <div className="kv"><span>Lane</span><span>{LANE_LABEL[selectedIp.lane]}</span></div>
              <div className="kv"><span>In → Out</span><span className="mono">{selectedIp.inSize || '—'} → {selectedIp.outSizes.join(' / ') || '—'}</span></div>
              {selectedIp.ops.length > 0 && <div className="kv"><span>Ops</span><span>{selectedIp.ops.join(' · ')}</span></div>}
              {ipPills(selectedIp.levers).length > 0 && <div className="kv"><span>Power lever</span><span><LeverTags pills={ipPills(selectedIp.levers)} /></span></div>}
              {selectedIp.mode && <div className="kv"><span>Mode</span><span className="mono">{selectedIp.mode}</span></div>}
              {selectedIp.sw && <div className="kv"><span>SW time (정의)</span><span className="mono">{selectedIp.sw.mean} ms ({selectedIp.sw.min}–{selectedIp.sw.max}) · {selectedIp.sw.source}</span></div>}
              {selectedIp.flags.map(([k, v]) => <div key={k} className="kv"><span>{k}</span><span className="mono">{v}</span></div>)}
              <button type="button" className="link-btn a-like" style={{ fontSize: 12 }} onClick={() => openIpInternal()}>IP 내부 보기 →</button>
            </> : <span className="faint" style={{ fontSize: 13 }}>그래프 노드, timing slice, 표 행 중 하나를 선택하면 서로 연동됩니다.</span>}
          </div>
          <div style={{ borderRight: 0 }}>
            <h5>Ports {selectedIp ? `· ${selectedIp.ports.length}` : ''}</h5>
            {selectedIp ? selectedIp.ports.map((p, i) => (
              <div key={i} className="kv"><span>{p.dir === 'in' ? '←' : '→'} <span className="mono">{p.port}</span> <span className="faint">({p.votf ? 'vOTF' : p.via}{p.buffer ? ` · ${p.buffer}` : ''})</span>
                {p.llc && <> <LeverTag k="llc" text={p.llc.label} /></>}{p.buffer && model?.buffers.find((b) => b.name === p.buffer)?.compression.on && <> <LeverTag k="sbwc" text={model.buffers.find((b) => b.name === p.buffer)!.compression.label} /></>}</span>
                <span className="mono">{[p.size, p.format, p.bit ? `${p.bit}b` : ''].filter(Boolean).join(' ') || p.peer || ''}</span></div>
            )) : <span className="faint" style={{ fontSize: 13 }}>—</span>}
          </div>
        </div>
        ) },
        { id: 'dma', label: <>DMA · Buffer <span className="tab-note">{model?.buffers.length ?? 0} · {num(model?.totalMBs, 0) ?? 0} MB/s</span></>, content: (
        <div className="table-scroll" style={{ height: '100%' }}>
          {model && <DataTable id="pipeline.dma" columns={bufCols} rows={bufsBySeq} rowKey={(b) => b.name}
            rowClass={(b) => `${selected === `buf:${b.name}` ? 'sel' : ''} ${b.enabled ? (b.llc ? 'row-llc' : b.compression.on ? 'row-sbwc' : '') : 'row-off'}`} onRowClick={(b) => selectNode(`buf:${b.name}`)} />}
        </div>
        ) },
        { id: 'ips', label: <>IP In/Out · Timing <span className="tab-note">{model?.ips.length ?? 0}</span></>, content: (
        <div className="table-scroll" style={{ height: '100%' }}>
          {model && <DataTable id="pipeline.ips" columns={ipCols} rows={ipsBySeq} rowKey={(i) => i.pid} onRowClick={onIpRow}
            rowClass={(i) => (i.pid === selectedPid ? 'sel' : '')} />}
          <div className="faint" style={{ fontSize: 'var(--fs-caption)', padding: '6px 12px', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span># = Sequence 순서 (기본 정렬) · +start = frame의 sensor readout 시작 기준 평균 · * = trace 없음, 정의된 SW time(assumed)</span>
            {ipBwQ.data?.simulation && <span>· BW 예측 = {ipBwQ.data.simulation.id} ({dayOf(ipBwQ.data.simulation.at)})</span>}
            {ipBwQ.data && ipBwQ.data.measurements.length > 0 ? <label>· 실측 IP BW <select className="input" style={{ padding: '1px 4px', fontSize: 'var(--fs-caption)' }} value={bwMeas || ipBwQ.data.measurement?.id || ''} onChange={(e) => setBwMeas(e.target.value)}>
              {ipBwQ.data.measurements.map((m) => <option key={m.id} value={m.id}>{dayOf(m.at)} · {m.synthetic ? '합성' : '실측'} · {m.id}</option>)}</select> (IP 단위 측정 · DMA별 아님 · Δ = (예측−실측)/실측)</label>
              : ipBwQ.data && <span>· IP별 실측 BW 없음 (metric_observations bandwidth.read/write · scope ip를 import하면 비교 열이 생김)</span>}
            {(ipBwQ.data?.unmatched.length ?? 0) > 0 && <span title={ipBwQ.data!.unmatched.map((u) => `${u.ref}: R ${u.read ?? '—'} · W ${u.write ?? '—'} · total ${u.total ?? '—'} MB/s (node id / HW 이름과 불일치)`).join('\n')}>· 매칭 안 된 실측 IP {ipBwQ.data!.unmatched.length}</span>}
            {ipBwQ.data?.comparability && <span className={`badge ${ipBwQ.data.comparability.equivalent ? 'v-ok' : 'v-warn'}`} title={ipBwQ.data.comparability.reasons.join('\n') || '같은 SW · fps · 실기기 측정 (mean 대 mean)'}>
              {ipBwQ.data.comparability.equivalent ? '동등 조건 비교' : `참고 비교 — ${ipBwQ.data.comparability.reasons[0]}${ipBwQ.data.comparability.reasons.length > 1 ? ` 외 ${ipBwQ.data.comparability.reasons.length - 1}` : ''}`}</span>}
            {ipBwQ.error && <span className="err" style={{ margin: 0, padding: '1px 6px' }}>IP BW 조회 실패 (실측 없음 아님): {ipBwQ.error}</span>}
          </div>
        </div>
        ) },
      ]} />
  )
}
