import { useExperimentContext } from '../lib/experimentContext'
import type { Page } from '../lib/route'
import { InfoTip } from './InfoTip'
import './ExperimentWorkspace.css'

/** U-02: the three ways to change a condition are one workspace — the same variant, one tab bar.
 * The pages keep their own routes (links stay valid). */
export type ExperimentPage = 'whatif' | 'explore' | 'cpu'
export const EXPERIMENT_TABS: { page: ExperimentPage; label: string; tool: string; question: string }[] = [
  { page: 'whatif', label: '한 조건 바꿔보기', tool: 'What-if', question: '이 조건 하나(크기 · fps · 센서 · IP mode · LLC …)를 바꾸면 판정 · power가 어떻게 되나' },
  { page: 'explore', label: '범위 탐색', tool: '조합 탐색', question: 'SW · 압축 · DVFS 조합 중 spec을 만족하는 최저 power는 무엇인가 — 예측 등록' },
  { page: 'cpu', label: 'CPU 배치', tool: 'CPU what-if', question: '측정 CPU profile의 task를 다른 cluster · 주파수에 배치하면 CPU power가 어떻게 되나' },
]
export const isExperimentPage = (page: Page): page is ExperimentPage => EXPERIMENT_TABS.some((t) => t.page === page)

const TAB_KEY = 'scenariodb.experiment.tab'
/** The workspace tab the nav item opens: the current one while in the workspace (remembered), else the last one used. */
export function experimentTab(current: Page): ExperimentPage {
  try {
    if (isExperimentPage(current)) { localStorage.setItem(TAB_KEY, current); return current }
    const last = localStorage.getItem(TAB_KEY) as Page | null
    return last && isExperimentPage(last) ? last : 'whatif'
  } catch { return isExperimentPage(current) ? current : 'whatif' }
}

export function experimentTabHref(page: ExperimentPage, keep: Record<string, string | undefined>): string {
  const q = new URLSearchParams(Object.entries(keep).filter((e): e is [string, string] => !!e[1]))
  const s = q.toString()
  return `#/${page}${s ? `?${s}` : ''}`
}

/** The active tab keeps the page's own state (an open exploration run, a selected variant …): clicking it
 * stays on the current URL; only switching tabs drops the page-specific parameters. */
export function activeTabHref(page: ExperimentPage, keep: Record<string, string | undefined>): string {
  const hash = typeof window !== 'undefined' ? window.location.hash : ''
  return hash === `#/${page}` || hash.startsWith(`#/${page}?`) ? hash : experimentTabHref(page, keep)
}

/** The What-if draft (its model basis, conditions and candidates) belongs to the What-if tab. Exploration
 * and CPU what-if pick their own profile, so on those tabs the draft is named as the What-if draft, not as
 * the basis of the calculation shown. */
export function draftNote(page: ExperimentPage, context: { basis_label?: string | null; changes: unknown[]; candidates: unknown[] } | null | undefined): string {
  if (!context) return ''
  const pending = context.changes.length > 0 || context.candidates.length > 0
  const counts = `조건 ${context.changes.length}개 · 후보 ${context.candidates.length}개`
  if (page === 'whatif') {
    return `${context.basis_label ? ` · 모델 기준 ${context.basis_label}` : ''}${pending ? ` · 진행 중인 ${counts}` : ''}`
  }
  if (!pending) return ''
  return ` · What-if 초안 (${context.basis_label ? `모델 기준 ${context.basis_label}, ` : ''}${counts}) — 이 탭의 계산 기준은 아래 설정`
}

export function ExperimentWorkspaceBar({ page, project, scenario, variant, experiment }: {
  page: ExperimentPage; project: string; scenario: string; variant: string; experiment?: string
}) {
  const context = useExperimentContext({ project_ref: project, scenario_id: scenario, variant_id: variant })
  const active = EXPERIMENT_TABS.find((t) => t.page === page)!
  const keep = { project, scenario, variant, experiment }
  // V-03: one line — the tab's question opens from ⓘ (and shows on hover), the body starts higher
  return <section className="xws" aria-label="실험 workspace">
    <nav className="xws-tabs seg" aria-label="실험 방법">
      {EXPERIMENT_TABS.map((t) => <a key={t.page} aria-current={t.page === page ? 'page' : undefined} className={t.page === page ? 'on' : ''} title={t.question}
        href={t.page === page ? activeTabHref(page, keep) : experimentTabHref(t.page, keep)}>{t.label} <span className="faint">· {t.tool}</span></a>)}
    </nav>
    <InfoTip label={`${active.label} — 이 탭이 답하는 질문`}>{active.question}</InfoTip>
    <span className="xws-info faint">
      {page === 'whatif' ? '기준' : '현재 선택'}: {variant ? <span className="mono">{variant}</span> : 'variant 미선택'}
      {draftNote(page, context)}
    </span>
  </section>
}
