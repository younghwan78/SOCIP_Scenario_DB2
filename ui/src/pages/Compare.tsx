import './Selection.css'
import { useMemo, useState, type ReactNode } from 'react'
import type { Ctx } from '../App'
import { CandidateReview } from '../components/CandidateReview'
import { api, evidenceDetail, traceIndex, type Dict, type EvidenceSummary, type ScenarioDef, type VariantRow, type ViewResponse } from '../lib/api'

import { useAsync } from '../lib/route'
import { MISSING, evidenceSource, valueText, varyingKeys } from '../lib/conditions'
import { formatItems, type CompareItem } from '../lib/projects'
import { useCompareSet } from '../lib/useCompareSet'
import { insights, itemLabels, nodeIps, nodeSizes, pixels, type Insight } from '../lib/compare'
import { memoryText } from '../lib/graph'
import { buildModel, trafficByIp, type PipelineModel } from '../lib/model'
import { libraryApi } from '../lib/library'
import { LeverTags, variantPills } from '../components/LeverTag'
import { buildTimeline } from '../lib/timeline'
import { analyse, type CadenceResult } from '../lib/cadence'
import { SEVERITY_RANK } from '../lib/defaults'
import { toRows } from '../components/Picker'
import { PageLayout, usePref } from '../components/Layout'
import { DataTable, type Column, type RowGroup, type SortValue } from '../components/DataTable'
import { Bars, BoxPlot, SERIES, StackedBars } from '../components/Charts'
import { PowerDeltaTable, PowerStack, type PowerRow } from '../components/PowerModelCharts'
import { cpuSource, mifSummary, powerModelParts } from '../lib/powerModel'
import { CompareSummary, type Driver, type ItemInfo, type MetricRow } from '../components/CompareSummary'
import { archApi, type BoardRow } from '../lib/archExplore'
import { useBatteries, useBattery } from '../lib/battery'
import { runPreview } from '../lib/simRun'
import { useSimRuns } from '../lib/useSimRuns'
import { SimSaveLine } from '../components/SimSave'
import { Card } from '../components/ui/Card'
import { SectionNav } from '../components/SectionNav'
import { CpuDiffView } from '../components/CpuDiff'
import { pickCpuSide, storedCpuPower } from '../lib/cpuDiff'
import { CAT_LABEL, CONDITION_LABEL, calibrationApi, type Category, type MeasDetail } from '../lib/calibration'
import { Busy, ErrorState } from '../components/StatusViews'
import { num as fnum } from '../lib/format'

/** A column whose trace detail failed (deleted evidence, 404): shown as that column's error. */
type TraceFailure = { id: string; failed: string }

const KPI_FIELDS: [string, string, string][] = [
  ['Total power', 'total_power_mw', 'mW'], ['Core power', 'core_power_mw', 'mW'], ['BW power', 'bw_power_mw', 'mW'],
  ['Total BW', 'total_bw_mbs', 'MB/s'], ['Frame latency', 'frame_latency_ms', 'ms'], ['HW time max', 'hw_time_max_ms', 'ms'], ['Effective fps', 'fps_effective', 'fps'],
]

/** CMP-03: registered prediction → the KPI fields Compare uses (core = CPU + IP; fps only when timing holds). */
export function predictionKpi(p: BoardRow): Dict {
  return {
    total_power_mw: p.power.total_mw, core_power_mw: p.power.cpu_mw + p.power.hw_mw, bw_power_mw: p.power.bw_mw,
    total_bw_mbs: p.bw_mbs, fps_effective: p.verdict === 'fail' ? null : p.fps,
    frame_latency_ms: p.verdict_detail?.latency?.video_ms ?? null,
  }
}

/** Short source label of a KPI / power value; two values are compared (Δ) only when their labels match. */
export function srcLabel(source: string | null): string | null {
  if (!source) return null
  if (source.startsWith('등록 예측 (')) return '등록 예측'
  return ({ measured: '실측', calculated: 'Sim 저장', synthetic: '합성', assumed: '가정', '재계산 (즉석)': '즉석 계산', 'Sim evidence (저장)': 'Sim 저장' } as Record<string, string>)[source] ?? source
}

export function kpiNumber(v: unknown): number | null {
  if (typeof v === 'number') return v
  if (v && typeof v === 'object') for (const k of ['mean', 'value', 'p50']) { const x = (v as Dict)[k]; if (typeof x === 'number') return x }
  return null
}

export function transfers(view: ViewResponse | undefined): Map<string, string> {
  const out = new Map<string, string>()
  if (!view) return out
  const label = new Map(view.nodes.map((n) => [n.data.id, n.data.label]))
  for (const { data: e } of view.edges) {
    if (e.flow_type === 'vOTF') { out.set(`${label.get(e.source) ?? e.source} → vOTF → ${label.get(e.target) ?? e.target}`, 'vOTF'); continue }
    if (e.flow_type !== 'M2M') continue
    const llc = e.placement?.llc_allocated === true ? `LLC${e.placement.llc_weight ? ` ×${e.placement.llc_weight}` : ''}` : ''
    out.set(`${label.get(e.source) ?? e.source} → ${e.buffer_ref ?? '?'} → ${label.get(e.target) ?? e.target}`, [memoryText(e.memory), llc].filter(Boolean).join(' · ') || '✓')
  }
  return out
}

function pickEvidence(items: EvidenceSummary[]): EvidenceSummary | undefined {
  const rank = { measured: 0, calculated: 1, synthetic: 2, assumed: 3 }
  return [...items].filter((e) => e.kpi && Object.keys(e.kpi).length).sort((a, b) => rank[evidenceSource(a)] - rank[evidenceSource(b)])[0]
}
function pickTrace(items: EvidenceSummary[]): EvidenceSummary | undefined {
  const score = (e: EvidenceSummary) => { const t = traceIndex(e); return (t.nodes.some((n) => /^(panel|dpu|mfc)/.test(n)) ? 1000 : 0) + t.frame_values }
  return items.filter((e) => traceIndex(e).events > 3).sort((a, b) => score(b) - score(a))[0]
}

interface Item { id: string; section: string; label: ReactNode; sortLabel: string; values: (string | null)[]; nums: (number | null)[]; cls: string[] }

const num = (s: string | null): number | null => { if (s === null) return null; const m = s.replace(/,/g, '').match(/-?\d+(\.\d+)?/); return m ? Number(m[0]) : null }


export function ComparePage({ ctx }: { ctx: Ctx }) {
  const { items: cItems, clear: clearSet } = useCompareSet(ctx)
  const ids = cItems.map((it) => `${it.scenario}~${it.variant}`)
  const key = ids.join(',')
  const battery = useBattery(ctx.project, ctx.params.cfg)
  const catOf = (s: string) => ctx.allCatalog.find((c) => c.scenario_id === s)
  const projectBat = useBatteries(cItems.map((it) => catOf(it.scenario)?.project_id))
  const batteries = cItems.map((it) => projectBat[catOf(it.scenario)?.project_id ?? ''] ?? battery)
  const scnIds = [...new Set(cItems.map((it) => it.scenario))]
  const scnKey = scnIds.join(',')
  const variantsQ = useAsync(() => Promise.all(scnIds.map((s) => api.variants(s).then((r) => [s, r.items] as const))), [scnKey])
  const scnQ = useAsync(() => Promise.all(scnIds.map((s) => api.scenario(s).catch(() => null).then((d) => [s, d] as const))), [scnKey])
  const scnDef = (s: string): ScenarioDef | null | undefined => scnQ.data?.find(([k]) => k === s)?.[1]
  const viewsQ = useAsync(() => Promise.all(cItems.map((it) => api.view(it.scenario, it.variant, 1))), [key])
  const detailsQ = useAsync(() => Promise.all(cItems.map((it) => api.variant(it.scenario, it.variant))), [key])
  const [evTick, setEvTick] = useState(0)
  const evQ = useAsync(() => Promise.all(cItems.map((it) => api.evidenceList(it.scenario, it.variant, catOf(it.scenario)?.project_id).then((r) => r.items))), [key, ctx.allCatalog.length, evTick])
  const picked = (evQ.data ?? []).map((items) => pickTrace(items))
  const traceIds = picked.map((t) => t?.id)
  // each column reads its own trace: one missing evidence (404) marks that column, the others keep their timing
  const traceQ = useAsync(() => Promise.all(traceIds.map((id) => (id
    ? evidenceDetail({ id, yaml_sha256: picked.find((t) => t?.id === id)?.yaml_sha256 }).catch((e: unknown): TraceFailure => ({ id, failed: e instanceof Error ? e.message : String(e) }))
    : Promise.resolve(undefined)))), [key, JSON.stringify(picked.map((t) => t && [t.id, t.yaml_sha256]))])
  const traceErrors = (traceQ.data ?? []).flatMap((t, i) => (t && 'failed' in t ? [`${cItems[i].scenario} · ${cItems[i].variant}: trace ${t.id} — ${t.failed}`] : []))
  const [onlyDiff, setOnlyDiff] = usePref('compare.onlyDiff', true)
  const [orient, setOrient] = usePref<'items' | 'variants'>('compare.orient', 'items')
  const [show, setShow] = usePref<'both' | 'table' | 'plot'>('compare.show', 'both')
  const simRuns = useSimRuns()
  const sims = simRuns.sims
  // evidence: measured/registered KPI first (mixed sources) · sim: every column from the same simulation model
  // pred (CMP-03): the registered (current) prediction of each variant — the number reported to the customer
  const [kpiMode, setKpiMode] = usePref<'evidence' | 'sim' | 'pred'>('compare.kpi', 'evidence')
  const predQ = useAsync(() => (kpiMode !== 'pred' ? Promise.resolve(null)
    : Promise.all([...new Set(cItems.map((it) => it.scenario))].map((s) => archApi.board(s).then((r) => r.rows).catch(() => [] as BoardRow[])))
      .then((all) => new Map(all.flat().filter((r) => r.status === 'current').map((r) => [`${r.scenario_id}~${r.variant_id}`, r])))), [key, kpiMode])

  const rows = useMemo(() => new Map((variantsQ.data ?? []).map(([s, items]) => [s, toRows(catOf(s), items)])), [variantsQ.data, ctx.allCatalog]) // eslint-disable-line react-hooks/exhaustive-deps
  const selected = cItems.map((it): VariantRow => rows.get(it.scenario)?.find((r) => r.variant_id === it.variant)
    ?? { project_id: catOf(it.scenario)?.project_id ?? '', scenario_id: it.scenario, variant_id: it.variant, design_conditions: {} })
  const missing = variantsQ.data ? cItems.filter((it) => !rows.get(it.scenario)?.some((r) => r.variant_id === it.variant)).map((it) => `${it.scenario} · ${it.variant}`) : []
  const itemLbl = itemLabels(cItems, ctx.allCatalog, ctx.projects)
  const labels: Record<string, string> = Object.fromEntries(itemLbl.map((l) => [l.key, l.short]))
  const { varying, constant } = useMemo(() => varyingKeys(selected), [selected])
  const condKeys = onlyDiff ? varying : [...varying, ...Object.keys(constant)]
  const trans = (viewsQ.data ?? []).map((v) => transfers(v))
  const transKeys = [...new Set(trans.flatMap((t) => [...t.keys()]))].sort()
  const shownTrans = transKeys.filter((k) => !onlyDiff || new Set(trans.map((t) => t.get(k) ?? MISSING)).size > 1)
  const evidence = (evQ.data ?? []).map((items) => pickEvidence(items))
  // SoC compression catalog per item (SBWC comp_ratio — same basis as Pipeline / simulation)
  const socQ = useAsync(() => libraryApi.socs().catch(() => null), [])
  const compOf = (s: string) => socQ.data?.items.find((x) => x.id === catOf(s)?.soc_ref)?.compression_modes ?? null
  const models: (PipelineModel | null)[] = useMemo(() => (viewsQ.data ?? []).map((v, i) => (v ? buildModel(v, scnDef(cItems[i].scenario), detailsQ.data?.[i], undefined, { compCatalog: compOf(cItems[i].scenario) }) : null)), [viewsQ.data, scnQ.data, detailsQ.data, socQ.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const ipMaps = (viewsQ.data ?? []).map((v) => nodeIps(v))
  const sizeMaps = (detailsQ.data ?? []).map((d) => nodeSizes(d))
  const cadences = useMemo(() => (traceQ.data ?? []).map((t, i) => {
    if (!t || 'failed' in t) return null
    const tl = buildTimeline(t.timeline_events ?? [], { maxFrames: 64 })
    const fps = models[i]?.fps ?? null
    return { trace: t, fps, ...analyse(tl, viewsQ.data?.[i], fps) }
  }), [traceQ.data, models, viewsQ.data])
  /** KPI source per item: evidence KPI, else an on-demand (not persisted) simulation result. */
  const kpiOf = (i: number): { kpi: Dict | null | undefined; source: string | null } => {
    if (kpiMode === 'pred') {
      const p = predQ.data?.get(ids[i])
      return p ? { kpi: predictionKpi(p), source: `등록 예측 (${p.case_key})` } : { kpi: undefined, source: predQ.loading ? null : '등록 예측 없음' }
    }
    const e = kpiMode === 'evidence' ? evidence[i] : undefined
    if (e) return { kpi: e.kpi, source: evidenceSource(e) }
    const st = sims[ids[i]]
    return st?.status === 'done' ? { kpi: st.res.kpi, source: '재계산 (즉석)' } : { kpi: undefined, source: null }
  }
  const runSim = async (targets: number[]) => {
    for (const i of targets) {
      const it = cItems[i]
      const cat = catOf(it.scenario)
      await simRuns.run(ids[i], () => runPreview({ scenario: it.scenario, variant: it.variant,
        project_id: cat?.project_id, default_sw_profile_ref: cat?.default_sw_profile_ref }))
    }
  }
  /** Same simulation model for every column: switch the KPI mode and run what is not computed yet. */
  const unify = () => {
    setKpiMode('sim')
    void runSim(ids.map((_, i) => i).filter((i) => sims[ids[i]]?.status !== 'done' && sims[ids[i]]?.status !== 'running'))
  }
  /** "결과 저장": the previewed run becomes simulation evidence (same request, persist: true). */
  const saveSim = async (targets: string[]) => {
    let saved = false
    for (const id of targets) {
      if (await simRuns.save(id)) saved = true
    }
    if (saved) setEvTick((n) => n + 1)
  }
  const unsaved = ids.filter((id) => { const st = sims[id]; return st?.status === 'done' && !st.res.persisted && (!st.save || st.save.status === 'error') })
  /** power_breakdown per item: same-model simulation first (Simulation 통일), else stored simulation evidence. */
  const storedPb = (i: number): Dict | null =>
    (evQ.data?.[i] ?? []).find((e) => e.kind === 'evidence.simulation' && e.power_breakdown)?.power_breakdown ?? null
  const powerOf = (i: number): { pb: Dict | null; source: string | null } => {
    const st = sims[ids[i]]
    const simPb = st?.status === 'done' ? st.res.result?.power_breakdown ?? null : null
    const stored = storedPb(i)
    if (kpiMode === 'sim' && simPb) return { pb: simPb, source: '재계산 (즉석)' }
    if (stored) return { pb: stored, source: 'Sim evidence (저장)' }
    return simPb ? { pb: simPb, source: '재계산 (즉석)' } : { pb: null, source: null }
  }
  const powerRows: PowerRow[] = ids.map((id, i) => {
    const { pb, source } = powerOf(i)
    return { id, label: labels[id] ?? id, parts: powerModelParts(pb), sub: [source, mifSummary(pb), cpuSource(pb)].filter(Boolean).join(' · ') || null }
  }).filter((r) => r.parts.length > 0)
  // CPU card source per item: a same-session run (task rows → cause split) before stored evidence, whatever the
  // KPI mode — stored simulation evidence often has no CPU bucket and must not hide a finished run.
  const cpuPicks = ids.map((id, i) => pickCpuSide(sims[id], storedCpuPower(evQ.data?.[i] ?? [])))
  const noKpi = ids.map((_, i) => i).filter((i) => evQ.data && kpiMode !== 'pred' && (kpiMode === 'sim' || !evidence[i]) && sims[ids[i]]?.status !== 'done' && sims[ids[i]]?.status !== 'running')
  const mixed = kpiMode === 'evidence' && new Set(ids.map((_, i) => kpiOf(i).source).filter(Boolean)).size > 1
  const stream = (i: number, id: string): CadenceResult | undefined => cadences[i]?.results.find((r) => r.stream.id === id)

  // ---------------- items (rows of the transposed table)
  const items: Item[] = []
  const add = (section: string, id: string, label: ReactNode, sortLabel: string, values: (string | null)[], diffMode: 'ref' | 'set' | 'none' = 'ref', nums?: (number | null)[]) => {
    const cls = values.map((v, i) => {
      if (diffMode === 'none' || i === 0) return v === null || v === MISSING ? 'dim' : ''
      const r = values[0]
      if (diffMode === 'set') return v && !r ? 'add' : !v && r ? 'del' : v !== r ? 'chg' : ''
      return v !== r ? 'chg' : v === MISSING ? 'dim' : ''
    })
    items.push({ id: `${section}:${id}`, section, label, sortLabel, values, nums: nums ?? values.map(num), cls })
  }
  add('cond', 'load', 'Load', 'Load', selected.map((r) => r.severity ?? null), 'ref', selected.map((r) => (r.severity ? SEVERITY_RANK[r.severity] ?? null : null)))
  condKeys.forEach((k) => add('cond', k, k, k, selected.map((r) => valueText(r.design_conditions[k]))))
  add('perf', 'dma', 'DMA traffic W+R (MB/s)', 'DMA', models.map((m) => (m ? fnum(m.totalMBs, 0) : null)), 'ref')
  // ---- memory power levers (LLC / SBWC / vOTF) — highlighted cells where the lever is on
  const leverRow = (id: string, label: string, sortLabel: string, cell: string, pick: (m: PipelineModel) => string[]) => {
    const lists = models.map((m) => (m ? pick(m) : null))
    add('lever', id, label, sortLabel, lists.map((l) => (l === null ? null : l.length ? `${l.length} · ${l.join(', ')}` : '없음')), 'ref', lists.map((l) => (l === null ? null : l.length)))
    const it = items[items.length - 1]
    it.cls = it.cls.map((c, i) => (lists[i]?.length ? `${c} ${cell}` : c))
  }
  leverRow('llc', 'LLC buffer', 'LLC buffer', 'lvc-llc', (m) => m.buffers.filter((b) => b.enabled && b.llc).map((b) => b.name))
  leverRow('sbwc', '압축 buffer (SBWC/AFBC)', '압축 buffer', 'lvc-sbwc', (m) => m.buffers.filter((b) => b.enabled && b.compression.on).map((b) => b.name))
  leverRow('votf', 'vOTF 연결', 'vOTF', 'lvc-votf', (m) => m.links.filter((l) => l.kind === 'vOTF').map((l) => `${m.byPid.get(l.from)?.label ?? l.from}→${m.byPid.get(l.to)?.label ?? l.to}`))
  add('lever', 'dram', 'DRAM traffic · LLC 반영 (MB/s)', 'DRAM', models.map((m) => (m ? `${fnum(m.totalDramMBs, 0)}${m.totalMBs > m.totalDramMBs ? ` (−${fnum(m.totalMBs - m.totalDramMBs, 0)})` : ''}` : null)), 'ref',
    models.map((m) => (m ? m.totalDramMBs : null)))
  for (const [sid, label] of [['preview', 'Preview buffer'], ['video', 'Video buffer']] as const) {
    add('perf', `${sid}-fps`, `${label} fps (achieved / target)`, `${label} fps`, ids.map((_, i) => { const r = stream(i, sid); return r?.fpsAchieved ? `${fnum(r.fpsAchieved, 2)} / ${cadences[i]?.fps ?? '?'}` : null }), 'none')
    add('perf', `${sid}-int`, `${label} interval max (ms)`, `${label} interval`, ids.map((_, i) => { const b = stream(i, sid)?.box; return b ? fnum(b.max, 2) : null }), 'none')
    add('perf', `${sid}-lat`, `${label} latency mean (ms)`, `${label} latency`, ids.map((_, i) => { const b = stream(i, sid)?.latBox; return b ? fnum(b.mean, 1) : null }), 'none')
  }
  add('perf', 'trace', 'timing source', 'timing source', cadences.map((c) => (c ? `${evidenceSource(c.trace)} · ${traceIndex(c.trace).frame_values}f` : null)), 'none')
  const nodeKeys = (maps: Map<string, string>[]) => [...new Set(maps.flatMap((m) => [...m.keys()]))].sort()
  nodeKeys(ipMaps).filter((k) => !onlyDiff || new Set(ipMaps.map((m) => m.get(k) ?? MISSING)).size > 1)
    .forEach((k) => add('hw', `ip:${k}`, <span className="mono">{k}</span>, k, ipMaps.map((m) => m.get(k) ?? null), 'set'))
  nodeKeys(sizeMaps).filter((k) => !onlyDiff || new Set(sizeMaps.map((m) => m.get(k) ?? MISSING)).size > 1)
    .forEach((k) => add('size', `sz:${k}`, <span className="mono">{k}</span>, k, sizeMaps.map((m) => m.get(k) ?? null), 'ref', sizeMaps.map((m) => pixels(m.get(k)))))
  shownTrans.forEach((k) => add('dma', k, <span className="mono" style={{ fontSize: 'var(--fs-caption)' }}>{k}</span>, k, trans.map((t) => t.get(k) ?? null), 'set'))
  add('kpi', 'src', 'KPI 출처', 'KPI 출처', ids.map((_, i) => kpiOf(i).source), 'none')
  const kpiRows = KPI_FIELDS.map(([label, field, unit]) => ({ label, unit, field, values: ids.map((_, i) => kpiNumber(kpiOf(i).kpi?.[field])) })).filter((r) => r.values.some((v) => v !== null))
  kpiRows.forEach((r) => add('kpi', r.field, `${r.label} (${r.unit})`, r.label, r.values.map((v, i) => {
    if (v === null) return null
    const b = r.values[0]
    return i > 0 && b ? `${fnum(v, 1)} (${v >= b ? '+' : ''}${fnum(((v - b) / b) * 100, 1)}%)` : fnum(v, 1)
  }), 'none', r.values))

  const SECTIONS: [string, string][] = [['cond', '조건 · 기준과 다른 값 강조'], ['hw', 'HW 구성 · node → IP (과제 태그 제외)'], ['size', '처리 크기 · node sim size'], ['perf', 'Timing · DMA 요약 (trace / 모델 계산)'], ['lever', 'Memory power lever · 녹색 = LLC · 분홍 = 압축 · teal = vOTF'], ['dma', 'DMA 전송 · 파랑 = 기준에 없음, 빨강 = 기준에만 있음'], ['kpi', 'KPI · 값 (기준 대비 Δ%) · evidence 출처']]
  const groups: RowGroup<Item>[] = SECTIONS.map(([s, title]) => ({ id: s, header: <span className="sec-h">{title}</span>, rows: items.filter((it) => it.section === s), className: 'sec-row' }))
    .filter((g) => g.rows.length)
  const itemCols: Column<Item>[] = [
    { key: 'item', label: '항목', width: 280, sticky: true, sort: (it) => it.sortLabel, title: (it) => it.sortLabel, render: (it) => <span className="muted">{it.label}</span> },
    ...ids.map((id, i): Column<Item> => ({
      key: `v:${id}`, label: <span className="mono" title={itemLbl[i]?.full}>{labels[id]}{i === 0 ? ' ★' : ''}</span>, width: 170, headClass: i === 0 ? 'ref-col' : '',
      sort: (it): SortValue => it.nums[i] ?? it.values[i], title: (it) => it.values[i] ?? '', cellClass: (it) => `mono ${it.cls[i]} ${it.section === "perf" || it.section === "kpi" ? "compare-number" : ""}`,
      render: (it) => it.values[i] ?? <span className="dim">—</span>,
    })),
  ]

  // ---------------- variant rows (non-transposed)
  interface VRow { id: string; i: number }
  const vrows: VRow[] = ids.map((id, i) => ({ id, i }))
  // variant orientation: the 4 lever rows collapse into one compact pill column (keeps the table width)
  const perKeys = items.filter((it) => it.section !== 'dma' && it.section !== 'lever')
  const leverPillsOf = (i: number) => { const m = models[i]; return m ? variantPills({ llc: m.buffers.filter((b) => b.enabled && b.llc).map((b) => b.name),
    compressed: m.buffers.filter((b) => b.enabled && b.compression.on).map((b) => b.name), votf: m.links.filter((l) => l.kind === 'vOTF').map((l) => `${l.from}->${l.to}`),
    llc_weight_min: (() => { const w = m.buffers.filter((b) => b.enabled && b.llc?.weightKnown).map((b) => b.llc!.weight); return w.length ? Math.min(...w) : null })() }) : [] }
  const varCols: Column<VRow>[] = [
    { key: 'variant', label: 'Variant', width: 250, sticky: true, sort: (r) => r.id, render: (r) => <span className="mono" title={itemLbl[r.i]?.full}>{labels[r.id]}{r.i === 0 ? ' ★' : ''}</span> },
    ...(models.some((m) => m && (m.levers.llc || m.levers.sbwc || m.levers.votf)) ? [{ key: 'lever', label: 'Lever', width: 96, headTitle: 'Memory power lever (LLC · SBWC · vOTF)',
      sort: (r: VRow) => leverPillsOf(r.i).length || null, title: (r: VRow) => leverPillsOf(r.i).map((p) => p.title ?? p.text).join('\n'),
      render: (r: VRow) => <LeverTags pills={leverPillsOf(r.i)} empty="없음" /> }] : []),
    ...perKeys.map((it): Column<VRow> => ({ key: it.id, label: it.sortLabel, align: it.section === "perf" || it.section === "kpi" ? "right" : undefined, width: 130, headTitle: it.sortLabel, sort: (r) => it.nums[r.i] ?? it.values[r.i],
      title: (r) => it.values[r.i] ?? '', cellClass: (r) => `mono ${it.cls[r.i]}`, render: (r) => it.values[r.i] ?? <span className="dim">—</span> })),
  ]

  // ---------------- plots
  const color = (i: number) => SERIES[i % SERIES.length]
  const dmaStack = ids.map((id, i) => {
    const m = models[i]
    const t = m ? [...trafficByIp(m).entries()].sort((a, b) => b[1] - a[1]) : []
    return { id, label: labels[id], parts: t.map(([key, value]) => ({ key, value })) }
  })
  const cadRows = ids.flatMap((id, i) => (['preview', 'video'] as const).map((sid) => {
    const r = stream(i, sid)
    const p = cadences[i]?.period
    const norm = r && p ? r.intervals.map((x) => (x / p) * 100) : []
    const box = norm.length ? (() => { const v = [...norm].sort((a, b) => a - b); const q = (x: number) => v[Math.min(v.length - 1, Math.max(0, Math.round((v.length - 1) * x)))]; const mean = v.reduce((s, x) => s + x, 0) / v.length
      return { n: v.length, min: v[0], q1: q(0.25), median: q(0.5), q3: q(0.75), max: v[v.length - 1], mean, std: Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / v.length), p95: q(0.95) } })() : null
    return { id: `${id}:${sid}`, label: <span><span className="mono">{labels[id]}</span> · {sid}</span>, box, values: norm, color: color(i) }
  })).filter((r) => r.box)
  const latRows = ids.map((id, i) => { const r = stream(i, 'preview') ?? stream(i, 'display'); return { id, label: <span className="mono">{labels[id]}</span>, box: r?.latBox ?? null, values: r?.latencies ?? [], color: color(i) } }).filter((r) => r.box)

  const pmTarget = (evQ.data ?? []).map((items, i) => ({ i, sim: items.find((e) => e.kind === 'evidence.simulation' && e.kpi), meas: items.find((e) => e.kind === 'evidence.measurement' && e.kpi && e.vdd_power) })).find((x) => x.sim && x.meas)
  // the same rail-group comparison as 예측 ↔ 실측 (CPU / IP / BW(MIF·DRAM) / 기타), so one pair has one error
  const pmQ = useAsync(() => (pmTarget ? calibrationApi.detail(pmTarget.meas!.id) : Promise.resolve(null)), [pmTarget?.meas?.id])

  const setItems = (next: CompareItem[]) => ctx.navigate(undefined, { items: formatItems(next), variants: undefined })
  const remove = (i: number) => setItems(cItems.filter((_, n) => n !== i))
  const makeRef = (i: number) => setItems([cItems[i], ...cItems.filter((_, n) => n !== i)])
  const condDiff = selected.map((r) => varying.filter((k) => valueText(r.design_conditions[k]) !== valueText(selected[0]?.design_conditions[k])).length)
  const found: Insight[] = insights({
    n: ids.length, kpi: kpiRows, dma: models.map((m) => (m ? m.totalMBs : null)),
    traffic: models.map((m) => (m ? trafficByIp(m) : null)), changedConditions: condDiff, ipMaps, sizeMaps,
  })
  // ---- decision summary: Power / BW / Latency vs ★
  const kv = (field: string) => kpiRows.find((r) => r.field === field)?.values ?? ids.map(() => null)
  const fam = (i: number, f: 'cpu' | 'ip' | 'mem'): number | null => {
    const parts = powerRows.find((x) => x.id === ids[i])?.parts.filter((p) => p.family === f)
    // a breakdown without CPU clusters did not model SW power: no value, never 0 mW
    return parts?.length ? parts.reduce((a, p) => a + p.mw, 0) : null
  }
  const famBlank = (f: 'cpu' | 'ip' | 'mem') => ids.map((id) => (powerRows.some((x) => x.id === id) ? (f === 'cpu' ? '미모델' : '—') : '미계산'))
  const kpiSources = ids.map((_, i) => srcLabel(kpiOf(i).source))
  const powerSources = ids.map((_, i) => srcLabel(powerOf(i).source))
  const lat = (sid: 'preview' | 'video') => ids.map((_, i) => stream(i, sid)?.latBox?.mean ?? null)
  const metrics: MetricRow[] = [
    { group: 'Power', key: 'total_power_mw', label: 'Total power', unit: 'mW', values: kv('total_power_mw'), sources: kpiSources, hint: 'KPI (evidence 또는 즉석 simulation)' },
    { group: 'Power', key: 'fam_cpu', label: '구성 · CPU (SW)', unit: 'mW', values: ids.map((_, i) => fam(i, 'cpu')), sources: powerSources, blank: famBlank('cpu'), hint: 'power_breakdown: CPU cluster 합 · 미모델 = SW 전력이 이 결과에 없음' },
    { group: 'Power', key: 'fam_ip', label: '구성 · IP core', unit: 'mW', values: ids.map((_, i) => fam(i, 'ip')), sources: powerSources, blank: famBlank('ip'), hint: 'power_breakdown: IP 동작 + leakage + clock' },
    { group: 'Power', key: 'fam_mem', label: '구성 · 메모리 (BW)', unit: 'mW', values: ids.map((_, i) => fam(i, 'mem')), sources: powerSources, blank: famBlank('mem'), hint: 'power_breakdown: traffic + MIF base' },
    // KPI core/BW power only when the power breakdown is missing (same quantity otherwise)
    ...(powerRows.length ? [] : [
      { group: 'Power' as const, key: 'core_power_mw', label: 'Core power', unit: 'mW', values: kv('core_power_mw'), sources: kpiSources },
      { group: 'Power' as const, key: 'bw_power_mw', label: 'BW power', unit: 'mW', values: kv('bw_power_mw'), sources: kpiSources }]),
    { group: 'BW', key: 'total_bw_mbs', label: 'Total BW', unit: 'MB/s', digits: 0, values: kv('total_bw_mbs'), sources: kpiSources, hint: 'KPI · DMA W+R' },
    { group: 'BW', key: 'dma', label: 'DMA 모델 합계', unit: 'MB/s', digits: 0, values: models.map((m) => (m ? m.totalMBs : null)), hint: 'pipeline view memory × fps (압축 ratio 적용 · stat/size 미정 제외)' },
    { group: 'BW', key: 'dram', label: 'DRAM 모델 합계 (LLC 반영)', unit: 'MB/s', digits: 0, values: models.map((m) => (m ? m.totalDramMBs : null)), hint: 'Σ (W+R) × llc_weight — LLC 상주 buffer의 DRAM 절감 반영' },
    { group: 'Latency · Timing', key: 'preview_lat', label: 'Sensor → Preview 지연 (평균)', unit: 'ms', values: lat('preview'), hint: 'timeline evidence (trace / simulation)' },
    { group: 'Latency · Timing', key: 'video_lat', label: 'Sensor → Video 지연 (평균)', unit: 'ms', values: lat('video') },
    { group: 'Latency · Timing', key: 'frame_latency_ms', label: 'Frame latency (KPI)', unit: 'ms', values: kv('frame_latency_ms'), sources: kpiSources },
    { group: 'Latency · Timing', key: 'hw_time_max_ms', label: 'HW time max', unit: 'ms', values: kv('hw_time_max_ms'), sources: kpiSources },
    { group: 'Latency · Timing', key: 'fps_effective', label: 'Effective fps', unit: 'fps', digits: 2, values: kv('fps_effective'), sources: kpiSources, lowerIsBetter: false, tolerancePct: 0.5 },
  ]
  const summaryItems: ItemInfo[] = ids.map((id, i) => {
    const f = found.find((x) => x.index === i)
    const drivers: Driver[] = []
    const pr0 = powerRows.find((x) => x.id === ids[0]), pri = powerRows.find((x) => x.id === id)
    if (i > 0 && pr0 && pri) {
      const keys = [...new Set([...pr0.parts, ...pri.parts].map((p) => p.key))]
      keys.map((k) => ({ k, label: (pri.parts.find((p) => p.key === k) ?? pr0.parts.find((p) => p.key === k))!.label, d: (pri.parts.find((p) => p.key === k)?.mw ?? 0) - (pr0.parts.find((p) => p.key === k)?.mw ?? 0) }))
        .filter((x) => Math.abs(x.d) >= 1).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 3)
        .forEach((x) => drivers.push({ kind: 'power', label: x.label, delta: x.d, unit: 'mW' }))
    }
    f?.topIp.slice(0, 3).filter((t) => Math.abs(t.delta) >= 0.5).forEach((t) => drivers.push({ kind: 'bw', label: t.ip, delta: t.delta, unit: 'MB/s' }))
    const st = sims[id]
    return { label: labels[id] ?? id, full: itemLbl[i]?.full, color: color(i), source: kpiOf(i).source, changed: f?.changed, drivers,
      status: st?.status === 'running' ? <div className="faint">예측 계산 중…</div> : st?.status === 'error' ? <div className="err" style={{ margin: 0 }}>{st.error}</div>
        : st?.status === 'done' ? <SimSaveLine st={st} onSave={() => saveSim([id])} /> : undefined }
  })
  const analysis = ids.length > 1 && (
    <section className="panel fit" style={{ padding: 10 }}>
      <div className="panel-head" style={{ padding: '0 0 8px' }}><h2>분석 요약 · Δ = 후보 − 기준(★)</h2>
        <span className="muted" style={{ fontSize: 'var(--fs-caption)' }}>★ {itemLbl[0]?.full}</span><span className="grow" />
        <div className="seg sm" role="group" aria-label="KPI 출처">
          <button className={kpiMode === 'evidence' ? 'on' : ''} onClick={() => setKpiMode('evidence')} title="실측/등록 evidence 우선, 없으면 즉석 예측">Evidence 우선</button>
          <button className={kpiMode === 'sim' ? 'on' : ''} onClick={() => setKpiMode('sim')} title="모든 항목을 같은 simulation 모델로 계산 (공정 비교)">Simulation 통일</button>
          <button className={kpiMode === 'pred' ? 'on' : ''} onClick={() => setKpiMode('pred')} title="예측 현황에 등록된 current prediction (조합 탐색 결과, 고객 보고 숫자)">등록 예측</button>
        </div>
        {unsaved.length > 1 && <button className="btn" onClick={() => saveSim(unsaved)} title="즉석 계산 결과를 simulation evidence로 저장 (같은 조건은 1건으로 합쳐짐)">즉석 결과 {unsaved.length}개 저장</button>}
        {noKpi.length > 0 && <button className="btn primary" onClick={() => runSim(noKpi)} title="같은 기본 조건 simulation으로 KPI 계산 (비교용 미리보기 — 저장은 결과 옆 “결과 저장”). 예측 조건 설정 · 등록은 Timing Budget">{kpiMode === 'sim' ? `${noKpi.length}개 예측 실행` : `KPI 없는 ${noKpi.length}개 예측 실행`}</button>}
      </div>
      {mixed && <div className="faint" style={{ fontSize: 'var(--fs-caption)', margin: '0 0 8px' }}>⚠ KPI 출처가 섞여 있습니다 ({[...new Set(kpiSources.filter(Boolean))].join(' · ')}) — 출처가 다른 값은 Δ를 표시하지 않습니다. 설계 대안 비교는 “Simulation 통일”.</div>}
      <CompareSummary items={summaryItems} metrics={metrics} battery={battery} batteries={batteries} onUnify={unify} />
    </section>
  )

  const table = (
    // full height: every row visible, the page (pl-main) is the only vertical scroller
    <div className="panel table-x fit cmp-table">
      {orient === 'items'
        ? <DataTable id={`compare.items.${ids.length}`} columns={itemCols} groups={groups} rowKey={(it) => it.id} />
        : <DataTable id="compare.variants" tools columns={varCols} rows={vrows} rowKey={(r) => r.id} rowClass={(r) => (r.i === 0 ? 'sel' : '')} />}
      {viewsQ.loading && <Busy label="비교 항목 view 불러오는 중" />}
    </div>
  )
  const plots = (
    <div className="tb-page"><SectionNav /><div className="tb-grid">
      <Card id="cmp.kpi" title="KPI · 기준(점선) 대비" note="evidence KPI · 없으면 즉석 예측">
        {kpiRows.length ? kpiRows.map((r) => (
          <div key={r.field} className="kpi-mini"><div className="faint t-caption">{r.label} ({r.unit})</div>
            <Bars unit={r.unit} base={r.values[0]} labelW={150} title={r.label} lowerIsBetter={r.field !== 'fps_effective'} data={ids.map((id, i) => {
              const v = r.values[i], b = r.values[0]
              return { id, label: labels[id], value: v, color: color(i), note: i > 0 && v !== null && b ? `(${v >= b ? '+' : ''}${fnum(((v - b) / b) * 100, 1)}%)` : undefined }
            })} /></div>)) : <div className="empty">KPI evidence 없음 — 분석 요약의 “예측 실행”으로 계산</div>}
      </Card>
      <Card id="cmp.power" title="전력 구성 · 어디서 달라지나" note="CPU(cluster) · IP(동작/leakage/clock 초과) · 메모리(traffic/MIF base) · ★ 기준 대비" defaultWide>
        {powerRows.length ? <>
          <PowerStack rows={powerRows} />
          {powerRows.length > 1 && <details open style={{ marginTop: 6 }}><summary className="faint" style={{ fontSize: 'var(--fs-caption)' }}>구성별 값 · 기준 대비 Δ</summary><PowerDeltaTable rows={powerRows} /></details>}
        </> : <div className="empty">예측 evidence 없음 — 분석 요약의 “예측 실행”으로 계산하면 구성이 표시됩니다</div>}
      </Card>
      <Card id="cmp.cpu" title="CPU 예측 전력 · 차이 원인" note="★ 대비 Δ = SW 부하 + 주기(fps) + cluster 배치·계수 + task 추가/제거 · task별 근거" defaultWide>
        <CpuDiffView ids={ids} labels={labels} color={color} picks={cpuPicks} onRun={runSim} />
      </Card>
      <Card id="cmp.dma" title="DMA traffic by IP (W+R MB/s)" note="view memory × fps · stat/size 미정 제외">
        <StackedBars unit="MB/s" rows={dmaStack} labelW={150} /></Card>
      <Card id="cmp.cadence" title="출력 buffer 간격 / target period (%)" note="100% = fps 충족 · 분포 폭 = jitter">
        {cadRows.length ? <BoxPlot rows={cadRows} unit="%" target={100} targetLabel="100% (target)" labelW={170} tick={11} /> : <div className="empty">timeline evidence 없음</div>}</Card>
      <Card id="cmp.latency" title="Sensor → Preview 지연 (ms)">
        {latRows.length ? <BoxPlot rows={latRows} labelW={170} tick={11} /> : <div className="empty">timeline evidence 없음</div>}</Card>
    </div></div>
  )

  return (
    <PageLayout id="compare" bottomOpenDefault={false} top={
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span className="muted" style={{ fontSize: 'var(--fs-body)' }}>비교 대상</span>
        {ids.map((id, i) => (
          <span key={id} className="mono" title={itemLbl[i]?.full} style={{ fontSize: 'var(--fs-caption)', padding: '5px 8px', borderRadius: 6, display: 'inline-flex', gap: 6, alignItems: 'center',
            background: i === 0 ? 'var(--primary)' : 'var(--surface)', color: i === 0 ? 'var(--on-primary, #fff)' : 'var(--text)', border: i === 0 ? 0 : '1px solid var(--line)', borderLeft: `4px solid ${color(i)}` }}>
            {labels[id]}{i === 0 ? ' · 기준' : <> · 후보 {i}
              <button className="btn" style={{ padding: '0 5px', minHeight: 0, fontSize: 'var(--fs-caption)' }} onClick={() => makeRef(i)} aria-label={`${labels[id]} 기준으로 변경`}>★</button>
              <button className="btn" style={{ padding: '0 5px', minHeight: 0, fontSize: 'var(--fs-caption)' }} onClick={() => remove(i)} aria-label={`${labels[id]} 제거`}>×</button></>}
          </span>
        ))}
        <button className="btn" onClick={() => ctx.openPicker('compare')} title="과제 · scenario · variant 선택 (여러 과제/scenario 혼합 가능)">+ 비교에 추가</button>
        {ids.length > 1 && <button className="btn" onClick={clearSet} title="비교 세트는 다른 화면에 다녀와도 유지됩니다. 초기화하면 현재 variant 하나로 다시 시작합니다.">비교 초기화</button>}
        <span className="grow" />
        <div className="seg sm" role="group" aria-label="표시">
          {([['both', 'Plot + 표'], ['table', '표'], ['plot', 'Plot']] as const).map(([k, l]) => <button key={k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{l}</button>)}
        </div>
        <div className="seg sm" role="group" aria-label="표 방향">
          <button className={orient === 'items' ? 'on' : ''} onClick={() => setOrient('items')} title="행 = 항목, 열 = variant">항목 × Variant</button>
          <button className={orient === 'variants' ? 'on' : ''} onClick={() => setOrient('variants')} title="행 = variant, 열 = 항목 (열 정렬로 순위 비교)">Variant × 항목</button>
        </div>
        <label className="muted" style={{ fontSize: 'var(--fs-body)', display: 'flex', gap: 6 }}><input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} />다른 행만</label>
      </div>} main={<>
      <CandidateReview scope={{ project_ref: ctx.project, scenario_id: ctx.scenario, variant_id: ctx.variant }} />
      {ids.length < 2 && <div className="empty panel fit">비교하려면 2개 이상 추가하세요. 과제 · scenario가 달라도 됩니다 — Ctrl K에서 과제/scenario를 바꾼 뒤 Shift+Enter, 또는 Scenario Matrix에서 여러 행 선택.</div>}
      {variantsQ.error && <ErrorState error={variantsQ.error} retry={variantsQ.retry} />}
      {missing.length > 0 && <div className="err">DB에 없는 항목: {missing.join(', ')}</div>}
      {analysis}
      {[viewsQ.error, detailsQ.error, evQ.error, traceQ.error, ...traceErrors].filter(Boolean).map((error, i) => <div className="err" key={i}>{error}</div>)}
      {(evQ.loading || traceQ.loading) && <Busy label="Evidence 불러오는 중" />}
      {show !== 'table' && plots}
      {show !== 'plot' && table}
      </>}
      bottomTabs={pmTarget ? [{ id: 'pm', label: <>예측 vs 실측 <span className="tab-note">{labels[ids[pmTarget.i]]}</span></>, content: <>
        <div className="panel-head"><h2>예측 vs 실측 · {itemLbl[pmTarget.i]?.full}</h2>
          <span className={`badge src-${evidenceSource(pmTarget.meas!)}`}>{evidenceSource(pmTarget.meas!)}</span>
          <span className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{pmTarget.sim!.id} ↔ {pmTarget.meas!.id}</span></div>
        {pmQ.error && <ErrorState error={pmQ.error} retry={pmQ.retry} />}
        {pmQ.data && <PredMeasGroups detail={pmQ.data} simId={pmTarget.sim!.id}
          href={`#/calibration?scenario=${encodeURIComponent(cItems[pmTarget.i].scenario)}&variant=${encodeURIComponent(cItems[pmTarget.i].variant)}&m=${encodeURIComponent(pmTarget.meas!.id)}&real=0&caps=1`} />}
      </> }] : undefined} />
  )
}

const PM_CATS: Category[] = ['cpu', 'ip', 'bw', 'other']

/** Prediction vs measurement by rail group (calibration API): the simulation shown in Compare, else the first one with a split. */
export function PredMeasGroups({ detail, simId, href }: { detail: MeasDetail; simId: string; href: string }) {
  const sims = detail.predictions.filter((p) => p.kind === 'simulation')
  const p = sims.find((x) => x.id === simId && x.rows) ?? sims.find((x) => x.rows) ?? sims.find((x) => x.id === simId)
  if (!p) return <div className="empty">이 측정과 비교할 simulation evidence 없음</div>
  const rows = PM_CATS.map((c) => p.rows?.find((r) => r.category === c) ?? { category: c, prediction_mw: null, measurement_mw: detail.measured.categories[c] ?? null, delta_mw: null, delta_pct: null })
  const pct = (v: number | null) => (v === null ? '—' : `${v >= 0 ? '+' : ''}${fnum(v, 1)}%`)
  return <div className="table-scroll">
    <div className="faint" style={{ fontSize: 'var(--fs-caption)', margin: '0 0 6px' }}>
      <span className="mono">{p.id}</span>{p.id !== simId && ' (rail 분해가 있는 simulation)'} · {p.conditions ? CONDITION_LABEL[p.conditions.overall] : '조건 미기록'} · <a href={href}>예측 ↔ 실측에서 rail 상세 →</a></div>
    <table className="grid"><thead><tr><th>rail 그룹</th><th style={{ textAlign: 'right' }}>예측 mW</th><th style={{ textAlign: 'right' }}>실측 mW</th><th style={{ textAlign: 'right' }}>Δ mW</th><th style={{ textAlign: 'right' }}>Δ%</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.category}><td>{CAT_LABEL[r.category]}</td>
        <td className="mono" style={{ textAlign: 'right' }}>{r.prediction_mw === null ? <span className="faint">미모델</span> : fnum(r.prediction_mw, 1)}</td>
        <td className="mono" style={{ textAlign: 'right' }}>{r.measurement_mw === null ? '—' : fnum(r.measurement_mw, 1)}</td>
        <td className="mono" style={{ textAlign: 'right' }}>{r.delta_mw === null ? '—' : `${r.delta_mw >= 0 ? '+' : ''}${fnum(r.delta_mw, 1)}`}</td>
        <td className="mono" style={{ textAlign: 'right' }}>{pct(r.delta_pct)}</td></tr>)}
        <tr><td><b>Total</b></td><td className="mono" style={{ textAlign: 'right' }}>{p.total_mw === null ? '—' : fnum(p.total_mw, 1)}</td>
          <td className="mono" style={{ textAlign: 'right' }}>{detail.total.mean === null ? '—' : fnum(detail.total.mean, 1)}</td><td />
          <td className="mono" style={{ textAlign: 'right' }}>{pct(p.delta_pct)}</td></tr></tbody></table>
    {rows.some((r) => r.prediction_mw === null && (r.measurement_mw ?? 0) > 0) && <div className="faint" style={{ fontSize: 'var(--fs-caption)', marginTop: 4 }}>미모델 그룹 전력은 예측 total에 없음 — total Δ만 보면 구성 오차가 상쇄돼 보일 수 있음</div>}
  </div>
}

