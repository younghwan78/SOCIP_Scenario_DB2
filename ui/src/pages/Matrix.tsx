import './Selection.css'
import { useListVisit, useListScroll, useVisitState } from '../lib/listVisit'
import { useMemo } from 'react'
import { usePref } from '../components/Layout'
import type { Ctx } from '../App'
import { ExperimentEntry } from '../components/CandidateReview'
import { api, type VariantRow } from '../lib/api'
import { leverColumn } from '../components/LeverTag'
import { useAsync } from '../lib/route'
import { matrixColumns, medoidId } from '../lib/conditions'
import { scenarioPurpose } from '../lib/guides'
import { PageLayout } from '../components/Layout'
import { Icon } from '../components/Icons'
import { DataTable, type Column, type RowGroup } from '../components/DataTable'
import { SEVERITY_RANK, resFpsKey } from '../lib/defaults'
import { MISSING } from '../lib/conditions'
import { canonicalOf, formatItems } from '../lib/projects'
import { archApi, type BoardRow, type FreshRow } from '../lib/archExplore'
import { calibrationApi } from '../lib/calibration'
import { fmt, verdictChip } from '../lib/timingBudget'
import { Busy, ErrorState } from '../components/StatusViews'

/** MAT-02: per variant — registered prediction, its timing verdict and how trustworthy it is (measured / stale). */
export interface PredCell { row: BoardRow | null; fresh: FreshRow | null; measured: number | null }
export function provenanceText(c: PredCell | undefined): { text: string; cls: string; tip: string } {
  if (!c?.row) return { text: '미등록', cls: 'v-fail', tip: '예측 현황에 current prediction 없음 — 조합 탐색 후 등록' }
  if (c.fresh?.status === 'stale') return { text: '입력 변경', cls: 'v-warn', tip: `등록 후 입력이 바뀜: ${c.fresh.reasons.join(', ')}` }
  if (c.measured) return { text: `실측 ${c.measured}`, cls: 'v-ok', tip: '실측 evidence 있음 — Calibration에서 예측 대비 확인' }
  return { text: '예측만', cls: 'v-info', tip: `run ${c.row.run_id} · ${c.row.selection_rule}${c.measured === null ? ' · 실측 coverage 미확인' : ''}` }
}

const COLS = ['Res · fps', 'Mode · Format', 'Output · HDR', 'Stab', 'Camera', 'Codec · Rate', 'Screen']

export function MatrixPage({ ctx }: { ctx: Ctx }) {
  const q = useAsync(() => api.matrix(ctx.project || undefined), [ctx.project])
  const visit = useListVisit('matrix:' + ctx.project)
  const [open, setOpen] = useVisitState<Set<string>>(visit, 'open', () => new Set(ctx.catalog.filter((c) => ['uc-cam-recording', 'uc-cam-preview', 'uc-cam-capture'].includes(canonicalOf(c))).map((c) => c.scenario_id)))
  const [search, setSearch] = useVisitState(visit, 'search', '')
  const [load, setLoad] = useVisitState(visit, 'load', '')
  const [picked, setPicked] = useVisitState<Set<string>>(visit, 'picked', new Set())
  const [grouped, setGrouped] = usePref('matrix.grouped', true)
  const [showPred, setShowPred] = usePref('matrix.pred', true)
  const scenIds = useMemo(() => [...new Set((q.data?.items ?? []).map((r) => r.scenario_id))].sort(), [q.data])
  const predQ = useAsync(() => (!showPred || !scenIds.length ? Promise.resolve(null) : Promise.all([
    archApi.board(undefined, ctx.project || undefined).catch(() => ({ rows: [] as BoardRow[] })),
    archApi.freshness(undefined, ctx.project || undefined).catch(() => null),
    calibrationApi.coverageBatch(scenIds),
  ]).then(([b, f, cov]) => {
    const m = new Map<string, PredCell>()
    const cell = (k: string) => m.get(k) ?? (m.set(k, { row: null, fresh: null, measured: null }), m.get(k)!)
    for (const r of b.rows) if (r.status === 'current') cell(`${r.scenario_id}::${r.variant_id}`).row = r
    for (const x of f?.rows ?? []) cell(`${x.scenario_id}::${x.variant_id}`).fresh = x
    for (const x of cov) if (x) for (const [vid, c] of Object.entries(x[1])) cell(`${x[0]}::${vid}`).measured = c.measurement
    return m
  })), [showPred, scenIds.join(','), ctx.project])
  const predOf = (r: VariantRow) => predQ.data?.get(`${r.scenario_id}::${r.variant_id}`)

  const groups = useMemo(() => {
    const m = new Map<string, VariantRow[]>()
    for (const r of q.data?.items ?? []) {
      if (!m.has(r.scenario_id)) m.set(r.scenario_id, [])
      m.get(r.scenario_id)!.push(r)
    }
    const order = ctx.catalog.map((c) => c.scenario_id)
    return [...m.entries()].sort((a, b) => (order.indexOf(a[0]) - order.indexOf(b[0])) || a[0].localeCompare(b[0]))
      .sort((a, b) => Number(!a[0].includes('camera')) - Number(!b[0].includes('camera')))
  }, [q.data, ctx.catalog])

  const [provFilter, setProvFilter] = useVisitState(visit, 'provFilter', '')
  const scroll = useListScroll(visit, !!q.data && (!showPred || !predQ.loading))
  const filtering = !!(search || load || (showPred && provFilter))
  const clearFilters = () => { setSearch(''); setLoad(''); setProvFilter('') }
  const match = (r: VariantRow) => (!load || r.severity === load) && (!showPred || !provFilter || !predQ.data || provenanceText(predOf(r)).text.replace(/ \d+$/, '') === provFilter) && (!search || search.toLowerCase().split(/\s+/).every((t) => `${r.variant_id} ${Object.values(r.design_conditions).join(' ')}`.toLowerCase().includes(t)))
  const provCount: Record<string, number> = {}
  if (predQ.data) for (const r of q.data?.items ?? []) { const t = provenanceText(predOf(r)).text.replace(/ \d+$/, ''); provCount[t] = (provCount[t] ?? 0) + 1 }
  const provSummary = `전체 ${q.data?.items.length ?? 0} = 등록 ${(provCount['입력 변경'] ?? 0) + (provCount['예측만'] ?? 0) + (provCount['실측'] ?? 0)} (실측 ${provCount['실측'] ?? 0} · 입력 변경 ${provCount['입력 변경'] ?? 0}) + 미등록 ${provCount['미등록'] ?? 0}`
  const pickedScenarios = new Set([...picked].map((k) => k.split('::')[0]))
  const total = q.data?.items.length ?? 0
  const refs = useMemo(() => new Map(groups.map(([sid, rows]) => {
    const id = medoidId(rows)
    return [sid, { id, cols: matrixColumns(rows.find((r) => r.variant_id === id)?.design_conditions ?? {}) }]
  })), [groups])
  const rowsOf = (sid: string) => groups.find(([s]) => s === sid)?.[1] ?? []
  const hasLever = (q.data?.items ?? []).some((r) => { const m = r.memory_levers; return !!(m?.llc?.length || m?.compressed?.length || m?.votf?.length) })
  const toggle = (sid: string) => setOpen((o) => { const s = new Set(o); if (s.has(sid)) s.delete(sid); else s.add(sid); return s })
  const columns: Column<VariantRow>[] = [
    { key: 'pick', label: '', width: 34, minWidth: 30, render: (r) => { const key = `${r.scenario_id}::${r.variant_id}`
      return <input type="checkbox" aria-label={`${r.variant_id} 선택`} checked={picked.has(key)} onChange={() => setPicked((p) => { const s = new Set(p); if (s.has(key)) s.delete(key); else s.add(key); return s })} /> } },
    { key: 'variant', label: 'Variant', width: 280, sticky: true, sort: (r) => r.variant_id, title: (r) => r.variant_id,
      render: (r) => <span className="mono">{r.variant_id}{r.derived_from_variant && <span className="faint" style={{ fontSize: 'var(--fs-caption)', marginLeft: 6 }}>← {r.derived_from_variant}</span>}</span> },
    { key: 'experiment', label: '실험 · 저장 후보 Δ', width: 190, headTitle: '각 variant의 마지막 저장 후보와 당시 고정 기준의 차이. 현재 표의 등록 예측과 별도입니다.', render: (r) => <ExperimentEntry scope={{ project_ref: ctx.project, scenario_id: r.scenario_id, variant_id: r.variant_id }} /> },
    ...COLS.map((c): Column<VariantRow> => ({ key: c, label: c, width: c === 'Mode · Format' || c === 'Codec · Rate' ? 170 : 130,
      sort: c === 'Res · fps' ? (r) => resFpsKey(r.design_conditions) : (r) => { const v = matrixColumns(r.design_conditions)[c]; return v === MISSING ? null : v },
      title: (r) => matrixColumns(r.design_conditions)[c],
      cellClass: (r) => { const ref = refs.get(r.scenario_id); return ref && r.variant_id !== ref.id && matrixColumns(r.design_conditions)[c] !== ref.cols[c] ? 'chg' : '' },
      render: (r) => matrixColumns(r.design_conditions)[c] })),
    // Lever column only when some variant uses LLC / compression / vOTF (keeps the table width otherwise)
    ...(hasLever ? [leverColumn<VariantRow>((r) => r.memory_levers ?? null, (r) => { const ref = refs.get(r.scenario_id); return !ref || r.variant_id === ref.id ? undefined : rowsOf(r.scenario_id).find((x) => x.variant_id === ref.id)?.memory_levers ?? null })] : []),
    { key: 'load', label: 'Load', width: 84, firstDir: -1, sort: (r) => (r.severity ? SEVERITY_RANK[r.severity] ?? 0 : null), render: (r) => r.severity && <span className={`badge load-${r.severity}`}>{r.severity}</span> },
    ...(showPred ? [
      { key: 'pred_mw', align: 'right', label: '등록 mW', width: 90, firstDir: -1, sort: (r) => predOf(r)?.row?.power.total_mw ?? null,
        title: (r) => { const p = predOf(r)?.row; return p ? `CPU ${fmt(p.power.cpu_mw, 0)} · IP ${fmt(p.power.hw_mw, 0)} · BW ${fmt(p.power.bw_mw, 0)} mW · ${p.case_key}` : '' },
        render: (r) => { const p = predOf(r)?.row; return p ? <span className="mono">{fmt(p.power.total_mw, 0)}</span> : <span className="faint">—</span> } },
      { key: 'pred_verdict', label: '판정', width: 78, sort: (r) => predOf(r)?.row?.verdict ?? null,
        hint: (r) => predOf(r)?.row?.verdict_detail?.reasons?.join('\n'),
        render: (r) => { const p = predOf(r)?.row; if (!p) return null; const v = verdictChip(p.verdict as never); return <span className={`badge ${v.cls}`}>{v.label}</span> } },
      { key: 'pred_src', label: '근거', width: 92, sort: (r) => provenanceText(predOf(r)).text,
        render: (r) => { if (!predQ.data) return null; const t = provenanceText(predOf(r)); return <span className={`badge ${t.cls}`} title={t.tip}>{t.text}</span> } },
    ] as Column<VariantRow>[] : []),
  ]
  const flatRows = groups.flatMap(([, rows]) => rows.filter(match))
  const flatCols: Column<VariantRow>[] = [columns[0], { key: 'scenario', label: 'Scenario', width: 170, sort: (r) => r.scenario_name ?? r.scenario_id, title: (r) => r.scenario_id, render: (r) => r.scenario_name ?? r.scenario_id }, ...columns.slice(1)]
  const tableGroups: RowGroup<VariantRow>[] = groups.map(([sid, rows]) => {
    const shown = rows.filter(match)
    const isOpen = open.has(sid) || filtering
    const name = rows[0]?.scenario_name ?? sid
    return { id: sid, open: isOpen, onToggle: () => toggle(sid), rows: shown, header: (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
        <span className="faint" style={{ width: 12 }}>{isOpen ? '▾' : '▸'}</span><b>{name}</b>
        <span className="mono faint t-caption">{shown.length} / {rows.length}</span>
        <span className="muted" style={{ fontSize: 'var(--fs-caption)', whiteSpace: 'normal' }}>{scenarioPurpose(sid).slice(0, 70)}{scenarioPurpose(sid).length > 70 ? '…' : ''}</span>
        <span className="sr-only">{sid}</span>
      </span>) }
  })

  return (
    <PageLayout id="matrix" top={
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 'var(--fs-title)' }}>전체 Variant Matrix</h2>
        <span className="match-count" role="status">Scenario {groups.length} · {flatRows.length} / {total}개 일치</span>
        {filtering && <button className="btn sm" onClick={clearFilters}>필터 해제</button>}
        {showPred && predQ.data && <span className="faint" style={{ fontSize: 'var(--fs-caption)' }}>{provSummary}</span>}
        <span className="grow" />
        <span className="input variant-filter"><Icon name="search" size={14} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Variant · 조건 검색" aria-label="Variant 검색" /></span>
        <select value={load} onChange={(e) => setLoad(e.target.value)} aria-label="Load">
          <option value="">Load: 전체</option>{['light', 'medium', 'heavy', 'critical'].map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <div className="seg sm" role="group" aria-label="묶음">
          <button className={grouped ? 'on' : ''} onClick={() => setGrouped(true)} title="scenario별 그룹 · 정렬은 그룹 안에서">Scenario별</button>
          <button className={!grouped ? 'on' : ''} onClick={() => setGrouped(false)} title="전체 variant를 한 표로 · 정렬이 전체에 적용">전체 한 표</button>
        </div>
        <label className="faint" style={{ fontSize: 'var(--fs-caption)', display: 'inline-flex', gap: 4, alignItems: 'center' }} title="등록 예측 power · timing 판정 · 근거(실측 / 예측만 / 입력 변경 / 미등록)">
          <input type="checkbox" checked={showPred} onChange={(e) => { setShowPred(e.target.checked); setProvFilter('') }} />예측 열</label>
        {showPred && predQ.data && <select value={provFilter} onChange={(e) => setProvFilter(e.target.value)} aria-label="근거 filter" title={provSummary}>
          <option value="">근거: 전체</option>{['미등록', '입력 변경', '예측만', '실측'].map((x) => <option key={x} value={x}>{x} ({provCount[x] ?? 0})</option>)}
        </select>}
        {grouped && <><button className="btn" onClick={() => setOpen(new Set(groups.map(([g]) => g)))}>모두 펼치기</button>
        <button className="btn" onClick={() => setOpen(new Set())}>모두 접기</button></>}
      </div>} main={<>
      {q.error && <ErrorState error={q.error} retry={q.retry} />}
      <div ref={scroll} className="panel table-scroll" style={{ flexGrow: 1 }}>
        {grouped ? <DataTable visit={visit} id="matrix" columns={columns} groups={tableGroups.filter((g) => g.rows.length || !filtering)} rowKey={(r) => `${r.scenario_id}::${r.variant_id}`}
          rowClass={(r) => (r.variant_id === refs.get(r.scenario_id)?.id ? 'sel' : '')} pinTop={(r) => r.variant_id === refs.get(r.scenario_id)?.id} />
          : <DataTable visit={visit} id="matrix.flat" columns={flatCols} rows={flatRows} rowKey={(r) => `${r.scenario_id}::${r.variant_id}`}
            rowClass={(r) => (r.variant_id === refs.get(r.scenario_id)?.id ? 'sel' : '')} />}
        {q.data && !flatRows.length && <div className="empty">{filtering ? <>조건에 맞는 Variant가 없습니다. <button className="btn" onClick={clearFilters}>필터 해제</button></> : '등록된 Variant가 없습니다.'}</div>}
        {q.loading && <Busy label="전체 Matrix 불러오는 중" skeleton="table" />}
      </div>
      <div className="matrix-footer">
        <span className="selection-help">{grouped ? 'Scenario 안에서 정렬' : '전체 정렬'} · 노란 셀은 대표 Variant와 다른 값입니다. —는 해당 없음 또는 미등록입니다.</span>
        <span className="grow" />
        {picked.size > 0 && <button className="selection-count" onClick={() => setPicked(new Set())}>Scenario {pickedScenarios.size}개 · 선택 해제 ×</button>}
        <button className="btn primary" disabled={picked.size < 2}
          onClick={() => ctx.navigate('compare', { items: formatItems([...picked].map((k) => { const [scenario, variant] = k.split('::'); return { scenario, variant } })), variants: undefined })}>선택 {picked.size}개 비교</button>
      </div>
      </>} />
  )
}
