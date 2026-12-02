import { useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Ctx } from '../App'
import { useAsync } from '../lib/route'
import { getJson } from '../lib/api'
import { experimentHref, listExperimentContexts } from '../lib/experimentContext'
import { CATEGORY_COLOR, CATEGORY_LABEL, CATEGORY_ORDER, primaryCategory } from '../lib/guides'
import { MAP_DOMAIN_LABEL, MAP_DOMAINS, mapDomainFor, type MapDomain } from '../lib/socmap'
import { MOTION_PREF_HINT, MOTION_PREF_LABEL, MOTION_PREFS, MOTION_TIER_LABEL, useMotion } from '../lib/motion'
import { SocMap } from '../components/SocMap'

import { projLabel, socLabel } from '../lib/projects'
import { basisApi } from '../lib/basis'
import { setupSteps } from '../lib/setup'

interface Overview {
  counts: { ip: number; dvfs: number; dvfs_sample: number; predictions: number; runs: number; reports: number; published_reports: number; measurements: number; synthetic_measurements: number }
  coverage: { simulation: number; measurement: number; synthetic: number; unknown?: number; current_prediction: number }
  latest_run: { id: string; title: string; created_at: string; summary: { spec_ok: number; variants: number } } | null
  latest_report: { id: string; status: string; created_at: string } | null
}

export function HomePage({ ctx }: { ctx: Ctx }) {
  const item = ctx.catalog.find((c) => c.scenario_id === ctx.scenario)
  // Follows the scenario's type until the viewer picks one (the catalog arrives after the first paint).
  const [picked, setDomain] = useState<MapDomain | null>(null)
  const domain = picked ?? mapDomainFor(item?.category)
  const heroRef = useRef<HTMLDivElement>(null)
  const motion = useMotion(heroRef)
  const overview = useAsync(() => getJson<Overview>('/explorer/overview', { project_ref: ctx.project || undefined }), [ctx.project])
  const recent = listExperimentContexts().filter((e) => e.scope.project_ref === ctx.project).slice(0, 3)
  const scope = { project_ref: ctx.project, scenario_id: ctx.scenario, variant_id: ctx.variant }

  // project (SoC 과제) × scenario type → scenario / variant counts
  const matrix = useMemo(() => {
    const projects = new Map<string, { soc: string; cells: Map<string, { sc: number; v: number }>; sc: number; v: number }>()
    for (const c of ctx.allCatalog) {
      const p = projects.get(c.project_id) ?? { soc: socLabel(c.soc_ref), cells: new Map(), sc: 0, v: 0 }
      const cat = primaryCategory(c.category)
      const cell = p.cells.get(cat) ?? { sc: 0, v: 0 }
      cell.sc += 1; cell.v += c.variant_count
      p.cells.set(cat, cell); p.sc += 1; p.v += c.variant_count
      projects.set(c.project_id, p)
    }
    const cats = (CATEGORY_ORDER as readonly string[]).filter((k) => [...projects.values()].some((p) => p.cells.has(k)))
    const extra = [...new Set([...projects.values()].flatMap((p) => [...p.cells.keys()]))].filter((k) => !cats.includes(k))
    return { projects: [...projects.entries()], cats: [...cats, ...extra] }
  }, [ctx.allCatalog])

  const variants = ctx.catalog.reduce((s, c) => s + c.variant_count, 0)
  const sum = (k: 'simulation' | 'measurement' | 'synthetic' | 'current_prediction') => overview.data?.coverage[k] ?? 0
  const run = overview.data?.latest_run
  const report = overview.data?.latest_report
  const sampleDvfs = overview.data?.counts.dvfs_sample ?? 0
  const pct = (n: number) => (variants ? Math.round((1000 * n) / variants) / 10 : 0)
  const basesQ = useAsync(() => (ctx.project ? basisApi.list(ctx.project).catch(() => null) : Promise.resolve(null)), [ctx.project])
  const steps = setupSteps({
    bases: basesQ.loading ? null : basesQ.data?.items.filter((b) => b.status !== 'retired').length ?? 0, activeBasis: basesQ.data?.active?.code ?? null,
    runs: overview.data?.counts.runs ?? 0, predictions: overview.data?.counts.predictions ?? 0, variants,
    measurements: overview.data?.counts.measurements ?? 0, synthetic: overview.data?.counts.synthetic_measurements ?? 0, reports: overview.data?.counts.reports ?? 0,
  }, (page, extra) => `${experimentHref(page, scope)}${extra ? `&${extra}` : ''}`)

  return (
    <div className="home">
      {/* a wide, short band on top so the map gets the full width below it */}
      <section className="home-card" aria-label="시작">
        <div className="home-intro">
          <div className="home-kicker">SoC MULTIMEDIA · SCENARIO DB</div>
          <h2>조건을 바꾸고 차이를 확인하세요</h2>
          <p>기준 scenario를 고정해 IP mode, 처리 크기, 센서를 바꾸고 성능·전력·근거를 비교합니다.</p>
        </div>
        <div className="home-go">
          <div className="home-experiment-actions">{[['ip_mode', 'IP 모드'], ['chain_size', '크기 · crop'], ['sensor_mode', '센서']].map(([target, label]) => <a key={target} className="btn" href={`${experimentHref('whatif', scope)}&whatif_target=${target}`}>{label} 변경</a>)}</div>
          <a className="home-local" href={`#/explorer?project=${encodeURIComponent(ctx.project)}&scenario=${encodeURIComponent(ctx.scenario)}`}>기준 Scenario 선택 →</a>
          {recent.length > 0 && <div className="home-recent"><b>최근 실험 이어하기</b>{recent.map((e) => <a key={`${e.scope.scenario_id}:${e.scope.variant_id}`} href={experimentHref('whatif', e.scope)}>{e.scope.variant_id} · 후보 {e.candidates.length}개</a>)}</div>}
        </div>
      </section>
      {/* the only animated area: the band and the dock sit above / below it, never over it */}
      <div className="home-stage" ref={heroRef} data-motion-tier={motion.tier}><SocMap domain={domain} tier={motion.tier} /></div>
      <div className="home-controls">
        <div className="seg sm home-seg" role="group" aria-label="scenario type">
          {MAP_DOMAINS.map((d) => <button key={d} type="button" className={domain === d ? 'on' : ''} aria-pressed={domain === d} onClick={() => setDomain(d)}>{MAP_DOMAIN_LABEL[d]}</button>)}
        </div>
        <div className="seg sm home-seg" role="group" aria-label="애니메이션">
          {MOTION_PREFS.map((p) => <button key={p} type="button" className={motion.pref === p ? 'on' : ''} aria-pressed={motion.pref === p} onClick={() => motion.setPref(p)}
            title={motion.pref === p ? `${MOTION_PREF_HINT[p]}\n지금: ${MOTION_TIER_LABEL[motion.tier]} — ${motion.why}` : MOTION_PREF_HINT[p]}>{MOTION_PREF_LABEL[p]}</button>)}
        </div>
      </div>

      <section className="home-dock" aria-label="현황">
        {overview.data && <div className="hd-block hd-wide hd-steps-block">
          <h3>과제 진행 <span>{socLabel(ctx.catalog[0]?.soc_ref)} · {projLabel(ctx.project)} · 다음 단계 강조 · 눌러서 이동</span></h3>
          <ol className="hd-steps">{steps.map((s) => (
            <li key={s.key} className={`hd-step ${s.state}`}><a href={s.href} title={s.hint}>
              <span className="hd-step-no">{s.state === 'done' ? '✓' : s.no}</span><span className="hd-step-l">{s.label}</span><b>{s.value}</b>
              {s.state === 'next' && <em>시작 →</em>}</a></li>))}
          </ol>
        </div>}
        <div className="hd-block hd-wide">
          <h3>과제 × Scenario type <span>scenario · variant · 과제명을 눌러 선택</span></h3>
          <table className="hd-matrix">
            <thead><tr><th>SoC · 과제</th>
              {matrix.cats.map((c) => <th key={c} style={{ '--cat': CATEGORY_COLOR[c] ?? CATEGORY_COLOR.other } as CSSProperties}>
                <a href={`#/explorer?type=${c}&project=${encodeURIComponent(ctx.project)}`}><i />{CATEGORY_LABEL[c] ?? c}</a></th>)}
              <th>합계</th></tr></thead>
            <tbody>{matrix.projects.map(([pid, p]) => (
              <tr key={pid} className={`proj-row ${pid === ctx.project ? 'on' : ''}`}>
                <td><button type="button" className="proj-open" onClick={() => ctx.setProject(pid)} title="이 과제로 Scenario 열기"><b>{p.soc}</b> · {projLabel(pid)}</button></td>
                {matrix.cats.map((c) => { const cell = p.cells.get(c); return <td key={c} className="n">{cell ? <>{cell.sc} · <span>{cell.v}</span></> : '—'}</td> })}
                <td className="n"><b>{p.sc} · {p.v}</b></td></tr>))}
            </tbody>
          </table>
        </div>
        <a className="hd-block" href={experimentHref('calibration', scope)}>
          <h3>선택 과제 근거 coverage <span>variant {variants}개 중</span></h3>
          {overview.data ? <>
            <Meter label="Simulation 예측" n={sum('simulation')} pct={pct(sum('simulation'))} color="#56B4E9" />
            <Meter label="등록 예측 (current)" n={sum('current_prediction')} pct={pct(sum('current_prediction'))} color="#2BB3A3" />
            {(overview.data.coverage.unknown ?? 0) > 0 && <p className="hd-em">출처 미상 {overview.data.coverage.unknown} variant — 실측 coverage에서 제외</p>}
            <Meter label="실측" n={sum('measurement')} pct={pct(sum('measurement'))} color="#7FD6C8" note={sum('synthetic') ? `+ 합성 ${sum('synthetic')} variant` : undefined} />
          </> : <p className="hd-dim">{overview.error ? '현황을 불러오지 못했습니다' : '현황 불러오는 중…'}</p>}
          <p className="hd-dim">구성별 오차와 실제 측정 근거 확인 →</p>
        </a>
        <div className="hd-block">
          <h3>Architecture 검토</h3>
          <a className="hd-row" href={experimentHref('predictions', scope)}><span>등록 예측</span><b>{overview.data?.counts.predictions ?? '—'}</b></a>
          <a className="hd-row" href={`${experimentHref('explore', scope)}${run ? `&run=${encodeURIComponent(run.id)}` : ''}`}><span>최근 탐색</span>
            <b className="txt" title={run?.title}>{run ? `${run.summary.spec_ok}/${run.summary.variants} 만족 · ${run.created_at?.slice(5, 10) ?? ''}` : '없음'}</b></a>
          <a className="hd-row" href={`${experimentHref('reports', scope)}${report ? `&report=${encodeURIComponent(report.id)}` : ''}`}><span>보고서</span>
            <b className="txt">{overview.data ? `${overview.data.counts.reports}건 · 게시 ${overview.data.counts.published_reports}` : '—'}{report ? ` · 최근 ${report.status}` : ''}</b></a>
        </div>
        <a className="hd-block" href={experimentHref('library', scope)}>
          <h3>Library</h3>
          <div className="hd-row"><span>DVFS table</span><b>{overview.data?.counts.dvfs ?? '—'}</b></div>
          {sampleDvfs > 0 && <p className="hd-em">SAMPLE/SYNTHETIC {sampleDvfs} — 사내 table 교체 필요</p>}
          {overview.data?.counts.dvfs === 0 && <p className="hd-em">DVFS 미연결 — level·전압 산출 불가</p>}
          <div className="hd-row"><span>IP catalog</span><b>{overview.data?.counts.ip ?? '—'}</b></div>
        </a>
      </section>
    </div>
  )
}

/** Coverage percent label: a non-zero share never rounds down to "0%". */
export function pctText(n: number, pct: number): string {
  return n > 0 && pct < 1 ? '<1%' : `${pct}%`
}

function Meter({ label, n, pct, color, note }: { label: string; n: number; pct: number; color: string; note?: string }) {
  return (
    <div className="hd-meter">
      <div className="hd-row"><span>{label}</span><b>{n} <small>({pctText(n, pct)})</small>{note && <em> {note}</em>}</b></div>
      <div className="hd-bar"><i style={{ width: `${Math.min(100, pct)}%`, background: color }} /></div>
    </div>
  )
}
