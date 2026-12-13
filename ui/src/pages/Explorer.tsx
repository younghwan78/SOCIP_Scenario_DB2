import './Selection.css'
import { useListVisit, useListScroll, useVisitState } from '../lib/listVisit'
import { useCallback, useMemo, useState, type CSSProperties } from 'react'
import type { Ctx } from '../App'
import { ExperimentEntry } from '../components/CandidateReview'
import { api } from '../lib/api'
import { useAsync } from '../lib/route'
import { CAMERA_LABEL, MISSING, MODE_LABEL, cameraOf, changedKeys, medoidId, stabOf, valueText } from '../lib/conditions'
import { CATEGORY_COLOR, CATEGORY_LABEL, CATEGORY_ORDER, focusFor, modeBreakdown, primaryCategory, scenarioPurpose } from '../lib/guides'
import { toRows } from '../components/Picker'
import { PageLayout, Resizer, usePref, useResizable } from '../components/Layout'
import { Icon } from '../components/Icons'
import { DataTable, type Column } from '../components/DataTable'
import { SEVERITY_RANK, preferredReference, resFpsKey } from '../lib/defaults'
import type { MemoryLevers, VariantRow } from '../lib/api'
import { archApi, type BoardRow } from '../lib/archExplore'
import { verdictChip } from '../lib/timingBudget'
import { ProvBadge } from '../components/Provenance'
import { VERDICT_HELP, VerdictPopover } from '../components/VerdictDetail'
import { BasisInfoButton } from '../components/BasisDetail'
import { MeasurePopover } from '../components/MeasurePopover'
import { calibrationApi, freshnessOf, measCellKey, measTooltip, predictionTooltip, predSw, shownMeas, simTooltip, swDiffers, uniqueShortIds, type Coverage } from '../lib/calibration'
import { batteryNote, maText, useBattery } from '../lib/battery'
import { DEFAULT_CANONICAL, canonicalOf } from '../lib/projects'
import { idleColumns } from '../lib/columnPolicy'
import { Busy, ErrorState } from '../components/StatusViews'
import { num } from '../lib/format'

type FacetKey = 'resolution' | 'fps' | 'stab' | 'hdr' | 'camera'
const FACET_LABEL: Record<FacetKey, string> = { resolution: 'Res', fps: 'fps', stab: 'Stab', hdr: 'HDR', camera: 'Camera' }

function facetValue(key: FacetKey, dc: Record<string, unknown>): string | null {
  if (key === 'stab') return dc.stabilization === undefined ? null : stabOf(dc)
  if (key === 'camera') { const c = cameraOf(dc); return c ? CAMERA_LABEL[c] : null }
  const v = dc[key]
  return v === undefined || v === null || v === '' ? null : String(v)
}

const catRank = (c: string[]) => { const i = (CATEGORY_ORDER as readonly string[]).indexOf(primaryCategory(c)); return i < 0 ? 99 : i }
const catStyle = (c: string) => ({ '--cat': CATEGORY_COLOR[c] ?? CATEGORY_COLOR.other } as CSSProperties)

export function ExplorerPage({ ctx }: { ctx: Ctx }) {
  const type = ctx.params.type ?? 'camera'
  const byType = useMemo(() => {
    const m = new Map<string, number>()
    ctx.catalog.forEach((c) => { const k = primaryCategory(c.category); m.set(k, (m.get(k) ?? 0) + 1) })
    return m
  }, [ctx.catalog])
  const variantsByType = useMemo(() => {
    const m = new Map<string, number>()
    ctx.catalog.forEach((c) => { const k = primaryCategory(c.category); m.set(k, (m.get(k) ?? 0) + c.variant_count) })
    return m
  }, [ctx.catalog])
  const totalVariants = ctx.catalog.reduce((s, c) => s + c.variant_count, 0)
  // Behavior data (full-stack trace / hand-off flows) per scenario → variants; an older API just hides the filter
  const behaviorQ = useAsync(() => api.behaviorIndex(ctx.project).catch(() => null), [ctx.project])
  const behavior = useMemo(() => {
    const m = new Map<string, Set<string>>()
    for (const e of behaviorQ.data ?? []) m.set(e.scenario_ref, new Set([...(m.get(e.scenario_ref) ?? []), e.variant_ref]))
    return m
  }, [behaviorQ.data])
  const bh = ctx.params.bh === 'with' || ctx.params.bh === 'without' ? ctx.params.bh : 'all'
  const inType = ctx.catalog.filter((c) => type === 'all' || primaryCategory(c.category) === type)
  const scenarios = inType.filter((c) => bh === 'all' || (bh === 'with') === behavior.has(c.scenario_id))
    .sort((a, b) => catRank(a.category) - catRank(b.category)
      || (canonicalOf(a) === DEFAULT_CANONICAL ? -1 : canonicalOf(b) === DEFAULT_CANONICAL ? 1 : a.scenario_name.localeCompare(b.scenario_name)))
  const selected = scenarios.find((s) => s.scenario_id === ctx.scenario) ?? scenarios[0]
  const variantsQ = useAsync(() => (selected ? api.variants(selected.scenario_id) : Promise.resolve({ items: [], total: 0 })), [selected?.scenario_id])
  const rows = useMemo(() => toRows(selected, variantsQ.data?.items ?? []), [selected, variantsQ.data])
  // memory power levers (LLC / SBWC / vOTF) per variant — server-side summary from the variant matrix
  const leverQ = useAsync(() => (selected ? api.matrix(undefined, selected.scenario_id).then((r) => new Map(r.items.map((x) => [x.variant_id, x.memory_levers ?? null]))).catch(() => null)
    : Promise.resolve(null)), [selected?.scenario_id])
  // evidence coverage is optional: an older API without /calibration/coverage just hides the columns' content
  const covQ = useAsync(() => (selected ? calibrationApi.coverage(selected.scenario_id).catch(() => null) : Promise.resolve(null)), [selected?.scenario_id])
  // freshness (re-resolves every prediction's inputs, ~1-2 s) arrives after coverage and only fills the ✓ / ⚠ mark
  const freshQ = useAsync(() => (selected ? archApi.freshness(selected.scenario_id).catch(() => null) : Promise.resolve(null)), [selected?.scenario_id])
  const covMerged = useMemo(() => {
    if (!covQ.data) return null
    const fr = new Map((freshQ.data?.rows ?? []).map((x) => [x.prediction_id, x]))
    return Object.fromEntries(Object.entries(covQ.data).map(([k, c]) => {
      const p = c.current_prediction
      if (!p || p.freshness || !freshQ.data) return [k, c]
      const f = fr.get(p.id)
      return [k, { ...c, current_prediction: { ...p, freshness: { status: f?.status ?? 'unknown', reasons: f?.reasons ?? ['판정 결과 없음'], changed: f?.changed ?? [] } } }]
    })) as Record<string, Coverage>
  }, [covQ.data, freshQ.data])
  const freshPending = freshQ.loading
  const cov = (v: string): Coverage | undefined => covMerged?.[v]
  const battery = useBattery(ctx.project, ctx.params.cfg)
  // U12: registered prediction power + its timing verdict so the table reads as a dashboard
  const boardQ = useAsync(() => (selected ? archApi.board(selected.scenario_id).catch(() => null) : Promise.resolve(null)), [selected?.scenario_id])
  const board = useMemo(() => new Map((boardQ.data?.rows ?? []).map((b): [string, BoardRow] => [b.variant_id, b])), [boardQ.data])
  const shortIds = useMemo(() => uniqueShortIds([...Object.values(covQ.data ?? {}).map((c) => c.current_prediction?.id), ...board.values()].map((x) => (typeof x === 'string' ? x : x?.id))), [covQ.data, board])
  const copyId = (id: string) => { try { void navigator.clipboard?.writeText(id) } catch { /* clipboard unavailable */ } }
  const byId = useMemo(() => new Map(rows.map((r) => [r.variant_id, r])), [rows])

  const listW = useResizable('explorer.list.w', 260, 180, 480)
  const visit = useListVisit(JSON.stringify(['explorer', ctx.project, ctx.scenario, ctx.params.type]))
  const [facets, setFacets] = useVisitState<Partial<Record<FacetKey, Set<string>>>>(visit, 'facets', {})
  const [showDerived, setShowDerived] = useVisitState(visit, 'showDerived', false)
  const [picked, setPicked] = useVisitState<Set<string>>(visit, 'picked', new Set())
  const [refChoice, setRefChoice] = useVisitState<Record<string, string>>(visit, 'refChoice', {})
  const [search, setSearch] = useVisitState(visit, 'search', '')
  const scroll = useListScroll(visit, !!variantsQ.data)
  const scenarioScroll = useListScroll(visit, !!ctx.catalog.length, 'scenario-scroll')
  const filtering = !!search || Object.values(facets).some((s) => s?.size)
  const clearFilters = () => { setFacets({}); setSearch('') }
  const medoid = useMemo(() => medoidId(rows), [rows])
  const reference = (selected && byId.has(refChoice[selected.scenario_id]) && refChoice[selected.scenario_id]) || preferredReference(selected ? canonicalOf(selected) : undefined, rows.map((r) => r.variant_id), medoid)
  const refRow = byId.get(reference)
  const compareIds = [...new Set([reference, ...picked])].filter((id) => byId.has(id))
  const isRef = useCallback((r: VariantRow) => r.variant_id === reference, [reference])
  // closed by default: the one-line summary keeps the table high on the page (G-07)
  const [descOpen, setDescOpen] = usePref('explorer.desc.open', false)
  const [verdictAt, setVerdictAt] = useState<{ id: string; x: number; y: number } | null>(null)
  const [measAt, setMeasAt] = useState<{ id: string; scenario: string; x: number; y: number } | null>(null)

  const facetKeys = (['resolution', 'fps', 'stab', 'hdr', 'camera'] as FacetKey[]).filter((k) => rows.some((r) => facetValue(k, r.design_conditions) !== null))
  const visible = rows.filter((r) => (showDerived || !r.derived_from_variant)
    && facetKeys.every((k) => !facets[k]?.size || facets[k]!.has(facetValue(k, r.design_conditions) ?? ''))
    && (!search || search.toLowerCase().split(/\s+/).every((t) => `${r.variant_id} ${Object.values(r.design_conditions).join(' ')}`.toLowerCase().includes(t))))
    .sort((a, b) => a.variant_id.localeCompare(b.variant_id))
  const derivedCount = rows.filter((r) => r.derived_from_variant).length
  const toggleFacet = (k: FacetKey, v: string) => setFacets((f) => { const s = new Set(f[k] ?? []); if (s.has(v)) s.delete(v); else s.add(v); return { ...f, [k]: s } })
  const togglePick = (v: string) => setPicked((p) => { const s = new Set(p); if (s.has(v)) s.delete(v); else s.add(v); return s })
  const isCamera = selected?.category.includes('camera')

  const COLS: { key: string; label: string; get: (dc: Record<string, unknown>) => string; keys: string[] }[] = [
    { key: 'rf', label: 'Res · fps', get: (dc) => [dc.resolution, dc.fps].filter((v) => v !== undefined && v !== null && v !== '').map(valueText).join(' · ') || MISSING, keys: ['resolution', 'fps'] },
    { key: 'hdr', label: 'HDR', get: (dc) => valueText(dc.hdr), keys: ['hdr'] },
    { key: 'stab', label: 'Stabilization', get: (dc) => (dc.stabilization === undefined ? MISSING : stabOf(dc)), keys: ['stabilization'] },
    { key: 'cam', label: 'Camera', get: (dc) => { const c = cameraOf(dc); return c ? CAMERA_LABEL[c] + (dc.camera_mode && dc.camera_mode !== 'single' ? ` · ${dc.camera_mode}` : '') : MISSING }, keys: ['sensor_place', 'camera_mode'] },
    { key: 'codec', label: 'Codec · Bitrate', get: (dc) => [dc.codec_mfc, dc.record_bitrate_mbps ? `${dc.record_bitrate_mbps} Mbps` : null, dc.format].filter(Boolean).join(' · ') || MISSING, keys: ['codec_mfc', 'record_bitrate_mbps', 'format'] },
    { key: 'mode', label: 'Mode', get: (dc) => [dc.extend_mode && dc.extend_mode !== 'EX_NONE' ? String(dc.extend_mode).replace('EX_', '') : null, dc.subscenario].filter(Boolean).join(' · ') || MISSING, keys: ['extend_mode', 'subscenario'] },
  ]

  const hasLever = [...(leverQ.data?.values() ?? [])].some((m) => !!(m?.llc?.length || m?.compressed?.length || m?.votf?.length))
  const memOf = (id: string) => leverQ.data?.get(id) ?? null
  const llcText = (m: MemoryLevers | null) => (!m?.llc?.length ? MISSING : m.llc_mb ? `${m.llc_mb} MB${m.llc_unsized ? ' +?' : ''}` : '크기 미정')
  const sbwcText = (m: MemoryLevers | null) => (m?.compressed_dma ? `${m.compressed_dma} DMA` : MISSING)
  const memCols: Column<VariantRow>[] = [
    { key: 'llc', label: 'LLC', width: 76, align: 'right', firstDir: -1,
      headTitle: 'LLC 할당 크기 — IP partition(allocation_owner)별 llc_allocation_mb 합 · hover = owner · buffer · DRAM 계수',
      sort: (r) => memOf(r.variant_id)?.llc_mb ?? (memOf(r.variant_id)?.llc?.length ? 0 : null),
      title: (r) => { const m = memOf(r.variant_id); return m?.llc?.length ? `owner ${m.llc_owners?.join(', ') || '—'} · buffer ${m.llc.join(', ')}${m.llc_weight_min ? ` · DRAM ×${m.llc_weight_min}` : ''}` : 'LLC 없음' },
      cellClass: (r) => (r.variant_id !== reference && llcText(memOf(r.variant_id)) !== llcText(memOf(reference)) ? 'chg' : ''),
      render: (r) => llcText(memOf(r.variant_id)) },
    { key: 'sbwc', label: '압축 DMA', width: 76, align: 'right', firstDir: -1,
      headTitle: 'SBWC/AFBC 압축이 적용된 DMA 수 — 압축 buffer를 쓰는 WDMA + RDMA port · hover = buffer',
      sort: (r) => memOf(r.variant_id)?.compressed_dma || null,
      title: (r) => { const m = memOf(r.variant_id); return m?.compressed?.length ? `buffer ${m.compressed.join(', ')}` : '압축 없음' },
      cellClass: (r) => (r.variant_id !== reference && sbwcText(memOf(r.variant_id)) !== sbwcText(memOf(reference)) ? 'chg' : ''),
      render: (r) => sbwcText(memOf(r.variant_id)) },
    { key: 'votf', label: 'vOTF', width: 64, align: 'right', firstDir: -1,
      headTitle: '활성 vOTF 연결 수 — DRAM 왕복 없는 streaming 연결',
      sort: (r) => memOf(r.variant_id)?.votf?.length ?? null,
      title: (r) => memOf(r.variant_id)?.votf?.join(', ') || 'vOTF 없음',
      cellClass: (r) => (r.variant_id !== reference && JSON.stringify(memOf(r.variant_id)?.votf ?? []) !== JSON.stringify(memOf(reference)?.votf ?? []) ? 'chg' : ''),
      render: (r) => memOf(r.variant_id) ? memOf(r.variant_id)?.votf?.length || MISSING : MISSING },
  ]
  const diffOf = (r: VariantRow) => new Set(changedKeys(r, refRow, byId))
  const columns: Column<VariantRow>[] = [
    { key: 'experiment', label: '실험 · 저장 후보', width: 190, render: (r) => <ExperimentEntry scope={{ project_ref: ctx.project, scenario_id: r.scenario_id, variant_id: r.variant_id }} /> },
    { key: 'pick', label: '', width: 34, minWidth: 30, render: (r) => <input type="checkbox" aria-label={`${r.variant_id} 선택`} checked={picked.has(r.variant_id)} onChange={() => togglePick(r.variant_id)} onClick={(e) => e.stopPropagation()} /> },
    { key: 'variant', label: 'Variant', width: 290, sticky: true, sort: (r) => r.variant_id, title: (r) => r.variant_id, render: (r) => {
      const isRef = r.variant_id === reference
      return <span className="mono" style={{ fontWeight: isRef ? 600 : 400 }}><button className="variant-link" aria-label={r.variant_id + ' Pipeline 열기'} onClick={() => ctx.navigate('pipeline', { scenario: r.scenario_id, variant: r.variant_id })}>{r.variant_id}</button>
        {isRef && <span className="badge" style={{ background: 'var(--primary)', color: 'var(--on-primary, #fff)', marginLeft: 6 }}>기준</span>}
        {r.derived_from_variant && <span className="faint" style={{ marginLeft: 6, fontSize: 'var(--fs-caption)' }}>← {r.derived_from_variant}</span>}</span>
    } },
    // 예측 = which model basis the registered number rests on + whether today's inputs still give it (not a count)
    { key: 'pred', label: '예측 기준', width: 150, firstDir: -1,
      headTitle: '등록 예측의 기준 = config profile · power params · engine (cfg2 · pmp2 · e11)\n셀에는 예외만 표시: ⚠ 기준 = 설정/params/DVFS/engine 변경 · ⚠ 데이터 = variant YAML 변경 (표가 뜬 뒤 1~2초 안에 채워짐)\n표시 없음 = 현재 입력으로 같은 결과 또는 판정 불가 — hover의 상태 줄에서 구분\nhover = 기준 구성 · SW timing · 등록 횟수 · B<n> 클릭 = 기준 상세 · 그 외 클릭 = ID 복사\n(즉석 Simulate 결과는 표에 표시하지 않음 — hover에 건수)',
      sort: (r) => { const p = cov(r.variant_id)?.current_prediction; return p ? `${({ ok: 0, data: 1, basis: 2, unknown: 3 })[freshnessOf(p).level]}|${p.basis?.label ?? ''}` : null },
      title: (r) => { const c = cov(r.variant_id); if (!c?.current_prediction) return c?.simulation ? `등록 예측 없음 · ${simTooltip(c)}` : '등록 예측 없음'
        return `${predictionTooltip(c.current_prediction, shortIds.get(c.current_prediction.id), freshPending)}${c.simulation ? `\n\n${simTooltip(c)}` : ''}` },
      cellClass: (r) => { const p = cov(r.variant_id)?.current_prediction; const l = p ? freshnessOf(p).level : null; return l === 'basis' || l === 'data' ? 'fr-stale' : '' },
      render: (r) => { const p = cov(r.variant_id)?.current_prediction; if (!covQ.data) return null
        if (!p) return <span className="faint">—</span>
        const f = freshnessOf(p)
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- click-to-copy shortcut; the id is plain selectable text too
        return <span style={{ cursor: 'copy', display: 'inline-flex', alignItems: 'center', gap: 4 }} onClick={(e) => { e.stopPropagation(); copyId(p.id) }}>
          {/* exceptions only: ✓ (normal) / ? (not decidable) / … (checking) stay in the hover, not in the cell */}
          {!(freshPending && !p.freshness) && (f.level === 'basis' || f.level === 'data') && <span className={`fr fr-${f.level}`}>{f.text}</span>}
          {p.basis?.basis_id
            ? <BasisInfoButton basisId={p.basis.basis_id} label={p.basis.label} warn={!!p.basis.overrides?.length}
              title={`${predictionTooltip(p, shortIds.get(p.id), freshPending)}${p.basis.overrides?.length ? `\n기준 외 입력: ${p.basis.overrides.join(', ')}` : ''}\n클릭: 기준 상세`} />
            : <span className="mono">{p.basis?.label ?? '기준 ?'}</span>}</span> } },
    { key: 'meas', label: '실측', width: 110, firstDir: -1,
      headTitle: '대표 측정 날짜 (실측 우선, 없으면 합성) · SW≠ = 실측 trace로 등록한 예측의 SW build ≠ 측정 SW (정의값 예측은 비교 안 함)\nhover = 측정별 날짜 · SW · silicon · build · 클릭 = 실측 상세 (CPU · IP · BW 예측 대비 · rail · SW task) → 예측 ↔ 실측 페이지',
      sort: (r) => { const m = (cov(r.variant_id)?.measurements ?? [])[0]; return m ? `${m.synthetic ? 0 : 1}${m.at ?? ''}` : null },
      title: (r) => { const c = cov(r.variant_id); return c ? measTooltip(c) : '' },
      render: (r) => { const c = cov(r.variant_id); if (!covQ.data) return null
        const m = shownMeas(c)
        if (!c || !m) return c && (c.measurement || c.synthetic) ? <span>{c.measurement ? '실측' : '합성'}</span> : <span className="faint">—</span>
        const psw = predSw(c), swDiff = swDiffers(c, m)
        return <button type="button" className={`link-btn ${m.synthetic ? 'meas-syn' : ''}`} aria-label={`${r.variant_id} 실측 상세`}
          onClick={(e) => { e.stopPropagation(); const b = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMeasAt(measAt?.id === m.id ? null : { id: m.id, scenario: r.scenario_id, x: b.left, y: b.bottom }) }}>
          {m.synthetic ? '합성 ' : ''}{(m.at ?? '').slice(5, 10).replace('-', '/') || '날짜?'}{m.total_mw != null ? <span className="mono faint"> · {num(m.total_mw, 0)}</span> : null}{swDiff ? <span className="fr fr-basis" title={`예측 SW ${psw} ≠ 측정 SW ${m.sw_baseline_ref}`}> · SW≠</span> : null}</button> } },
    ...COLS.map((c): Column<VariantRow> => ({ key: c.key, label: c.label, width: c.key === 'codec' ? 190 : c.key === 'mode' ? 170 : 130,
      sort: c.key === 'rf' ? (r) => resFpsKey(r.design_conditions) : (r) => { const v = c.get(r.design_conditions); return v === MISSING ? null : v },
      title: (r) => c.get(r.design_conditions),
      cellClass: (r) => (r.variant_id !== reference && c.keys.some((k) => diffOf(r).has(k)) ? 'chg' : ''),
      render: (r) => c.get(r.design_conditions) })),
    { key: 'pw', label: 'Power mW · mA', width: 150, align: 'right', firstDir: -1, headTitle: `등록(current) 예측 total power · 조합 탐색에서 등록 · ${batteryNote(battery)}`,
      sort: (r) => board.get(r.variant_id)?.power.total_mw ?? null,
      render: (r) => { const b = board.get(r.variant_id); return b ? <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}><span className="mono">{num(b.power.total_mw, 0)}</span><span className="mono faint t-caption" title={batteryNote(battery)}>{maText(b.power.total_mw, battery)}</span>
        <ProvBadge compact prov={{ kind: 'registered', engine: 'Arch exploration', id: shortIds.get(b.id) ?? b.id, at: b.created_at, notes: [`CPU ${num(b.power.cpu_mw, 0)} · IP ${num(b.power.hw_mw, 0)} · BW ${num(b.power.bw_mw, 0)} mW`] }} /></span> : <span className="faint">—</span> } },
    { key: 'vd', label: '판정', width: 84, headTitle: `등록 예측의 timing 판정 — 클릭하면 사유. ${VERDICT_HELP}`, sort: (r) => { const v = board.get(r.variant_id)?.verdict; return v ? ({ fail: 0, clock_up: 1, ok: 2 } as Record<string, number>)[v] ?? 3 : null },
      render: (r) => { const b = board.get(r.variant_id), v = b?.verdict; if (!v) return <span className="faint">—</span>; const c = verdictChip(v as 'ok' | 'clock_up' | 'fail')
        return <button className={`badge ${c.cls} badge-btn`} title={b?.verdict_detail?.reasons?.[0] ?? '클릭 = 판정 사유'} aria-label={`${r.variant_id} 판정 상세`}
          onClick={(e) => { e.stopPropagation(); setVerdictAt(b?.verdict_detail ? { id: r.variant_id, x: e.clientX, y: e.clientY } : null) }}>{c.label}</button> } },
    // LLC allocation (MB) / SBWC DMA count — plain cells like the condition columns, yellow = differs from 기준
    ...(hasLever ? memCols : []),
    { key: 'load', label: 'Load', width: 84, firstDir: -1, sort: (r) => (r.severity ? SEVERITY_RANK[r.severity] ?? 0 : null), render: (r) => r.severity && <span className={`badge load-${r.severity}`}>{r.severity}</span> },
    { key: 'delta', label: '다른 조건', width: 84, align: 'right', firstDir: -1, headTitle: '기준 variant(파생은 부모)와 값이 다른 조건 수 — 노란 셀이 그 조건', sort: (r) => (r.variant_id === reference ? 0 : diffOf(r).size), render: (r) => <span className="mono">{r.variant_id === reference ? 0 : diffOf(r).size}</span> },
    { key: 'open', label: '', width: 124, render: (r) => <span style={{ display: 'inline-flex', gap: 8 }}>
      <button type="button" className="link-btn a-like" onClick={() => ctx.navigate('pipeline', { scenario: r.scenario_id, variant: r.variant_id })}>Pipeline</button>
      {behavior.get(r.scenario_id)?.has(r.variant_id) && <button type="button" className="link-btn a-like" title="full-stack timing · cadence · processing flow" onClick={() => ctx.navigate('behavior', { scenario: r.scenario_id, variant: r.variant_id })}>Behavior</button>}</span> },
  ]
  // G-07: all-empty / single-value data columns are hidden by default (over the base list, not the facet filter)
  const [showIdle, setShowIdle] = usePref('explorer.idleCols', false)
  const dataReady = !!covQ.data && !boardQ.loading && !variantsQ.loading && !leverQ.loading
  const idle = dataReady ? idleColumns(columns, rows.filter((r) => showDerived || !r.derived_from_variant),
    ['pred', 'meas', 'pw', 'vd', 'llc', 'sbwc', 'votf', 'load', ...COLS.map((c) => c.key)], (c) => (typeof c.label === 'string' ? c.label : c.key),
    // compare the shown text where a sort key is coarser (rf: short side only · 실측: date · LLC: +? · vOTF: which links)
    { meas: (r) => measCellKey(cov(r.variant_id)), llc: (r) => { const t = llcText(memOf(r.variant_id)); return t === MISSING ? null : t },
      votf: (r) => (memOf(r.variant_id)?.votf?.length ? memOf(r.variant_id)!.votf!.join(', ') : null), ...Object.fromEntries(COLS.map((c) => [c.key, (r: VariantRow) => { const v = c.get(r.design_conditions); return v === MISSING ? null : v }])) }) : []
  const shownColumns = showIdle ? columns : columns.filter((c) => !idle.some((i) => i.key === c.key))
  const idleTitle = idle.map((i) => `${i.label}: ${i.kind === 'empty' ? '전부 비어 있음' : `모두 ${i.value}`}`).join('\n')

  return (
    <PageLayout id="explorer" top={
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span className="muted" style={{ fontSize: 'var(--fs-body)', marginRight: 4 }}>Scenario type <span className="faint t-caption">(scenario 수)</span></span>
        <button className={`tpill ${type === 'all' ? 'on' : ''}`} onClick={() => ctx.navigate(undefined, { type: 'all' })} title={`${ctx.catalog.length} scenarios · ${totalVariants} variants`}><Icon name="all" />전체 <span className="cnt">({ctx.catalog.length})</span></button>
        {CATEGORY_ORDER.filter((c) => byType.get(c)).map((c) => (
          <button key={c} className={`tpill cat ${type === c ? 'on' : ''}`} style={catStyle(c)} onClick={() => ctx.navigate(undefined, { type: c, scenario: ctx.catalog.find((s) => primaryCategory(s.category) === c)?.scenario_id, variant: undefined })} title={`${byType.get(c)} scenarios · ${variantsByType.get(c) ?? 0} variants`}>
            <Icon name={c} />{CATEGORY_LABEL[c]} <span className="cnt">({byType.get(c)})</span></button>
        ))}
        {behaviorQ.data && <span className="bh-filter" role="group" aria-label="Behavior filter">
          <span className="muted" style={{ fontSize: 'var(--fs-body)' }} title="full-stack trace 또는 hand-off flow(sdb.handoff/1)가 등록된 scenario">Behavior</span>
          {(['all', 'with', 'without'] as const).map((k) => {
            const shown = k === 'all' ? inType : inType.filter((c) => (k === 'with') === behavior.has(c.scenario_id))
            const n = shown.length
            // the filter may hide the current scenario: move scenario / variant / picks together, never only the list
            const pick = () => {
              const bhParam = k === 'all' ? undefined : k
              if (shown.some((c) => c.scenario_id === selected?.scenario_id)) { ctx.navigate(undefined, { bh: bhParam }); return }
              ctx.navigate(undefined, { bh: bhParam, scenario: shown[0]?.scenario_id, variant: undefined }); setFacets({}); setPicked(new Set())
            }
            return <button key={k} className={`tpill ${bh === k ? 'on' : ''}`} onClick={pick}>
              {{ all: '전체', with: '등록', without: '미등록' }[k]} <span className="cnt">({n})</span></button>
          })}
        </span>}
      </div>} main={
      <div className="explorer">
        <section className="panel scn-list" aria-label="Scenario 목록" style={{ width: listW.size }}>
          <div className="panel-head"><span className="muted" style={{ fontSize: 'var(--fs-caption)', fontWeight: 600 }}>{(CATEGORY_LABEL[type] ?? '전체').toUpperCase()} · scenario ({scenarios.length}) · variant ({scenarios.reduce((n, s) => n + s.variant_count, 0)})</span></div>
          <div ref={scenarioScroll} style={{ overflowY: 'auto' }}>
            {scenarios.map((s, i) => { const cat = primaryCategory(s.category); const head = type === 'all' && (i === 0 || primaryCategory(scenarios[i - 1].category) !== cat)
              const inCat = scenarios.filter((x) => primaryCategory(x.category) === cat)
              return <div key={s.scenario_id} className="scn-wrap" style={catStyle(cat)}>
              {head && <div className="scn-group"><span className="scn-dot" />{CATEGORY_LABEL[cat] ?? cat} <span className="cnt">scenario {inCat.length} · variant {inCat.reduce((n, x) => n + x.variant_count, 0)}</span></div>}
              <button className={`scn-item ${s.scenario_id === selected?.scenario_id ? 'on' : ''}`}
                onClick={() => { ctx.navigate(undefined, { scenario: s.scenario_id, variant: undefined }); setFacets({}); setPicked(new Set()) }}>
                <span className="nm">{s.scenario_name} <span className="cnt" title="variant 수">({s.variant_count})</span>
                  {behavior.has(s.scenario_id) && <span className="bh-badge" title={`Behavior 등록 variant: ${[...behavior.get(s.scenario_id)!].join(', ')}`}>Behavior {behavior.get(s.scenario_id)!.size}</span>}</span>
                <span className="ds">{scenarioPurpose(s.scenario_id).split(/[·:]/)[1]?.trim().slice(0, 42) ?? ''}</span>
                <span className="ct">variant {s.variant_count} · node {s.node_count} · buffer {s.buffer_count}</span>
              </button></div> })}
          </div>
        </section>
        <Resizer axis="x" label="Scenario 목록 폭" {...listW.bind} onReset={listW.reset} />
        <section className="panel" aria-label="Variant 목록" style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          {selected && <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '14px 16px', borderBottom: '1px solid var(--line-soft)' }}>
            <div className="selection-heading">
              <h2>{selected.scenario_name}</h2>
              <span className="match-count" role="status">{visible.length} / {rows.length}개 일치</span>
              {filtering && <button className="btn sm" onClick={clearFilters}>필터 해제</button>}
              <span className="grow" />
              <label className="reference-choice">기준
                <select value={reference} aria-label="기준 Variant" onChange={(e) => setRefChoice((r) => ({ ...r, [selected.scenario_id]: e.target.value }))}>
                  {rows.filter((r) => !r.derived_from_variant).map((r) => <option key={r.variant_id} value={r.variant_id}>{r.variant_id}{selected && preferredReference(selected.scenario_id, [r.variant_id], '') === r.variant_id ? ' (기본 기준)' : r.variant_id === medoid ? ' (대표·자동)' : ''}</option>)}
                </select>
              </label>
            </div>
            <details className="desc-box" open={descOpen} onToggle={(e) => setDescOpen((e.currentTarget as HTMLDetailsElement).open)}>
              <summary title={descOpen ? '설명 접기' : '설명 펼치기'}>
                <span className="desc-caret" aria-hidden="true">{descOpen ? '▾' : '▸'}</span>
                {descOpen ? <span className="faint" style={{ fontSize: 'var(--fs-caption)' }}>설명 · 구성 · Load</span> : <span className="desc-line">
                  <span>{scenarioPurpose(selected.scenario_id).split(/[.·:]/).slice(0, 2).join(' · ').slice(0, 60)}</span>
                  {isCamera && rows.length > 0 && <span className="faint">· {modeBreakdown(rows.filter((r) => !r.derived_from_variant)).map(({ mode, count }) => `${mode === 'kpi' ? 'KPI' : MODE_LABEL[mode]} ${count}`).join(' / ')}</span>}
                  <span className="faint">· Load {Object.entries(selected.severity_counts).map(([k, v]) => `${k} ${v}`).join(' / ')}</span></span>}
              </summary>
              <p>{scenarioPurpose(selected.scenario_id)}</p>
              {isCamera && rows.length > 0 && <div className="facet-row"><span className="faint" style={{ fontSize: 'var(--fs-caption)' }}>구성</span>
                {modeBreakdown(rows.filter((r) => !r.derived_from_variant)).map(({ mode, count }) => <span key={mode} className="focus">{mode === 'kpi' ? 'Video recording · 기본 KPI' : MODE_LABEL[mode]} <span className="cnt">({count})</span></span>)}
                {derivedCount > 0 && <span className="focus">파생(explored/timing) <span className="cnt">({derivedCount})</span></span>}</div>}
              {isCamera && <div className="facet-row"><span className="faint" style={{ fontSize: 'var(--fs-caption)' }}>검토 초점</span>
                {(() => { const f = focusFor(rows); return <>{f.slice(0, 6).map((x) => <span key={x} className="focus">{x}</span>)}{f.length > 6 && <span className="faint" style={{ fontSize: 'var(--fs-caption)' }} title={f.slice(6).join(' · ')}>+{f.length - 6}</span>}</> })()}</div>}
              <div className="facet-row"><span className="faint" style={{ fontSize: 'var(--fs-caption)' }}>Load</span>
                {Object.entries(selected.severity_counts).map(([k, v]) => <span key={k} className={`badge load-${k}`}>{k} <span className="cnt">({v})</span></span>)}
                <span className="faint" style={{ fontSize: 'var(--fs-caption)' }}>· 작성자가 저장한 부하 등급이며 KPI 통과 여부가 아닙니다</span></div>
            </details>
            <div className="facet-row">
              {facetKeys.map((k) => {
                const counts = new Map<string, number>()
                rows.filter((r) => !r.derived_from_variant).forEach((r) => { const v = facetValue(k, r.design_conditions); if (v) counts.set(v, (counts.get(v) ?? 0) + 1) })
                return (
                  <span key={k} className={`facet-group fg-${k}`} role="group" aria-label={`${FACET_LABEL[k]} filter`}>
                    <span className="fg-label">{FACET_LABEL[k]}</span>
                    {[...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([v, n]) => (
                      <button key={v} aria-pressed={!!facets[k]?.has(v)} className={`facet ${facets[k]?.has(v) ? 'on' : ''}`} onClick={() => toggleFacet(k, v)}>{v} <span className="cnt">({n})</span></button>
                    ))}
                  </span>
                )
              })}
              <span className="input variant-filter"><Icon name="search" size={14} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Variant · 조건 검색" aria-label="variant 검색" /></span>
              {idle.length > 0 && <button className="btn sm" onClick={() => setShowIdle((s) => !s)} aria-pressed={showIdle}
                title={`${showIdle ? '비교 신호 없는 열 다시 숨기기' : '숨긴 열 보기'} — 이 scenario variant 전체에서\n${idleTitle}`}>
                {showIdle ? `${idle.length}열 숨기기` : `숨김 ${idle.length}열: 빈 ${idle.filter((i) => i.kind === 'empty').length} · 같은 값 ${idle.filter((i) => i.kind === 'constant').length}`}</button>}
            </div>
          </div>}
          <div ref={scroll} className="table-scroll" style={{ flexGrow: 1 }}>
            {variantsQ.error && <ErrorState error={variantsQ.error} retry={variantsQ.retry} style={{ margin: 12 }} />}
            <DataTable visit={visit} id="explorer.variants" columns={shownColumns} rows={visible} rowKey={(r) => r.variant_id}
              rowClass={(r) => (r.variant_id === reference ? 'sel' : '')} stickyTop={isRef} />
            {variantsQ.data && !visible.length && <div className="empty">{filtering ? <>조건에 맞는 Variant가 없습니다. <button className="btn" onClick={clearFilters}>필터 해제</button></> : '표시할 Variant가 없습니다.'}</div>}
            {variantsQ.loading && <Busy label="variant 목록 불러오는 중" skeleton="table" rows={5} />}
          </div>
          {measAt && <MeasurePopover measId={measAt.id} at={measAt} project={ctx.project} onClose={() => setMeasAt(null)}
            onEvidence={() => { const m = measAt; setMeasAt(null); ctx.navigate('calibration', { scenario: m.scenario, m: m.id }) }} />}
          {verdictAt && board.get(verdictAt.id)?.verdict_detail && <VerdictPopover d={board.get(verdictAt.id)!.verdict_detail!} at={verdictAt} onClose={() => setVerdictAt(null)}
            onTiming={() => { const id = verdictAt.id; setVerdictAt(null); ctx.navigate('timing', { scenario: selected?.scenario_id, variant: id }) }} />}
          <div className="footer-bar">
            <button className="selection-count" disabled={!picked.size} onClick={() => setPicked(new Set())} aria-label={picked.size + '개 선택 · 모두 해제'}>{picked.size}개 선택{picked.size > 0 && ' ×'}</button>
            {covQ.data && (() => { const base = rows.filter((r) => !r.derived_from_variant); const p = base.filter((r) => (cov(r.variant_id)?.simulation ?? 0) > 0 || cov(r.variant_id)?.current_prediction).length; const m = base.filter((r) => (cov(r.variant_id)?.measurement ?? 0) > 0).length
              return <span style={{ fontSize: 'var(--fs-caption)', whiteSpace: 'nowrap' }} title="파생 제외 기본 variant 기준">예측 <b>{p}</b>/{base.length} · 실측 <b>{m}</b>/{base.length}</span> })()}
            <span className="selection-help">노란 셀은 기준과 다른 값입니다. 파생 항목은 부모와 비교합니다.</span>
            {derivedCount > 0 && <label className="muted" style={{ fontSize: 'var(--fs-caption)', display: 'flex', gap: 6 }}><input type="checkbox" checked={showDerived} onChange={(e) => setShowDerived(e.target.checked)} />파생 {derivedCount}개 표시</label>}
            <span className="grow" />
            <button className="btn" disabled={!picked.size || !byId.has([...picked][0])} onClick={() => ctx.navigate('pipeline', { scenario: selected?.scenario_id, variant: [...picked][0] })}>Pipeline 열기</button>
            <button className="btn primary" disabled={compareIds.length < 2} onClick={() => ctx.navigate('compare', { scenario: selected?.scenario_id, variants: compareIds.join(',') })}>
              {compareIds.length < 2 ? '기준과 비교' : '기준 포함 ' + compareIds.length + '개 비교'}</button>
          </div>
        </section>
      </div>} />
  )
}
