import { useEffect, useRef, useState } from 'react'
import { archApi, type ReportMeta } from '../lib/archExplore'
import { withReadSignal } from '../lib/readRequestScope'
import { pressRow } from '../lib/pressable'
import './ReportList.css'

/** Newest first; a report without a generation time goes last. */
export function sortReports(reports: ReportMeta[]): ReportMeta[] {
  return [...reports].sort((a, b) => (b.generated_at ?? '').localeCompare(a.generated_at ?? ''))
}

export const reportTime = (r: ReportMeta) => r.generated_at?.slice(0, 16).replace('T', ' ') ?? '—'

/** How the report differs from today's registrations (the existing stale API), or null when not checked. */
export type StaleState = { changed: number; oldEngine: number } | null

type StaleAnswer = { stale: boolean; changed: unknown[]; old_engine?: unknown[] }
export const toStaleState = (s: StaleAnswer): StaleState => ({ changed: s.stale ? s.changed.length : 0, oldEngine: s.old_engine?.length ?? 0 })

const STALE_CONCURRENCY = 4

/** Stale checks for the shown reports: each id is checked once per refresh tick, at most STALE_CONCURRENCY at a
 * time, and each row fills in as its own answer arrives. Rows already checked keep their answer when more rows are
 * shown, and a refresh keeps the previous answer on screen until the new one arrives. A failed check reads as unknown. */
export function useReportStale(ids: string[], tick: number): Map<string, StaleState> {
  const [states, setStates] = useState<Map<string, StaleState>>(() => new Map())
  const checked = useRef<{ tick: number; ids: Set<string> }>({ tick, ids: new Set() })
  const key = ids.join(',')
  useEffect(() => {
    if (checked.current.tick !== tick) checked.current = { tick, ids: new Set() }
    const done = checked.current.ids
    const todo = ids.filter((id) => !done.has(id))
    todo.forEach((id) => done.add(id))
    const controller = new AbortController()
    const finished = new Set<string>()
    let next = 0
    const worker = async () => {
      while (!controller.signal.aborted && next < todo.length) {
        const id = todo[next++]
        const state = await withReadSignal(controller.signal, () => archApi.reportStale(id))
          .then(toStaleState)
          .catch((): StaleState => null)
        if (controller.signal.aborted) return
        finished.add(id)
        setStates((m) => new Map(m).set(id, state))
      }
    }
    for (let i = 0; i < Math.min(STALE_CONCURRENCY, todo.length); i++) void worker()
    return () => {
      controller.abort()
      for (const id of todo) if (!finished.has(id)) done.delete(id)   // not answered: ask again next time
    }
  }, [key, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  return states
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
export function ReportList({ mine, others, currentId, currentStale, tick, onPick }: {
  mine: ReportMeta[]; others: ReportMeta[]; currentId: string | undefined
  /** the open report's own stale answer (asked again each time it is opened): its row shows the same answer */
  currentStale?: StaleState
  tick: number; onPick: (id: string) => void
}) {
  const [showAll, setShowAll] = useState(false)
  const sorted = sortReports(mine)
  const shown = showAll ? sorted : sorted.slice(0, SHOWN)
  const checked = useReportStale(shown.map((r) => r.id), tick)
  const stale = currentId && currentStale !== undefined ? new Map(checked).set(currentId, currentStale) : checked
  const otherSorted = sortReports(others)
  return <section className="panel rpt-list" aria-label="보고서 목록">
    {sorted.length > 0 && <ReportTable reports={shown} currentId={currentId} stale={stale} onPick={onPick} />}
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
      return <tr key={r.id} className={r.id === currentId ? 'selected' : ''} {...pressRow(() => onPick(r.id))} style={{ cursor: 'pointer' }}>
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
