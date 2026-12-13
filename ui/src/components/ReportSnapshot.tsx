// R-4 · R-3 (12-01 §4, D-10): the variant table inside a report and the comparison of two reports, from their frozen
// snapshots. Values are shown as stored; Δ = B − A of two stored numbers (lib/reportSnapshot.ts).
import { useMemo, useState } from 'react'
import type { Ctx } from '../App'
import type { ReportMeta } from '../lib/archExplore'
import { useAsync } from '../lib/route'
import { num, signedNum } from '../lib/format'
import { compareCriteria, compareRisks, compareRows, reportSnapshotApi, scenarioRows, type CompareRow, type ScenarioRow } from '../lib/reportSnapshot'
import { Card } from './ui/Card'
import { Badge } from './ui/Badge'
import { DataTable, type Column } from './DataTable'
import { Busy, EmptyState, ErrorState } from './StatusViews'

const spec = (ok: boolean | null) => (ok === null ? '—' : ok ? 'ok' : 'fail')
const reportLabel = (r: ReportMeta) => `${r.generated_at?.slice(0, 16).replace('T', ' ') ?? '—'} · ${r.scope === 'project' ? '과제' : 'run'} · ${r.status} · ${r.title}`

export function ReportSnapshotPanel({ report, reports, ctx }: { report: ReportMeta; reports: ReportMeta[]; ctx: Ctx }) {
  const cur = useAsync(() => reportSnapshotApi.detail(report.id), [report.id])
  const rows = useMemo(() => scenarioRows(cur.data?.snapshot), [cur.data])
  const open = (r: { scenario_id: string; variant_id: string }) => ctx.navigate('timing', { scenario: r.scenario_id, variant: r.variant_id })
  const cols: Column<ScenarioRow>[] = [
    { key: 'variant', label: 'Variant', width: 230, sticky: true, sort: (r) => r.variant_id, render: (r) => <span className="mono">{r.variant_id}</span> },
    { key: 'scenario', label: 'Scenario', width: 200, sort: (r) => r.scenario_id, render: (r) => <span className="mono faint">{r.scenario_id}</span> },
    { key: 'group', label: '분류', width: 130, sort: (r) => r.group, render: (r) => r.group || '—' },
    { key: 'fps', label: 'fps', width: 60, align: 'right', sort: (r) => r.fps, render: (r) => num(r.fps, 0) },
    { key: 'spec', label: '판정', width: 64, sort: (r) => spec(r.spec_ok), render: (r) => <span className={`badge ${r.spec_ok === false ? 'v-fail' : r.spec_ok ? 'v-ok' : ''}`}>{spec(r.spec_ok)}</span>, text: (r) => spec(r.spec_ok) },
    { key: 'total', label: 'Total mW', width: 90, align: 'right', firstDir: -1, sort: (r) => r.total_mw, render: (r) => num(r.total_mw, 1) },
    { key: 'cpu', label: 'CPU', width: 76, align: 'right', firstDir: -1, sort: (r) => r.cpu_mw, render: (r) => num(r.cpu_mw, 1) },
    { key: 'hw', label: 'IP (HW)', width: 76, align: 'right', firstDir: -1, sort: (r) => r.hw_mw, render: (r) => num(r.hw_mw, 1) },
    { key: 'bw', label: 'BW', width: 76, align: 'right', firstDir: -1, sort: (r) => r.bw_mw, render: (r) => num(r.bw_mw, 1) },
    { key: 'bwmbs', label: 'BW MB/s', width: 90, align: 'right', firstDir: -1, sort: (r) => r.bw_mbs, render: (r) => num(r.bw_mbs, 0) },
    { key: 'margin', label: 'SW 여유 %', width: 90, align: 'right', sort: (r) => r.sw_margin_pct, render: (r) => num(r.sw_margin_pct, 1), hint: (r) => (r.sw_margin_basis ? `보고서 SW margin (${r.sw_margin_basis})` : null) },
    { key: 'reasons', label: '미달 이유', width: 260, render: (r) => <span className="faint">{r.reasons.join(' · ') || '—'}</span> },
    { key: 'go', label: '', width: 92, exportLabel: '이동', text: () => '', render: (r) => <button type="button" className="btn tb-mini" onClick={(e) => { e.stopPropagation(); ctx.navigate('predictions', { sf: r.scenario_id }) }}>예측 현황</button> },
  ]
  return <div className="tb-grid">
    <Card id="rpt-variants" title={`보고서 안 variant${rows.length ? ` (${rows.length})` : ''}`} defaultWide
      note="보고서 snapshot에 저장된 값 그대로 · 검색 · 정렬 · CSV · 행 클릭 = Timing Budget">
      {cur.error && <ErrorState error={cur.error} retry={cur.retry} what="보고서 snapshot" />}
      {cur.loading && <Busy label="보고서 snapshot 불러오는 중" subject={report.id} skeleton="table" rows={4} />}
      {cur.data && !rows.length && <EmptyState title="이 보고서 snapshot에는 variant 표가 없습니다" reason="이전 형식의 보고서이거나 탐색 결과가 비어 있습니다." />}
      {rows.length > 0 && <div className="table-x"><DataTable id="rpt.variants" tools={{ filename: `${report.id}-variants` }} columns={cols} rows={rows}
        rowKey={(r) => `${r.scenario_id}|${r.variant_id}`} onRowClick={open} defaultSort={{ key: 'total', dir: -1 }} /></div>}
    </Card>
    <ReportCompare current={report} reports={reports} currentSnap={cur.data?.snapshot} onOpen={open} />
  </div>
}

function ReportCompare({ current, reports, currentSnap, onOpen }: {
  current: ReportMeta; reports: ReportMeta[]; currentSnap: ReportDetailSnap; onOpen: (r: { scenario_id: string; variant_id: string }) => void
}) {
  // A = an earlier report (default: the newest other report of the same project and scope), B = the open report
  const others = useMemo(() => reports.filter((r) => r.id !== current.id).sort((x, y) => (y.generated_at ?? '').localeCompare(x.generated_at ?? '')), [reports, current.id])
  const fallback = others.find((r) => r.project_ref === current.project_ref && r.scope === current.scope && (r.generated_at ?? '') <= (current.generated_at ?? '')) ?? others[0]
  const [picked, setPicked] = useState<string>('')
  // A pick made for another open report may now be the open report itself (A = B) or gone from the list
  const otherId = (others.some((r) => r.id === picked) ? picked : '') || fallback?.id || ''
  const other = useAsync(() => (otherId ? reportSnapshotApi.detail(otherId) : Promise.resolve(null)), [otherId])
  const [changedOnly, setChangedOnly] = useState(true)
  const a = other.data?.snapshot, b = currentSnap
  const rows = useMemo(() => (a && b ? compareRows(a, b) : []), [a, b])
  const changed = (r: CompareRow) => r.only !== null || r.spec_changed || r.fps_changed || Math.abs(r.d_total ?? 0) >= 0.05
  const shown = changedOnly ? rows.filter(changed) : rows
  const criteria = a && b ? compareCriteria(a, b) : null
  const risks = a && b ? compareRisks(a, b) : null
  const partLabel = { cpu: 'CPU', hw: 'IP', bw: 'BW' } as const
  const cols: Column<CompareRow>[] = [
    { key: 'variant', label: 'Variant', width: 230, sticky: true, sort: (r) => r.variant_id, render: (r) => <><span className="mono">{r.variant_id}</span>{r.only && <> <Badge tone={r.only === 'b' ? 'info' : 'neutral'}>{r.only === 'b' ? 'B에만' : 'A에만'}</Badge></>}</>,
      text: (r) => `${r.variant_id}${r.only ? ` (${r.only === 'b' ? 'B에만' : 'A에만'})` : ''}` },
    { key: 'spec', label: '판정 A → B', width: 100, sort: (r) => (r.spec_changed ? 1 : 0), firstDir: -1, render: (r) => <span className={r.spec_changed ? 'warn-text' : ''}>{spec(r.a?.spec_ok ?? null)} → {spec(r.b?.spec_ok ?? null)}</span> },
    { key: 'fps', label: 'fps A → B', width: 90, align: 'right', render: (r) => `${num(r.a?.fps, 0)} → ${num(r.b?.fps, 0)}` },
    { key: 'ta', label: 'Total A', width: 84, align: 'right', sort: (r) => r.a?.total_mw, render: (r) => num(r.a?.total_mw, 1) },
    { key: 'tb', label: 'Total B', width: 84, align: 'right', sort: (r) => r.b?.total_mw, render: (r) => num(r.b?.total_mw, 1) },
    { key: 'dt', label: 'Δ Total', width: 84, align: 'right', firstDir: -1, sort: (r) => (r.d_total === null ? null : Math.abs(r.d_total)), render: (r) => signedNum(r.d_total, 1) },
    { key: 'dc', label: 'Δ CPU', width: 76, align: 'right', firstDir: -1, sort: (r) => r.d_cpu, render: (r) => signedNum(r.d_cpu, 1) },
    { key: 'dh', label: 'Δ IP', width: 76, align: 'right', firstDir: -1, sort: (r) => r.d_hw, render: (r) => signedNum(r.d_hw, 1) },
    { key: 'db', label: 'Δ BW', width: 76, align: 'right', firstDir: -1, sort: (r) => r.d_bw, render: (r) => signedNum(r.d_bw, 1) },
    { key: 'driver', label: '가장 큰 변화', width: 120, sort: (r) => (r.ratio === null ? null : Math.abs(Math.log(r.ratio))), firstDir: -1,
      render: (r) => (r.driver ? `${partLabel[r.driver]}${r.ratio !== null ? ` ×${num(r.ratio, 2)}` : ''}` : '—') },
  ]
  return <Card id="rpt-compare" title="보고서 비교 (A ↔ B)" defaultWide note="두 snapshot의 저장값을 나란히 · 계산 규칙 없음 · Δ = B − A · 행 클릭 = Timing Budget">
    {!others.length ? <EmptyState title="비교할 다른 보고서가 없습니다" reason="같은 과제에서 보고서를 다시 생성하면 이전 보고서와 비교할 수 있습니다." /> : <>
      <div className="row">
        <label className="row-1">A (기준) <select className="input" aria-label="비교 기준 보고서 A" value={otherId} onChange={(e) => setPicked(e.target.value)}>
          {others.map((r) => <option key={r.id} value={r.id}>{reportLabel(r)}</option>)}</select></label>
        <span className="faint t-caption">B = 지금 연 보고서 · {reportLabel(current)}</span>
        <label className="row-1 t-caption"><input type="checkbox" checked={changedOnly} onChange={(e) => setChangedOnly(e.target.checked)} /> 바뀐 variant만 (|Δ Total| ≥ 0.05 mW · 판정 · fps · 한쪽에만)</label>
      </div>
      {other.error && <ErrorState error={other.error} retry={other.retry} what="비교 보고서" />}
      {other.loading && <Busy label="비교 보고서 snapshot 불러오는 중" subject={otherId} skeleton="table" rows={3} />}
      {!b && <div className="faint t-caption">지금 보고서의 snapshot을 불러오는 중입니다.</div>}
      {criteria && <table className="tb-mini-table"><thead><tr><th>기준</th><th>A</th><th>B</th></tr></thead>
        <tbody>{criteria.rows.map((r) => <tr key={r.label}><td>{r.label}</td><td className="mono">{r.a}</td><td className={`mono${r.a !== r.b ? ' warn-text' : ''}`}>{r.b}</td></tr>)}</tbody></table>}
      {criteria && (criteria.conclusionAdded.length > 0 || criteria.conclusionDropped.length > 0) && <div className="t-caption">
        {criteria.conclusionAdded.length > 0 && <div>결론 risk 신규: {criteria.conclusionAdded.join(' · ')}</div>}
        {criteria.conclusionDropped.length > 0 && <div className="faint">결론 risk 해소: {criteria.conclusionDropped.join(' · ')}</div>}</div>}
      {risks && <div className="row t-caption">
        <span>risk 신규 <b>{risks.added.length}</b>{risks.added.length ? ` — ${risks.added.map((r) => r.title).join(' · ')}` : ''}</span>
        <span className="faint">해소 <b>{risks.resolved.length}</b>{risks.resolved.length ? ` — ${risks.resolved.map((r) => r.title).join(' · ')}` : ''}</span>
        <span className="faint">유지 {risks.kept.length}</span></div>}
      {a && b && <div className="table-x"><DataTable id="rpt.compare" tools={{ filename: `report-compare-${otherId}-${current.id}` }} columns={cols} rows={shown}
        rowKey={(r) => `${r.scenario_id}|${r.variant_id}`} onRowClick={(r) => onOpen(r)} defaultSort={{ key: 'dt', dir: -1 }}
        empty={changedOnly ? '두 보고서의 variant 값이 같습니다.' : '비교할 variant가 없습니다.'} /></div>}
    </>}
  </Card>
}
type ReportDetailSnap = Parameters<typeof scenarioRows>[0]
