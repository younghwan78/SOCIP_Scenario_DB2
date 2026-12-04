// V-02: the Timing Budget condition controls fold under the condition summary, so the first result card
// starts about one screen-third higher. [조건 바꾸기 ▾] opens the same controls in place; the open state is
// remembered by the page. Conditions that differ from the default are counted on the button.
import type { ReactNode } from 'react'
import './CondDrawer.css'

export function CondDrawer({ open, onToggle, changed = [], summary, children, id = 'cond-drawer-body' }: {
  open: boolean; onToggle: () => void
  /** labels of the conditions that differ from the default (shown as a count, listed in the tooltip) */
  changed?: string[]
  /** the condition summary line next to the button */
  summary: ReactNode
  /** the controls */
  children: ReactNode
  id?: string
}) {
  return <section className={`cond-drawer ${open ? 'open' : ''}`} aria-label="계산 조건">
    <div className="cond-head">
      <button type="button" className={`btn cond-toggle ${open ? 'on' : ''}`} aria-expanded={open} aria-controls={id} onClick={onToggle}
        title={`${open ? '조건 controls 접기' : '조건 controls 펼치기'}${changed.length ? `\n기본과 다른 조건: ${changed.join(' · ')}` : ''}`}>
        조건 바꾸기<span aria-hidden="true">{open ? '▴' : '▾'}</span>
        {changed.length > 0 && <span className="cond-n">기본 외 {changed.length}</span>}
      </button>
      <div className="cond-summary">{summary}</div>
    </div>
    <div id={id} className="cond-body" hidden={!open}>{children}</div>
  </section>
}

/** Timing Budget toolbar conditions that differ from the default (an unset URL parameter = the default). */
export function changedConditions(c: {
  statistic: string; defaultStatistic: string; eis: string; scale: number; cpuModel: string; throughput?: string
  margin: number; offBasisProfile: string | null; measured: boolean; powerParams: string
}): string[] {
  return [
    c.statistic !== c.defaultStatistic && `SW 통계 ${c.statistic}`,
    c.eis !== 'auto' && `EIS ${c.eis}`,
    c.scale !== 1 && `차기 SW ×${c.scale}`,
    c.cpuModel !== 'flat' && 'CPU 측정 profile',
    c.throughput && `처리량 ${c.throughput === 'pipelined' ? 'pipeline (buffer)' : 'stage 1 frame'}`,
    Math.abs(c.margin - 0.25) > 1e-9 && `SW margin ${Math.round(c.margin * 100)}%`,
    c.offBasisProfile && `profile ${c.offBasisProfile}`,
    c.measured && '실측 입력',
    c.powerParams && `power params ${c.powerParams}`,
  ].filter((x): x is string => typeof x === 'string' && x.length > 0)
}
