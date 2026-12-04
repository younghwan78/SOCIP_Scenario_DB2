// V-03 · V-18: the model status as one chip at the right of the top bar (it was a 30 px bar over every
// page). The chip carries the worst level; the popover spells out what the bar abbreviated (cfg? · pmp2 · e15).
import { useId } from 'react'
import type { Ctx } from '../App'
import { useAsync } from '../lib/route'
import { provenanceApi, statusItems, type ModelStatus, type StatusLevel } from '../lib/provenance'
import { projectText } from '../lib/projects'
import { popoverStyle, useAnchoredPopover } from './InfoTip'
import './ModelStatusChip.css'

/** The API sends the versions behind the short label as well. */
type Basis = NonNullable<ModelStatus['bases']>[number] & { code?: string | null; config_version?: number | null; power_params_version?: number | null }

const engineNo = (rev: string | null) => { const tail = rev?.split('/').pop(); return tail && /^\d+$/.test(tail) ? tail : rev ?? '미기록' }
const versioned = (name: string, ref: string | null, version: number | null | undefined) =>
  ref ? `${name} ${version != null ? `v${version}` : '버전 미기록'}` : `${name} 기본`

/** "cfg? · pmp2 · e15" → "config 버전 미기록 · power params v2 · engine 15". */
export function basisText(b: Basis): string {
  const engine = `engine ${engineNo(b.engine_rev)}`
  if (!b.recorded) return `설정 미기록 (이전 engine run) · ${engine}`
  return [b.code, versioned('config', b.config_profile_ref, b.config_version), versioned('power params', b.power_params_ref, b.power_params_version), engine]
    .filter(Boolean).join(' · ')
}

export interface StatusRow { key: string; label: string; value: string; detail: string; level: StatusLevel; href?: string }

const LABEL: Record<string, string> = { dvfs: 'DVFS table', meas: '측정 (전력 근거)', pred: '예측 기준', sw: 'SW 시간', model: 'engine' }

/** The bar's items as labelled rows: the prediction basis spelled out, SW timing on a row of its own. */
export function statusRows(s: ModelStatus, project?: string): StatusRow[] {
  const rows: StatusRow[] = []
  for (const it of statusItems(s, project)) {
    if (it.key === 'pred' && s.bases?.length) {
      const bases = s.bases as Basis[]
      const stale = s.predictions.stale_engine
      rows.push({ key: 'pred', label: LABEL.pred, level: it.level, href: it.href,
        value: bases.map((b) => `${basisText(b)} · ${b.predictions}건`).join(' / ') + (stale ? ` · 이전 engine ${stale}건 (재탐색 필요)` : ''),
        detail: bases.map((b) => (b.recorded ? [b.config_profile_ref ?? 'config 기본', b.power_params_ref ?? 'power params 기본', b.dvfs_table_ref ?? 'DVFS 미기록', b.engine_rev ?? 'engine 미기록'].join(' · ')
          : '이전 engine run이라 설정 선택이 기록되지 않음')).join('\n') })
      if (s.sw?.length) rows.push({ key: 'sw', label: LABEL.sw, level: 'info', detail: '등록 예측이 쓴 SW timing',
        value: s.sw.map((x) => `${x.label === '정의값' ? '정의값 (실측 아님)' : x.label} · ${x.predictions}건`).join(' / ') })
    } else {
      const value = it.key === 'dvfs' ? it.text.replace(/^DVFS /, '') : it.key === 'model' ? it.text.replace(/^engine /, '') : it.text
      rows.push({ key: it.key, label: LABEL[it.key] ?? it.key, value, detail: it.title, level: it.level, href: it.href })
    }
  }
  return rows
}

export function ModelStatusChip({ ctx }: { ctx: Ctx }) {
  const q = useAsync(() => provenanceApi.modelStatus(ctx.project || undefined).catch(() => null), [ctx.project])
  const p = useAnchoredPopover<HTMLButtonElement>()
  const id = useId()
  if (!q.loading && !q.data) return null // no status (API error): nothing, as the bar before
  const rows = q.data ? statusRows(q.data, ctx.project) : []
  const warn = rows.filter((r) => r.level === 'warn').length
  const project = ctx.projects.find((x) => x.id === ctx.project)
  return <>
    <button ref={p.btn} type="button" className={`ms-chip ${p.open ? 'on' : ''}`} disabled={!q.data} aria-busy={q.loading || undefined}
      aria-haspopup="dialog" aria-expanded={p.open} aria-controls={p.open ? id : undefined} aria-label={`모델 상태${warn ? ` — 확인 필요 ${warn}건` : ''}`}
      title={rows.length ? rows.map((r) => `${r.label}: ${r.value}`).join('\n') : '모델 상태 불러오는 중'} onClick={p.toggle}>
      <i className={`ms-dot ${q.data ? (warn ? 'warn' : 'ok') : ''}`} aria-hidden="true" />모델<span className="ms-chip-long"> 상태</span>
      {warn > 0 && <span className="ms-chip-n" aria-hidden="true">{warn}</span>}<span className="ms-chip-caret" aria-hidden="true">▾</span>
    </button>
    {p.at && q.data && <div ref={p.pop} id={id} className="verdict-pop ms-pop" role="dialog" aria-label="모델 상태" style={popoverStyle(p.at, 500, 'end')}>
      <div className="vp-head"><b>모델 상태</b>{project && <span className="faint">{projectText(project)}</span>}<span className="grow" />
        <button type="button" className="btn tb-mini" aria-label="닫기" onClick={p.close}>✕</button></div>
      <dl className="ms-rows">
        {rows.map((r) => <div key={r.key} className={`ms-row ${r.level}`}>
          <dt><i className={`ms-dot ${r.level}`} aria-hidden="true" />{r.label}</dt>
          <dd>{r.href ? <a href={r.href} onClick={p.close}>{r.value}</a> : <span>{r.value}</span>}
            {r.detail && <div className="ms-detail">{r.detail}</div>}</dd>
        </div>)}
      </dl>
    </div>}
  </>
}
