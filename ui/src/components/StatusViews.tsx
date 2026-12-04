// V-15 · V-16: loading, recomputing and empty states that keep their place and say what is going on.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import './StatusViews.css'
import { num } from '../lib/format'
import { explainError } from '../lib/errorText'

export type SkeletonKind = 'table' | 'cards' | 'lines'

/** Static grey bars that hold the expected space of a table / card grid / text block until the data arrives.
 * No animation (reduced motion looks the same); decorative only — the Busy line next to it carries the meaning. */
export function Skeleton({ kind = 'lines', rows }: { kind?: SkeletonKind; rows?: number }) {
  const n = rows ?? (kind === 'table' ? 7 : kind === 'cards' ? 3 : 3)
  return <div className={`skel skel-${kind}`} aria-hidden="true" data-testid="skeleton">
    {Array.from({ length: n }, (_, i) => <span key={i} />)}
  </div>
}

/** "Timing Budget 계산 중 · cam-rec-r1-uhd30-vdis · 1.2 s": what is computed, for which subject, for how long.
 * The label is a polite live region; the ticking time is outside it (aria-hidden) so it is not re-announced. */
export function Busy({ label, subject, skeleton, rows }: { label: string; subject?: string | null; skeleton?: SkeletonKind; rows?: number }) {
  const [t0] = useState(() => Date.now())
  const [now, setNow] = useState(t0)
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 100); return () => window.clearInterval(id) }, [])
  const s = (now - t0) / 1000
  return <div className="busy">
    <div className="busy-line">
      <span className="busy-mark" aria-hidden="true" />
      <span role="status">{label}{subject ? <> · <span className="mono">{subject}</span></> : null}</span>
      {s >= 0.3 && <span className="busy-time" aria-hidden="true"> · {num(s, 1)} s</span>}
    </div>
    {skeleton && <Skeleton kind={skeleton} rows={rows} />}
  </div>
}

/** An empty state names the reason and the next step instead of ending at "없음". */
export function EmptyState({ title, reason, action }: { title: ReactNode; reason?: ReactNode; action?: ReactNode }) {
  return <div className="empty-state">
    <b>{title}</b>
    {reason && <p>{reason}</p>}
    {action && <div className="empty-action">{action}</div>}
  </div>
}

/** The last result of this screen while a changed condition recomputes: `stale` = an older result shown in place
 * of a pending one. Dropped after an error. (Another subject remounts the page, so nothing crosses subjects.) */
export function useKept<T>(fresh: T | undefined, loading: boolean): { value: T | undefined; stale: boolean } {
  const [kept, setKept] = useState<T | undefined>(undefined)
  useEffect(() => {
    if (fresh !== undefined) setKept(fresh)
    else if (!loading) setKept(undefined)
  }, [fresh, loading])
  if (fresh !== undefined) return { value: fresh, stale: false }
  return loading && kept !== undefined ? { value: kept, stale: true } : { value: undefined, stale: false }
}

/** Wraps a result that may be stale: dimmed, inert (no clicks / focus) and aria-busy while it is.
 * `display: contents` — the children keep their place in the page layout exactly as without the wrapper. */
export function StaleView({ stale, children }: { stale: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { const el = ref.current as (HTMLDivElement & { inert: boolean }) | null; if (el) el.inert = stale }, [stale])
  return <div ref={ref} className={`stale-view${stale ? ' is-stale' : ''}`} aria-busy={stale || undefined}>{children}</div>
}

/** D-7: a failed read says what it means and what to do (by status: 401 · 403 · 404 · 409 · 422 · 5xx · no connection),
 * offers "다시 시도" where a retry can help, and keeps the server text under "자세히". */
export function ErrorState({ error, retry, what, style }: { error: string; retry?: () => void; what?: string; style?: CSSProperties }) {
  const e = explainError(error)
  return <div className="err-box" role="alert" style={style}>
    <b>{what ? `${what} — ` : ''}{e.title}</b>
    {e.next && <p>{e.next}</p>}
    {retry && e.retryable && <div className="err-actions"><button type="button" className="btn sm" onClick={retry}>다시 시도</button></div>}
    <details><summary>자세히</summary><div className="mono">{error}</div></details>
  </div>
}
