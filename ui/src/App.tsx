import './shell.css'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { api, type CatalogItem } from './lib/api'
import { useAsync, useRoute, type Page } from './lib/route'
import { useActorIdentity } from './lib/auth'
import { rememberPage } from './lib/views'
import { PAGE_PURPOSE } from './lib/strings'
import { Hint } from './components/Hint'
import { Icon } from './components/Icons'
import { AppearanceButton, useAppearance } from './components/Appearance'
import { Resizer, usePanelPref, usePref, useResizable } from './components/Layout'
import { Picker } from './components/Picker'
import { ModelStatusChip } from './components/ModelStatusChip'
import { RecorderChip } from './components/Recorder'
import { useMediaQuery } from './lib/motion'
import { ExperimentContextBar } from './components/ExperimentContext'
import { ExperimentWorkspaceBar, experimentTab, isExperimentPage } from './components/ExperimentWorkspace'
import { PREFERRED_REFERENCE } from './lib/defaults'
import { addItem, canonicalOf, compareItems, counterpart, defaultScenario, formatItems, loadCompareSet, parseItems, projectShort, projectText, projectsOf, type ProjectInfo } from './lib/projects'
import { AdmissionWaitPill } from './components/AdmissionWait'
import { ErrorBoundary } from './components/ErrorBoundary'
import { StatusToast } from './components/StatusToast'

const ExplorerPage = lazy(() => import('./pages/Explorer').then((m) => ({ default: m.ExplorerPage })))
const MatrixPage = lazy(() => import('./pages/Matrix').then((m) => ({ default: m.MatrixPage })))
const PipelinePage = lazy(() => import('./pages/Pipeline').then((m) => ({ default: m.PipelinePage })))
const BehaviorPage = lazy(() => import('./pages/Behavior').then((m) => ({ default: m.BehaviorPage })))
const ComparePage = lazy(() => import('./pages/Compare').then((m) => ({ default: m.ComparePage })))
const TimingBudgetPage = lazy(() => import('./pages/TimingBudget').then((m) => ({ default: m.TimingBudgetPage })))
const TimingFleetPage = lazy(() => import('./pages/TimingFleet').then((m) => ({ default: m.TimingFleetPage })))
const ExplorePage = lazy(() => import('./pages/Explore').then((m) => ({ default: m.ExplorePage })))
const PredictionsPage = lazy(() => import('./pages/Predictions').then((m) => ({ default: m.PredictionsPage })))
const ReportsPage = lazy(() => import('./pages/Reports').then((m) => ({ default: m.ReportsPage })))
const HomePage = lazy(() => import('./pages/Home').then((m) => ({ default: m.HomePage })))
const CalibrationPage = lazy(() => import('./pages/Calibration').then((m) => ({ default: m.CalibrationPage })))
const CpuWhatIfPage = lazy(() => import('./pages/CpuWhatIf').then((m) => ({ default: m.CpuWhatIfPage })))
const LibraryPage = lazy(() => import('./pages/Library').then((m) => ({ default: m.LibraryPage })))
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })))
// dev only: import.meta.env.DEV is false in a build, so the catalog chunk is not emitted
const DesignPage = import.meta.env.DEV ? lazy(() => import('./pages/Design').then((m) => ({ default: m.DesignPage }))) : null
// D-5 / D-11 dialogs load on first open (they bring the report / IP list APIs; the entry chunk stays under budget)
const CommandPalette = lazy(() => import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette })))
const ShortcutHelp = lazy(() => import('./components/ShortcutHelp').then((m) => ({ default: m.ShortcutHelp })))
const ScenarioWhatIfPage = lazy(() => import('./pages/ScenarioWhatIf').then((m) => ({ default: m.ScenarioWhatIfPage })))

type NavItem = { page: Page; label: string; icon: string; also?: Page[] }
// Review workflow (U9): 선택 → 예측 → 검증 → 최적화 → 결정·보고, then Library. Home = brand link; legacy Streamlit lives in 설정.
const NAV: { title: string; items: NavItem[] }[] = [
  { title: '1 · 선택', items: [
    { page: 'explorer', label: 'Scenario', icon: 'explorer', also: ['matrix'] },
    { page: 'pipeline', label: 'Pipeline', icon: 'pipeline' },
    { page: 'behavior', label: 'Behavior', icon: 'clock' },
    { page: 'compare', label: 'Compare', icon: 'compare' }] },
  { title: '2 · 예측', items: [
    { page: 'timing', label: 'Timing Budget', icon: 'timer', also: ['timing-fleet'] },
    { page: 'predictions', label: '예측 현황', icon: 'bars' }] },
  { title: '3 · 검증', items: [
    { page: 'calibration', label: '예측 ↔ 실측', icon: 'trend' }] },
  // U-02: one workspace for changing conditions — 한 조건 바꿔보기 (What-if) · 범위 탐색 (조합 탐색) · CPU 배치
  { title: '4 · 실험 · 최적화', items: [
    { page: 'whatif', label: '실험 (조건 · 범위 · CPU)', icon: 'flask', also: ['explore', 'cpu'] }] },
  { title: '5 · 결정 · 보고', items: [
    { page: 'reports', label: '검토 보고서', icon: 'report' }] },
  { title: 'Library', items: [{ page: 'library', label: 'IP · DVFS · SW', icon: 'library' }] },
]

/** U9: the natural next page of the review workflow (shown as a button in the top bar). */
const NEXT: Partial<Record<Page, { page: Page; label: string }>> = {
  explorer: { page: 'pipeline', label: 'Pipeline 보기' }, matrix: { page: 'pipeline', label: 'Pipeline 보기' },
  pipeline: { page: 'whatif', label: '실험: 한 조건 바꿔보기' }, whatif: { page: 'compare', label: '후보 비교' }, compare: { page: 'timing', label: 'Timing Budget' },
  timing: { page: 'predictions', label: '예측 현황' }, 'timing-fleet': { page: 'predictions', label: '예측 현황' },
  predictions: { page: 'calibration', label: '실측과 비교' }, calibration: { page: 'explore', label: '실험: 범위 탐색' },
  explore: { page: 'reports', label: '검토 보고서' }, cpu: { page: 'explore', label: '실험: 범위 탐색' },
}

const ENV_LABEL = ((import.meta.env.VITE_ENV_LABEL as string | undefined) ?? '').trim()

/** Browser tab title: "{page} · {variant} — ScenarioDB"; Home is just the product name. */
export function pageTitle(page: Page, variant: string): string {
  if (page === 'home') return 'ScenarioDB'
  return `${TITLES[page]}${variant ? ` · ${variant}` : ''} — ScenarioDB`
}

const TITLES: Record<Page, string> = {
  home: 'Home', explorer: 'Scenario', matrix: 'Scenario', pipeline: 'Pipeline', behavior: 'Behavior · full-stack', compare: 'Compare', timing: 'Timing Budget', 'timing-fleet': 'Timing Budget', // the Variant · 전체 variant switch is on the same line
  explore: '실험 · 범위 탐색 (조합 탐색)', predictions: '예측 현황', reports: 'Architecture 검토 보고서', calibration: '예측 ↔ 실측', cpu: '실험 · CPU 배치 · 주파수 (CPU what-if)', whatif: '실험 · 한 조건 바꿔보기 (What-if)', library: 'Library', settings: '설정', design: '디자인 카탈로그 (개발용)',
}

const projectFull = (p: ProjectInfo | undefined) => (p ? `${projectText(p)} (${p.scenarios} · ${p.variants})` : undefined)

/** Recent / pinned label of a view: "Timing Budget · cam-rec-r1-uhd30-vdis" (scenario when there is no variant). */
const viewLabel = (page: Page, variant: string, scenario: string) => `${TITLES[page]}${variant ? ` · ${variant}` : scenario && page !== 'reports' && page !== 'settings' && page !== 'library' ? ` · ${scenario}` : ''}`
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
const PALETTE_WORDS: Partial<Record<Page, string>> = { explorer: 'scenario 시나리오 목록', matrix: 'matrix 전체', pipeline: 'pipeline graph sequence dma 파이프라인',
  behavior: 'behavior full-stack 동작 도움말 flow timeline', compare: 'compare 비교', timing: 'timing budget 타이밍 dvfs clock', 'timing-fleet': 'fleet 전체 variant', explore: 'explore 조합 탐색 range sweep',
  predictions: 'predictions 예측 board', reports: 'report 보고서', calibration: 'calibration measurement 실측', cpu: 'cpu what-if 배치 주파수', whatif: 'what-if 실험 조건 레버 한 조건 바꿔보기',
  library: 'library ip dvfs sw sensor 용어 glossary', settings: 'settings 설정 api key 기록자', design: 'design catalog token 부품' }
/** Screens in the command palette (Home is the brand link; the design catalog only in the dev server). */
const PALETTE_PAGES = (Object.keys(TITLES) as Page[]).filter((p) => p !== 'home' && (p !== 'design' || import.meta.env.DEV))
  .map((page) => ({ page, label: TITLES[page], keywords: PALETTE_WORDS[page], detail: PAGE_PURPOSE[page] as string | undefined, query: undefined as string | undefined }))
  .concat([{ page: 'library', label: 'Library › 용어', keywords: 'glossary terms 판정 단어 뜻 vocabulary', detail: '판정 · 기준 단어의 뜻, 쓰지 않는 표현, 쓰는 곳', query: 'tab=terms' }])

/** Where a variant picked in the picker opens: pages with a variant crumb stay where they are, else Pipeline. */
export const pickerTarget = (page: Page): Page => (page === 'timing' || page === 'behavior' || page === 'cpu' ? page : 'pipeline')

export interface Ctx {
  /** scenarios of the selected project (과제) */
  catalog: CatalogItem[]
  /** every project's scenarios (cross-project pages: Home, Compare, Picker) */
  allCatalog: CatalogItem[]
  projects: ProjectInfo[]
  setProject: (projectId: string) => void
  project: string
  scenario: string
  variant: string
  params: Record<string, string>
  navigate: (page: Page | undefined, params?: Record<string, string | undefined>, replace?: boolean) => void
  openPicker: (mode?: 'open' | 'compare') => void
}

export default function App() {
  const [route, nav] = useRoute()
  const appearance = useAppearance()
  const surface = ['explorer', 'matrix', 'compare'].includes(route.page) ? 'list'
    : ['library', 'settings', 'reports', 'predictions', 'calibration', 'timing-fleet', 'explore', 'cpu', 'whatif'].includes(route.page) ? 'review' : undefined
  const actor = useActorIdentity()
  const [picker, setPicker] = useState<null | 'open' | 'compare'>(null)
  const [palette, setPalette] = useState(false) // D-5 Ctrl+K
  const [help, setHelp] = useState(false) // D-11 ?
  // Wide view belongs to this Pipeline visit, without changing stored panel preferences.
  const [wide, setWide] = useState(false)
  const expanded = route.page === 'pipeline' && wide
  useEffect(() => { if (route.page !== 'pipeline') setWide(false) }, [route.page])
  const side = useResizable('sidebar.w', 224, 168, 360, 1, expanded)
  const [sideOpen, setSideOpen] = usePanelPref('sidebar.open', true, expanded, false)
  const stacked = useMediaQuery('(max-width: 1100px)')
  const narrowTop = useMediaQuery('(max-width: 1600px)') // top bar: short 과제 label (the model chip shares the line)
  const catalogQ = useAsync(() => api.catalog(), [])
  const catalog = useMemo(() => catalogQ.data?.items ?? [], [catalogQ.data])
  const projects = useMemo(() => projectsOf(catalog), [catalog])
  const [lastProject, setLastProject] = usePref('project', '')
  const known = (p?: string) => (p && projects.some((x) => x.id === p) ? p : undefined)
  const routeItem = route.params.scenario ? catalog.find((c) => c.scenario_id === route.params.scenario) : undefined
  // scenario in the URL decides the project; otherwise ?project=, then the last choice, then the first project
  const project = routeItem?.project_id ?? known(route.params.project) ?? known(lastProject) ?? projects[0]?.id ?? route.params.project ?? ''
  const scopedCatalog = useMemo(() => catalog.filter((c) => c.project_id === project), [catalog, project])
  const scenario = route.params.scenario ?? defaultScenario(scopedCatalog)?.scenario_id ?? ''
  const scenarioItem = catalog.find((c) => c.scenario_id === scenario)
  const variant = route.params.variant ?? (scenarioItem?.variant_count ? scenarioItem.default_variant_id ?? PREFERRED_REFERENCE[canonicalOf(scenarioItem)] ?? '' : '')
  useEffect(() => { if (project && project !== lastProject && known(project)) setLastProject(project) }, [project]) // eslint-disable-line react-hooks/exhaustive-deps
  // D-4: each tab, history entry and bookmark names its page and target (it was always "ScenarioDB")
  useEffect(() => { document.title = pageTitle(route.page, route.page === 'compare' ? '' : variant) }, [route.page, variant])
  // D-5: recent pages (per identity, this browser) for the command palette
  useEffect(() => { if (route.page !== 'home') rememberPage(window.location.hash, viewLabel(route.page, route.page === 'compare' ? '' : variant, scenario)) }, [route, variant, scenario])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPicker(null); setPalette(true) }
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target)) { e.preventDefault(); setHelp(true) }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); setSideOpen((o) => !o) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setSideOpen])

  const navigate: Ctx['navigate'] = (page, params = {}, replace = false) => {
    const next = { ...params }
    if (next.scenario && next.scenario !== scenario) {
      next.project = catalog.find((c) => c.scenario_id === next.scenario)?.project_id
      if (!('variant' in next)) next.variant = undefined
      if (!('variants' in next)) next.variants = undefined
      if (!('experiment' in next)) next.experiment = undefined
    }
    if ((next.variant && next.variant !== variant) || (next.scenario && next.scenario !== scenario) || (next.project && next.project !== project)) {
      for (const key of ['experiment', 'whatif_target', 'whatif_node', 'whatif_ip', 'whatif_catalog']) if (!(key in next)) next[key] = undefined
    }
    nav({ page, params: next }, replace)
  }
  /** Switch 과제: keep the use case and select the target project's known default variant. */
  const setProject = (pid: string) => {
    if (!pid) return
    if (pid === project) { if (route.page === 'home') nav({ page: 'explorer', params: { project: pid } }); return }
    setLastProject(pid)
    const target = counterpart(catalog, scenarioItem, pid) ?? defaultScenario(catalog.filter((c) => c.project_id === pid))
    // A counterpart shares its use case, not necessarily its variant set.
    // Use the target catalog's known default; a source-only variant would 404.
    nav({ page: route.page === 'home' ? 'explorer' : route.page, params: { project: pid, scenario: target?.scenario_id,
      variant: target?.default_variant_id ?? undefined, variants: undefined, type: undefined,
      run: undefined, report: undefined, m: undefined, v: undefined, experiment: undefined } })
  }
  const ctx: Ctx = { catalog: scopedCatalog, allCatalog: catalog, projects, setProject, project, scenario, variant, params: route.params, navigate, openPicker: (m = 'open') => setPicker(m) }
  const currentItems = route.page === 'compare' ? compareItems(route.params, scenario, variant) : variant ? [{ scenario, variant }] : []
  // from another page, "add to compare" extends the kept compare set (not a fresh one from the current variant)
  const compareBase = () => {
    if (route.page === 'compare') return currentItems
    const kept = parseItems(loadCompareSet())
    return kept.length ? kept : currentItems
  }
  const toCompare = (s: string, v: string) => navigate('compare', { items: formatItems(addItem(compareBase(), { scenario: s, variant: v })), variants: undefined })
  const link = (page: Page) => {
    const p = new URLSearchParams(Object.entries({ project, scenario, variant, experiment: route.params.experiment ?? '' }).filter(([, v]) => v))
    if ((page === 'timing' || page === 'timing-fleet') && (route.page === 'timing' || route.page === 'timing-fleet')) {
      for (const key of ['cfg', 'stat', 'margin', 'cpu', 'tp']) if (route.params[key]) p.set(key, route.params[key])
    }
    return `#/${page}?${p.toString()}`
  }

  return (
    <div className="app" data-night={appearance.light ? undefined : ''} data-surface={surface} data-home={route.page === 'home' ? 'true' : undefined}>
      {/* WCAG 2.4.1: the first Tab stop skips the menu (hash routing: a button, not href="#main") */}
      <button type="button" className="skip-link" onClick={() => document.getElementById('main')?.focus()}>본문으로 건너뛰기</button>
      <nav className={`sidebar ${sideOpen ? '' : 'rail'}`} aria-label="주 메뉴" style={sideOpen ? { width: side.size } : undefined}>
        <a className="brand" href="#/" aria-label="ScenarioDB Home" aria-current={route.page === 'home' ? 'page' : undefined}>
          <span className="brand-icon"><Icon name="db" size={22} /></span>
          {sideOpen && <span className="brand-name">ScenarioDB</span>}
        </a>
        {/* D-1: which data this screen shows (build-time VITE_ENV_LABEL, e.g. offsite E2600 fixture); in the sidebar so
            the page and diagram heights stay as they are */}
        {ENV_LABEL && <div className={`env-band ${sideOpen ? '' : 'rail'}`} role="note" aria-label={`환경: ${ENV_LABEL}`}>{sideOpen ? ENV_LABEL : '환경'}</div>}
        {NAV.map((g) => (
          <div key={g.title} className="nav-group">
            {sideOpen ? <h6>{g.title}</h6> : <div className="nav-sep" />}
            {g.items.map((it) => {
              const active = route.page === it.page || !!it.also?.includes(route.page)
              // the experiment workspace item opens the tab last used
              return (
                <a key={it.label} className={`nav-item ${active ? 'active' : ''}`} href={link(it.page === 'whatif' ? experimentTab(route.page) : it.page)} title={it.label} aria-label={it.label}
                  aria-current={active ? 'page' : undefined}>
                  <Icon name={it.icon} size={17} />{sideOpen && <span className="nav-label">{it.label}</span>}
                </a>
              )
            })}
          </div>
        ))}
        <div className="nav-bottom">
        <a className={`nav-item nav-quiet ${route.page === 'settings' ? 'active' : ''}`} href={link('settings')} aria-label="설정 · 기존 도구"
          aria-current={route.page === 'settings' ? 'page' : undefined}>
          <Icon name="settings" size={17} />{sideOpen && <span className="nav-label">설정 · 기존 도구</span>}
        </a>
        <div className="nav-status" role="status" aria-label={catalogQ.error ? 'API 연결 실패' : 'API 연결됨'}>
          <span className={`dot ${catalogQ.error ? 'err' : ''}`} />
          {sideOpen && <span>{catalogQ.error ? 'API 연결 실패' : catalogQ.loading ? 'API 연결 중…' : 'API 연결됨'}</span>}
        </div>
        <button className="nav-collapse" onClick={() => setSideOpen((o) => !o)} title={`${sideOpen ? '사이드바 접기' : '사이드바 펼치기'} (Ctrl+B)`} aria-label={sideOpen ? '사이드바 접기' : '사이드바 펼치기'}>
          <Icon name="sidebar" size={16} />{sideOpen && <span>접기</span>}
        </button>
        </div>
      </nav>
      {sideOpen && <Resizer axis="x" label="사이드바 폭" {...side.bind} onReset={side.reset} className="side-resizer" />}
      <main className="main" id="main" tabIndex={-1}>
        {route.page !== 'home' && <header className="topbar">
          <h1>{TITLES[route.page]}</h1>
          <Hint label="이 화면에서 하는 일" text={<>{PAGE_PURPOSE[route.page]} {route.page === 'pipeline' && stacked && 'Timing이 화면 아래에 있으면 상단 Timing을 눌러 단독으로 볼 수 있습니다.'}<br /><span className="faint">판정 단어의 뜻: Library › 용어 · 단축키: ?</span></>} />
          <span className="vsep" />
          {projects.length > 0 && route.page !== 'compare' && (
            <label className="proj-select">
              <span className="faint">과제</span>
              <select aria-label="과제 선택" value={project} onChange={(e) => setProject(e.target.value)}
                title={narrowTop && projects.length > 1 ? projectFull(projects.find((p) => p.id === project)) : undefined}>
                {projects.map((p) => <option key={p.id} value={p.id}>{projects.length === 1 && /^Exynos/i.test(p.soc) ? 'Exynos' : narrowTop ? projectShort(p) : projectFull(p)}</option>)}
              </select>
            </label>
          )}
          <div className="crumbs">
            {route.page === 'compare'
              ? <span style={{ color: 'var(--text)', fontWeight: 600 }}>{currentItems.length}개 비교 · 과제 {new Set(currentItems.map((i) => catalog.find((c) => c.scenario_id === i.scenario)?.project_id)).size}개</span>
              : route.page === 'behavior'
                ? <a href={link('pipeline')} aria-label={`Pipeline으로 돌아가기 · ${scenarioItem?.scenario_name ?? scenario}`}>{scenarioItem?.scenario_name ?? scenario}</a>
                : <span style={{ color: 'var(--text)', fontWeight: 600 }}>{scenarioItem?.scenario_name ?? scenario}</span>}
            {(route.page === 'pipeline' || route.page === 'behavior' || route.page === 'timing' || route.page === 'cpu') && variant && <><span className="sep">›</span>
              <button className="crumb-variant" title={variant} onClick={() => setPicker('open')}><span>{variant}</span><Icon name="chevron" size={12} /></button></>}
          </div>
          <span className="grow" />
          {(route.page === 'explorer' || route.page === 'matrix') && (
            <div className="seg" role="group" aria-label="보기">
              <a className={route.page === 'explorer' ? 'on' : ''} href={link('explorer')}>Scenario별</a>
              <a className={route.page === 'matrix' ? 'on' : ''} href={link('matrix')}>전체 Matrix</a>
            </div>
          )}
          {(route.page === 'timing' || route.page === 'timing-fleet') && (
            <div className="seg" role="group" aria-label="보기">
              <a className={route.page === 'timing' ? 'on' : ''} href={link('timing')}>Variant</a>
              <a className={route.page === 'timing-fleet' ? 'on' : ''} href={link('timing-fleet')}>전체 variant</a>
            </div>
          )}
          {route.page === 'pipeline' ? <div className="pipeline-actions">
            <button type="button" className="btn pipeline-wide" aria-pressed={expanded}
              aria-describedby="pipeline-view-hint"
              onClick={() => setWide(!wide)}>{expanded ? '원래 보기' : '넓게 보기'}</button>
            <span className="sr-only" id="pipeline-view-hint">{expanded ? '저장된 메뉴와 상세 패널 상태로 복귀' : '현재 화면의 왼쪽 메뉴와 하단 상세 패널 접기'}</span>
            <a className="btn next-step" href={link('whatif')} title={NEXT.pipeline!.label} aria-label={NEXT.pipeline!.label}>실험 →</a>
          </div> : NEXT[route.page] && <a className="btn next-step" href={link(NEXT[route.page]!.page)}><span className="next-pre">다음: </span>{NEXT[route.page]!.label} →</a>}
          <button className="find-btn" aria-label="찾기 · 명령 (Ctrl+K)" onClick={() => setPalette(true)} aria-keyshortcuts="Control+K">
            <Icon name="search" size={15} /><span style={{ flexGrow: 1, textAlign: 'left' }}>찾기 · 명령</span><span className="kbd">Ctrl K</span>
          </button>
          <AppearanceButton appearance={appearance} />
          {route.page !== 'settings' && <RecorderChip />}
          {!catalogQ.error && route.page !== 'settings' && <ModelStatusChip ctx={ctx} />}
        </header>}
        {!catalogQ.error && isExperimentPage(route.page) && <ExperimentWorkspaceBar page={route.page} project={project} scenario={scenario} variant={variant} experiment={route.params.experiment} />}
        {!catalogQ.error && route.page !== 'home' && route.page !== 'settings' && route.page !== 'whatif' && route.page !== 'design' && <ExperimentContextBar scope={{ project_ref: project, scenario_id: scenario, variant_id: variant }} page={route.page} />}
        {catalogQ.error && route.page !== 'home' && route.page !== 'settings' && <div className="page"><div className="err">API에 연결할 수 없습니다: {catalogQ.error}<br />FastAPI(:18000)를 실행하고 <span className="mono">npm run dev</span>의 /api 프록시를 확인하세요. <button className="btn" onClick={catalogQ.retry}>다시 시도</button></div></div>}
        <Suspense fallback={route.page === 'home' /* dark like Home itself: no light flash before the title screen */
          ? <div className="home" role="status" aria-label="화면을 불러오는 중" />
          : <div className="page" role="status">화면을 불러오는 중…</div>}>
        <ErrorBoundary pageKey={JSON.stringify([route.page, project, scenario, variant, route.params])} pageName={TITLES[route.page]}>
        {!catalogQ.error && route.page === 'explorer' && <ExplorerPage key={JSON.stringify([actor, project, scenario, route.params.type, route.params.bh])} ctx={ctx} />}
        {!catalogQ.error && route.page === 'matrix' && <MatrixPage key={JSON.stringify([actor, project])} ctx={ctx} />}
        {!catalogQ.error && route.page === 'pipeline' && <PipelinePage wide={expanded} darkDiagram={appearance.darkDiagram} focusLinks={appearance.focusLinks} key={`${scenario}:${variant}`} ctx={ctx} />}
        {!catalogQ.error && route.page === 'behavior' && <BehaviorPage key={`${scenario}:${variant}`} ctx={ctx} darkDiagram={appearance.darkDiagram} />}
        {!catalogQ.error && route.page === 'compare' && <ComparePage ctx={ctx} />}
        {!catalogQ.error && route.page === 'timing' && <TimingBudgetPage key={`${scenario}:${variant}`} ctx={ctx} darkDiagram={appearance.darkDiagram} />}
        {!catalogQ.error && route.page === 'timing-fleet' && <TimingFleetPage key={JSON.stringify([actor, project, scenario])} ctx={ctx} />}
        {!catalogQ.error && route.page === 'explore' && <ExplorePage key={project} ctx={ctx} />}
        {!catalogQ.error && route.page === 'predictions' && <PredictionsPage key={scenario} ctx={ctx} />}
        {!catalogQ.error && route.page === 'reports' && <ReportsPage ctx={ctx} />}
        {route.page === 'home' && <HomePage ctx={ctx} appearance={appearance} openSearch={() => setPalette(true)} catalogError={catalogQ.error} retryCatalog={catalogQ.retry} /> /* no key: the catalog arriving must not restart the animation */}
        {!catalogQ.error && route.page === 'calibration' && <CalibrationPage key={scenario} ctx={ctx} />}
        {!catalogQ.error && route.page === 'cpu' && <CpuWhatIfPage key={`${project}:${scenario}:${variant}`} ctx={ctx} />}
        {!catalogQ.error && route.page === 'whatif' && <ScenarioWhatIfPage ctx={ctx} />}
        {DesignPage && route.page === 'design' && <DesignPage />}
        {!catalogQ.error && route.page === 'library' && <LibraryPage ctx={ctx} />}
        {route.page === 'settings' && <SettingsPage ctx={ctx} />}
        </ErrorBoundary>
        </Suspense>
      </main>
      {palette && <Suspense fallback={null}><CommandPalette open={palette} onClose={() => setPalette(false)} pages={PALETTE_PAGES} link={link}
        variantHash={(s, v) => `#/${pickerTarget(route.page)}?${new URLSearchParams({ project: catalog.find((c) => c.scenario_id === s)?.project_id ?? project, scenario: s, variant: v }).toString()}`}
        catalog={scopedCatalog} scenario={scenario} variant={variant} currentLabel={viewLabel(route.page, route.page === 'compare' ? '' : variant, scenario)}
        onPicker={() => setPicker('open')} onCompareAdd={variant ? () => toCompare(scenario, variant) : undefined} onToggleSidebar={() => setSideOpen((o) => !o)} onHelp={() => setHelp(true)} /></Suspense>}
      {help && <Suspense fallback={null}><ShortcutHelp termsHref={link('library') + '&tab=terms'} open={help} onClose={() => setHelp(false)} /></Suspense>}
      <Picker open={picker !== null} onClose={() => setPicker(null)} catalog={catalog} projects={projects} scenarioId={scenario}
        onPick={(s, v) => (picker === 'compare' || route.page === 'compare' ? toCompare(s, v)
          : navigate(pickerTarget(route.page), { scenario: s, variant: v }))}
        onAddCompare={toCompare} />
      <AdmissionWaitPill />
      <StatusToast />
    </div>
  )
}
