// KPI tile (D-3): label · value · unit · one-line note, the Timing Budget summary look. Value text comes formatted
// (lib/format.ts); `bad` only colours it. Badges (provenance, "화면 계산") go next to the label.
import type { ReactNode } from 'react'
import './ui.css'

export function Kpi({ label, value, unit, note, bad = false, small = false, badges }: {
  label: ReactNode; value: ReactNode; unit?: ReactNode; note?: ReactNode; bad?: boolean; small?: boolean; badges?: ReactNode
}) {
  return <div className="panel tb-kpi">
    <div className="faint t-caption">{label}{badges}</div>
    <div><span className={`mono ui-kpi-value${small ? ' sm' : ''}${bad ? ' bad' : ''}`}>{value}</span>{unit != null && unit !== '' && <> <span className="faint t-caption">{unit}</span></>}</div>
    {note != null && note !== '' && <div className="faint t-caption">{note}</div>}
  </div>
}

export function KpiRow({ label, children }: { label: string; children: ReactNode }) {
  return <section className="tb-kpis" aria-label={label}>{children}</section>
}
