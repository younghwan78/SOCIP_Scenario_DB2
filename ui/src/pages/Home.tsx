import { useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Ctx } from '../App'
import { useAsync, parseHash } from '../lib/route'
import { getJson } from '../lib/api'
import { experimentHref, listExperimentContexts } from '../lib/experimentContext'
import { CATEGORY_COLOR, CATEGORY_LABEL, CATEGORY_ORDER, primaryCategory } from '../lib/guides'
import { flowSummary, MAP_DOMAIN_LABEL, MAP_DOMAINS, mapDomainFor, type MapDomain } from '../lib/socmap'
import { MOTION_PREF_HINT, MOTION_PREF_LABEL, MOTION_PREFS, MOTION_TIER_LABEL, useMotion } from '../lib/motion'
import { Dialog } from '../components/ui/Dialog'
import { Icon } from '../components/Icons'
import type { Appearance } from '../components/Appearance'
import { useViews, togglePin, type ViewRef } from '../lib/views'
import './Home.css'
import { SocMap } from '../components/SocMap'

import { projLabel, socLabel } from '../lib/projects'
import { basisApi } from '../lib/basis'
import { setupSteps } from '../lib/setup'

interface Overview {
  counts: {
    ip: number
    dvfs: number
    dvfs_sample: number
    predictions: number
    runs: number
    reports: number
    published_reports: number
    measurements: number
    synthetic_measurements: number
  }
  coverage: { simulation: number; measurement: number; synthetic: number; unknown?: number; current_prediction: number }
  latest_run: { id: string; title: string; created_at: string; summary: { spec_ok: number; variants: number } } | null
  latest_report: { id: string; status: string; created_at: string } | null
}

export function HomePage({
  ctx,
  appearance,
  openSearch,
  catalogError,
  retryCatalog,
}: {
  ctx: Ctx
  appearance?: Appearance
  openSearch?: () => void
  catalogError?: string
  retryCatalog?: () => void
}) {
  const item = ctx.catalog.find((c) => c.scenario_id === ctx.scenario)
  // Follows the scenario's type until the viewer picks one (the catalog arrives after the first paint).
  const [picked, setDomain] = useState<MapDomain | null>(null)
  const domain = picked ?? mapDomainFor(item?.category)
  const heroRef = useRef<HTMLDivElement>(null)
  const motion = useMotion(heroRef)
  const overview = useAsync(
    () => (ctx.project ? getJson<Overview>('/explorer/overview', { project_ref: ctx.project }) : Promise.resolve(null)),
    [ctx.project],
  )
  const recent = listExperimentContexts()
    .filter((e) => e.scope.project_ref === ctx.project)
    .slice(0, 3)
  const scope = { project_ref: ctx.project, scenario_id: ctx.scenario, variant_id: ctx.variant }

  // project (SoC 과제) × scenario type → scenario / variant counts
  const matrix = useMemo(() => {
    const projects = new Map<string, { soc: string; cells: Map<string, { sc: number; v: number }>; sc: number; v: number }>()
    for (const c of ctx.allCatalog) {
      const p = projects.get(c.project_id) ?? { soc: socLabel(c.soc_ref), cells: new Map(), sc: 0, v: 0 }
      const cat = primaryCategory(c.category)
      const cell = p.cells.get(cat) ?? { sc: 0, v: 0 }
      cell.sc += 1
      cell.v += c.variant_count
      p.cells.set(cat, cell)
      p.sc += 1
      p.v += c.variant_count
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
  const basesQ = useAsync(
    () => (ctx.project ? basisApi.list(ctx.project).catch(() => null) : Promise.resolve(null)),
    [ctx.project],
  )
  const steps = setupSteps(
    {
      bases: basesQ.loading ? null : (basesQ.data?.items.filter((b) => b.status !== 'retired').length ?? 0),
      activeBasis: basesQ.data?.active?.code ?? null,
      runs: overview.data?.counts.runs ?? 0,
      predictions: overview.data?.counts.predictions ?? 0,
      variants,
      measurements: overview.data?.counts.measurements ?? 0,
      synthetic: overview.data?.counts.synthetic_measurements ?? 0,
      reports: overview.data?.counts.reports ?? 0,
    },
    (page, extra) => `${experimentHref(page, scope)}${extra ? `&${extra}` : ''}`,
  )

  const bright = appearance?.light ?? false
  const [dialog, setDialog] = useState<'experiment' | 'map' | 'settings' | 'flow' | null>(null)
  const dock = useRef<HTMLElement>(null)
  const [showLayout, setShowLayout] = useState(false)
  const resume = useRef<typeof motion.pref>('auto')
  const toggleMotion = () => {
    if (motion.pref === 'off') motion.setPref(resume.current)
    else {
      resume.current = motion.pref
      motion.setPref('off')
    }
  }
  const summary = flowSummary(domain)
  const matching = ctx.catalog.filter((c) => primaryCategory(c.category) === domain)
  const targets = [
    ['ip_mode', 'IP 모드'],
    ['chain_size', '크기 · crop'],
    ['sensor_mode', '센서'],
  ]
  const domains = (
    <div className="hx-domains" role="group" aria-label="scenario type">
      {MAP_DOMAINS.map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={domain === d}
          onClick={() => setDomain(d)}
          data-count={ctx.catalog.filter((c) => primaryCategory(c.category) === d).length}
        >
          <Icon name={d} size={19} />
          {MAP_DOMAIN_LABEL[d]}
        </button>
      ))}
    </div>
  )

  return (
    <div className="home hx" data-light={bright} data-domain={domain}>
      <header className="hx-header">
        <h1>프로젝트 홈</h1>
        {ctx.projects.length > 1 && (
          <select aria-label="과제 선택" value={ctx.project} onChange={(e) => ctx.setProject(e.target.value)}>
            {ctx.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.soc} · {p.board}
              </option>
            ))}
          </select>
        )}
        <span className="grow" />
        {openSearch && (
          <button className="hx-search" onClick={openSearch} aria-label="시나리오 및 도구 검색" aria-keyshortcuts="Control+K">
            <Icon name="search" />
            <span>시나리오 및 도구 검색</span>
            <kbd>Ctrl K</kbd>
          </button>
        )}
        <button className="hx-icon" aria-label="밝은 작업 영역" title={bright ? '다크 테마로 전환' : '라이트 테마로 전환'} aria-pressed={bright} onClick={() => appearance?.setLight(!bright)}>
          <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" fill="none" aria-hidden="true">
            <path
              d={
                bright
                  ? 'M20 15A9 9 0 0 1 9 3a9.5 9.5 0 1 0 11 12Z'
                  : 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2'
              }
            />
          </svg>
        </button>
        <button className="hx-icon" aria-label="홈 모션 설정" onClick={() => setDialog('settings')}>
          <svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" aria-hidden="true">
            <path d="M3 7h5m4 0h9M3 17h9m4 0h5M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M16 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0" />
          </svg>
        </button>
      </header>
      <div className="hx-content">
        {catalogError && (
          <div className="hx-error" role="alert">
            시나리오를 불러오지 못했습니다. <button onClick={retryCatalog}>다시 시도</button>
          </div>
        )}
        <section className="hx-feature" aria-label="SoC Live Map">
          <div className="hx-hero">
            <div className="home-stage" ref={heroRef} data-motion-tier={motion.tier}>
              <SocMap domain={domain} tier={dialog === 'map' ? 'still' : motion.tier} compact />
            </div>
            <div className="hx-copy">
              <div className="hx-kicker">SOC LIVE MAP</div>
              <h2>Exynos</h2>
              <button
                className="hx-project"
                onClick={() => {
                  dock.current?.scrollIntoView({ block: 'start' })
                  dock.current?.focus({ preventScroll: true })
                }}
              >
                과제 현황{' '}
                {ctx.catalog.length > 0 && (
                  <>
                    {' '}
                    · {ctx.catalog.length}개 시나리오 · {variants}개 Variant
                  </>
                )}{' '}
                <span>›</span>
              </button>
              <div className="hx-actions">
                <a href={experimentHref('explorer', scope)}>
                  시나리오 탐색 <span>→</span>
                </a>
                <button onClick={() => setDialog('experiment')} disabled={!item}>
                  <Icon name="flask" size={18} />
                  조건 실험
                </button>
              </div>
            </div>
            <div className="hx-tools">
              <button
                className="hx-icon"
                aria-label={motion.pref === 'off' ? '모션 재생' : '모션 일시 정지'}
                onClick={toggleMotion}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d={motion.pref === 'off' ? 'M6 4v16l14-8z' : 'M6 4h4v16H6zM14 4h4v16h-4z'} />
                </svg>
              </button>
              <button className="hx-icon" aria-label="지도 크게 보기" onClick={() => setDialog('map')}>
                <Icon name="external" />
              </button>
            </div>
            <button className="hx-route" onClick={() => setDialog('flow')}>
              <b>{MAP_DOMAIN_LABEL[domain]}</b> · {summary.rate} · {summary.blocks}개 블록 경로 예시 ›
            </button>
          </div>
          {domains}
        </section>
        <div className="hx-pair">
          <HomeWork key={ctx.project} ctx={ctx} />
          <section className="hx-panel">
            <div className="hx-head">
              <h3>근거 현황</h3>
              <a href={experimentHref('calibration', scope)}>전체 {variants}개 ›</a>
            </div>
            {overview.data ? (
              <>
                {(
                  [
                    ['simulation', '시뮬레이션'],
                    ['current_prediction', '등록 예측'],
                    ['measurement', '실측'],
                  ] as const
                ).map(([key, label]) => (
                  <a
                    key={key}
                    className="hx-bar"
                    href={experimentHref(key === 'measurement' ? 'calibration' : 'predictions', scope)}
                  >
                    <span>{label}</span>
                    <progress aria-label={label} max={variants || 1} value={sum(key)} />
                    <strong>{sum(key)}</strong>
                    <span>{pctText(sum(key), pct(sum(key)))}</span>
                  </a>
                ))}
                <a className="hx-foot" href={experimentHref('calibration', scope)}>
                  ⓘ 합성 근거 {sum('synthetic')}개 별도 집계
                  {!!overview.data.coverage.unknown && <> · 출처 미상 {overview.data.coverage.unknown}개 제외</>}
                  <span>›</span>
                </a>
              </>
            ) : (
              <p className="hx-empty">
                {overview.error ? (
                  <>
                    현황을 불러오지 못했습니다. <button onClick={overview.retry}>다시 시도</button>
                  </>
                ) : ctx.project ? (
                  '현황 불러오는 중…'
                ) : (
                  '과제를 선택하면 근거 현황이 표시됩니다.'
                )}
              </p>
            )}
          </section>
        </div>
        <section className="hx-panel">
          <div className="hx-head">
            <h3>{MAP_DOMAIN_LABEL[domain]}</h3>
            <span aria-live="polite">
              {matching.length}개 시나리오 · {matching.reduce((s, c) => s + c.variant_count, 0)}개 Variant
            </span>
            <a href={experimentHref('explorer', scope)}>전체 시나리오 →</a>
          </div>
          <div className="hx-items">
            {matching.map((c) => (
              <a
                key={c.scenario_id}
                href={'#/explorer?' + new URLSearchParams({ project: ctx.project, scenario: c.scenario_id })}
              >
                {c.scenario_name}
                <small>Variant {c.variant_count}개 →</small>
              </a>
            ))}
          </div>
          {ctx.catalog.length > 0 && !matching.length && <p className="hx-empty">현재 과제에 이 분야의 시나리오가 없습니다.</p>}
        </section>
        {recent.length > 0 && (
          <section className="hx-panel">
            <div className="hx-head">
              <h3>최근 실험 이어하기</h3>
            </div>
            <div className="hx-items">
              {recent.map((e) => (
                <a key={e.scope.scenario_id + ':' + e.scope.variant_id} href={experimentHref('whatif', e.scope)}>
                  {e.scope.variant_id}
                  <small>후보 {e.candidates.length}개 →</small>
                </a>
              ))}
            </div>
          </section>
        )}
      </div>
      <Dialog
        open={dialog !== null}
        size={dialog === 'map' ? 'lg' : 'md'}
        title={
          dialog === 'map'
            ? 'SoC Live Map'
            : dialog === 'experiment'
              ? '조건 실험'
              : dialog === 'flow'
                ? MAP_DOMAIN_LABEL[domain] + ' · 대표 경로'
                : '홈 모션 설정'
        }
        onClose={() => {
          setShowLayout(false)
          setDialog(null)
        }}
      >
        {dialog === 'settings' && (
          <>
            <div className="seg hx-motion" role="group" aria-label="애니메이션">
              {MOTION_PREFS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={motion.pref === p ? 'on' : ''}
                  aria-pressed={motion.pref === p}
                  onClick={() => motion.setPref(p)}
                  title={
                    motion.pref === p
                      ? `${MOTION_PREF_HINT[p]}\n지금: ${MOTION_TIER_LABEL[motion.tier]} — ${motion.why}`
                      : MOTION_PREF_HINT[p]
                  }
                >
                  {MOTION_PREF_LABEL[p]}
                </button>
              ))}
            </div>
            <p>{MOTION_PREF_HINT[motion.pref]}</p>
            <p>
              현재 {MOTION_TIER_LABEL[motion.tier]} · {motion.why}
            </p>
          </>
        )}
        {dialog === 'map' && (
          <div className="hx-detail" data-domain={domain}>
            <div className="hx-large-map">
              <SocMap domain={domain} tier={motion.tier} compact={!showLayout} />
              <div className="hx-tools">
                <button aria-pressed={!showLayout} onClick={() => setShowLayout(false)}>
                  입체 지도
                </button>
                <button aria-pressed={showLayout} onClick={() => setShowLayout(true)}>
                  상세 배치
                </button>
                <button onClick={toggleMotion}>{motion.pref === 'off' ? '재생' : '정지'}</button>
              </div>
            </div>
            {domains}
          </div>
        )}
        {dialog === 'flow' && (
          <>
            <p>분야별 처리 경로의 예시입니다. 실제 칩 배치와 개별 Variant의 동작은 다를 수 있습니다.</p>
            <p>{summary.order.join(' → ')}</p>
            <p>
              OTF 직결 {summary.otf} · 메모리 경유 {summary.viaMemory}
            </p>
            <button
              className="btn"
              onClick={() => {
                setShowLayout(true)
                setDialog('map')
              }}
            >
              상세 배치 보기
            </button>
          </>
        )}
        {dialog === 'experiment' && (
          <>
            <p>
              {item?.scenario_name} · {ctx.variant}
            </p>
            <div className="hx-targets">
              {targets.map(([target, label]) => (
                <a className="btn" key={target} href={experimentHref('whatif', scope) + '&whatif_target=' + target}>
                  {label} 변경
                </a>
              ))}
            </div>
            <p>
              <a href={experimentHref('explorer', scope)}>기준 시나리오 변경 →</a>
            </p>
          </>
        )}
      </Dialog>
      <section ref={dock} tabIndex={-1} className="home-dock" aria-label="현황">
        {overview.data && (
          <div className="hd-block hd-wide hd-steps-block">
            <h3>과제 진행</h3>
            <ol className="hd-steps">
              {steps.map((s) => (
                <li key={s.key} className={`hd-step ${s.state}`}>
                  <a href={s.href} title={s.hint}>
                    <span className="hd-step-no">{s.state === 'done' ? '✓' : s.no}</span>
                    <span className="hd-step-l">{s.label}</span>
                    <b>{s.value}</b>
                    {s.state === 'next' && <em>시작 →</em>}
                  </a>
                </li>
              ))}
            </ol>
          </div>
        )}
        <div className="hd-block hd-wide">
          <h3 id="home-coverage">분야별 시나리오 현황</h3>
          <div className="hx-table">
            <table className="hd-matrix" aria-labelledby="home-coverage">
              <thead>
                <tr>
                  <th scope="col">과제</th>
                  <th scope="col">구분</th>
                  {matrix.cats.map((c) => (
                    <th key={c} scope="col" style={{ '--cat': CATEGORY_COLOR[c] ?? CATEGORY_COLOR.other } as CSSProperties}>
                      <a href={'#/explorer?' + new URLSearchParams({ type: c, project: ctx.project })} title={CATEGORY_LABEL[c] ?? c}>
                        <i />
                        {c === 'voice_call' ? 'Call' : CATEGORY_LABEL[c] ?? c}
                      </a>
                    </th>
                  ))}
                  <th scope="col">합계</th>
                </tr>
              </thead>
              {matrix.projects.map(([pid, p]) => (
                <tbody key={pid} className={pid === ctx.project ? 'on' : undefined}>
                  {(['sc', 'v'] as const).map((metric) => (
                    <tr key={metric}>
                      {metric === 'sc' && (
                        <th rowSpan={2} scope="rowgroup">
                          <button type="button" className="proj-open" onClick={() => ctx.setProject(pid)} title="이 과제로 시나리오 열기">
                            {matrix.projects.length > 1 ? `${p.soc} · ${projLabel(pid)}` : 'Exynos'}
                          </button>
                        </th>
                      )}
                      <th scope="row">{metric === 'sc' ? '시나리오' : 'Variant'}</th>
                      {matrix.cats.map((c) => (
                        <td key={c}>{p.cells.get(c)?.[metric] ?? '—'}</td>
                      ))}
                      <td>{p[metric]}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        </div>
        <div className="hd-block">
          <h3>아키텍처 검토</h3>
          <a className="hd-row" href={experimentHref('predictions', scope)}>
            <span>등록 예측</span>
            <b>{overview.data?.counts.predictions ?? '—'}</b>
          </a>
          <a className="hd-row" href={`${experimentHref('explore', scope)}${run ? `&run=${encodeURIComponent(run.id)}` : ''}`}>
            <span>최근 탐색</span>
            <b className="txt" title={run?.title}>
              {run ? `${run.summary.spec_ok}/${run.summary.variants} 만족 · ${run.created_at?.slice(5, 10) ?? ''}` : '없음'}
            </b>
          </a>
          <a
            className="hd-row"
            href={`${experimentHref('reports', scope)}${report ? `&report=${encodeURIComponent(report.id)}` : ''}`}
          >
            <span>보고서</span>
            <b className="txt">
              {overview.data ? `${overview.data.counts.reports}건 · 게시 ${overview.data.counts.published_reports}` : '—'}
              {report ? ` · 최근 ${report.status}` : ''}
            </b>
          </a>
        </div>
        <a className="hd-block" href={experimentHref('library', scope)}>
          <h3>라이브러리</h3>
          <div className="hd-row">
            <span>DVFS 테이블</span>
            <b>{overview.data?.counts.dvfs ?? '—'}</b>
          </div>
          <div className="hd-row">
            <span>IP 카탈로그</span>
            <b>{overview.data?.counts.ip ?? '—'}</b>
          </div>
          {sampleDvfs > 0 && <p className="hd-em">샘플·합성 DVFS 테이블 {sampleDvfs}개를 사내 테이블로 교체해야 합니다.</p>}
          {overview.data?.counts.dvfs === 0 && <p className="hd-em">DVFS를 연결해야 레벨과 전압을 계산할 수 있습니다.</p>}
        </a>
      </section>
    </div>
  )
}

/** Coverage percent label: a non-zero share never rounds down to "0%". */
export function pctText(n: number, pct: number): string {
  return n > 0 && pct < 1 ? '<1%' : `${pct}%`
}

// Opening Pipeline from the menu omits its default lens. Keep the newest exact
// link for navigation, but count it and the explicit Sequence link only once.
function homeViewKey(hash: string) {
  const { page, params } = parseHash(hash)
  if (page !== 'pipeline') return hash
  const keys = new URLSearchParams(params)
  if (params.lens === 'sequence') keys.delete('lens')
  keys.sort()
  return '#/pipeline?' + keys
}

function distinctViews(views: ViewRef[]) {
  const seen = new Set<string>()
  return views.filter(({ hash }) => {
    const key = homeViewKey(hash)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Only offer restorable, in-project routes. The palette still exposes all stored views. */
function HomeWork({ ctx }: { ctx: Ctx }) {
  const [pinTab, setShowPins] = useState<boolean | null>(null)
  const inProject = (v: ViewRef) => {
    if (!v || typeof v.hash !== 'string' || typeof v.label !== 'string' || !v.hash.startsWith('#/')) return false
    const { page, params } = parseHash(v.hash)
    return (
      page !== 'home' &&
      (!params.project || params.project === ctx.project) &&
      (params.scenario ? ctx.catalog.some((c) => c.scenario_id === params.scenario) : params.project === ctx.project)
    )
  }
  const views = distinctViews(useViews('recent').filter(inProject))
  const pins = useViews('pinned').filter(inProject)
  const first = !views.length && !pins.length
  const showPins = pinTab ?? !views.length
  const scope = { project_ref: ctx.project, scenario_id: ctx.scenario, variant_id: ctx.variant }
  const intro = [
    { hash: experimentHref('explorer', scope), label: '시나리오 선택', detail: '용도와 Variant 확인', icon: 'all' },
    {
      hash: experimentHref('pipeline', scope),
      label: '데이터 흐름 살펴보기',
      detail: 'Sequence와 Timing을 한 화면에서 확인',
      icon: 'pipeline',
    },
    { hash: experimentHref('whatif', scope), label: '조건 실험 시작', detail: '기준과 후보의 차이 확인', icon: 'flask' },
  ]
  const rows = first
    ? intro
    : (showPins ? pins : views).slice(0, 3).map(({ hash, label }) => {
        const { page, params } = parseHash(hash)
        const scenario = ctx.catalog.find((c) => c.scenario_id === params.scenario)
        return {
          hash,
          label,
          detail: [
            scenario?.scenario_name || '프로젝트 보기',
            page === 'pipeline' ? (params.lens || 'sequence').toUpperCase() : '',
          ]
            .filter(Boolean)
            .join(' · '),
          icon: page === 'pipeline' ? 'pipeline' : page === 'whatif' ? 'flask' : 'report',
        }
      })
  return (
    <section className="hx-panel">
      <div className="hx-head">
        <h3>{first ? '처음 시작하기' : '작업 이어보기'}</h3>
        {!first && (
          <div className="hx-tabs">
            <button aria-pressed={!showPins} onClick={() => setShowPins(false)}>
              최근
            </button>
            <button aria-pressed={showPins} onClick={() => setShowPins(true)}>
              고정
            </button>
          </div>
        )}
      </div>
      {rows.map(({ hash, label, icon, detail }) => {
        const pin = pins.find((v) => v.hash === hash) ?? pins.find((v) => homeViewKey(v.hash) === homeViewKey(hash))
        return (
          <div key={hash} className="hx-task">
            <a href={hash}>
              <span className="hx-tile">
                <Icon name={icon} size={19} />
              </span>
              <span>
                <b>{label}</b>
                <small>{detail}</small>
              </span>
              {first && <span>›</span>}
            </a>
            {!first && (
              <button
                className="hx-icon"
                aria-label={label + ' 고정'}
                aria-pressed={!!pin}
                onClick={() => togglePin(pin?.hash ?? hash, label)}
              >
                <Icon name="star" size={18} />
              </button>
            )}
          </div>
        )
      })}
      {!rows.length && <p className="hx-empty">{showPins ? '고정한 작업이 없습니다.' : '최근 작업이 없습니다.'}</p>}
    </section>
  )
}
