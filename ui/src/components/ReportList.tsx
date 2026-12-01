import { useState } from 'react'
import { archApi, type ReportMeta } from '../lib/archExplore'
import { useAsync } from '../lib/route'
import './ReportList.css'

/** Newest first; a report without a generation time goes last. */
export function sortReports(reports: ReportMeta[]): ReportMeta[] {
  return [...reports].sort((a, b) => (b.generated_at ?? '').localeCompare(a.generated_at ?? ''))
}

export const reportTime = (r: ReportMeta) => r.generated_at?.slice(0, 16).replace('T', ' ') ?? '—'

/** How the report differs from today's registrations (the existing stale API), or null when not checked. */
export type StaleState = { changed: number; oldEngine: number } | null

/** Stale checks for the shown reports only (one request each, newest first); a failed check reads as unknown. */
export function useReportStale(ids: string[], tick: number) {
  return useAsync(() => Promise.all(ids.map((id) => archApi.reportStale(id)
    .then((s): StaleState => ({ changed: s.stale ? s.changed.length : 0, oldEngine: s.old_engine?.length ?? 0 }))
    .catch((): StaleState => null)))
    .then((states) => new Map(ids.map((id, i) => [id, states[i]]))), [ids.join(','), tick])
}

export function staleText(s: StaleState | undefined): { text: string; warn: boolean; title?: string } {
  if (s === undefined) return { text: '…', warn: false }
  if (s === null) return { text: '확인 불가', warn: false }
  if (!s.changed && !s.oldEngine) return { text: '같음', warn: false }
  return { text: [s.changed ? `다름 ${s.changed}` : '', s.oldEngine ? `이전 engine ${s.oldEngine}` : ''].filter(Boolean).join(' · '), warn: true,
    title: '보고서 이후 바뀐 등록 예측 수 · 현재 engine과 다른 engine으로 계산된 예측 수' }
}

const SHOWN = 8

/** R-2: the report list as a table (status · scope · title · time · engine · spec · review · vs current predictions).
 * The current project's reports are listed; other projects' stay under a fold. */
export function ReportList({ mine, others, currentId, tick, onPick }: {
  mine: ReportMeta[]; others: ReportMeta[]; currentId: string | undefined; tick: number; onPick: (id: string) => void
}) {
  const [showAll, setShowAll] = useState(false)
  const sorted = sortReports(mine)
  const shown = showAll ? sorted : sorted.slice(0, SHOWN)
  const stale = useReportStale(shown.map((r) => r.id), tick)
  const otherSorted = sortReports(others)
  return <section className="panel rpt-list" aria-label="보고서 목록">
    {sorted.length > 0 && <ReportTable reports={shown} currentId={currentId} stale={stale.data} onPick={onPick} />}
    {sorted.length > SHOWN && <button className="btn tb-mini" onClick={() => setShowAll((v) => !v)}>
      {showAll ? `최근 ${SHOWN}건만` : `이 과제 보고서 ${sorted.length}건 모두 보기`}</button>}
    {otherSorted.length > 0 && <details className="rpt-list-others">
      <summary className="faint">다른 과제 보고서 {otherSorted.length}건</summary>
      <ReportTable reports={otherSorted} currentId={currentId} withProject onPick={onPick} />
    </details>}
  </section>
}

function ReportTable({ reports, currentId, stale, withProject, onPick }: {
  reports: ReportMeta[]; currentId: string | undefined; stale?: Map<string, StaleState>; withProject?: boolean; onPick: (id: string) => void
}) {
  return <div className="table-x"><table className="tb-mini-table" style={{ width: '100%' }}>
    <thead><tr>
      <th>상태</th><th>범위</th>{withProject && <th>과제</th>}<th>제목</th><th>생성</th><th>engine</th>
      <th title="spec 충족 variant / 탐색 variant">spec</th><th>검토</th>{stale && <th title="보고서 snapshot과 현재 등록 예측 비교">현재 예측과</th>}
    </tr></thead>
    <tbody>{reports.map((r) => {
      const st = stale ? staleText(stale.get(r.id)) : null
      const reviewer = r.review ? (r.review.reviewer ?? r.review.by ?? '—') : null
      return <tr key={r.id} className={r.id === currentId ? 'selected' : ''} onClick={() => onPick(r.id)} style={{ cursor: 'pointer' }}>
        <td><span className={`badge ${r.status === 'published' ? 'v-ok' : 'v-warn'}`}>{r.status}</span></td>
        <td>{r.scope === 'project' ? '과제' : 'run'}</td>
        {withProject && <td className="mono faint">{r.project_ref ?? '미정'}</td>}
        <td><button className="link-btn" aria-current={r.id === currentId ? 'true' : undefined}
          onClick={(e) => { e.stopPropagation(); onPick(r.id) }}>{r.title}</button></td>
        <td className="mono faint">{reportTime(r)}</td>
        <td className="mono faint">{r.engine_rev}</td>
        <td className="mono">{r.spec_ok ?? '—'} / {r.explored ?? '—'}</td>
        <td className="faint" title={r.review?.note ?? undefined}>{reviewer ? `${reviewer}${(r.review_count ?? 0) > 1 ? ` · ${r.review_count}건` : ''}` : '—'}</td>
        {st && <td className={st.warn ? 'pf-cell warn' : 'faint'} title={st.title}>{st.text}</td>}
      </tr>
    })}</tbody>
  </table></div>
}
