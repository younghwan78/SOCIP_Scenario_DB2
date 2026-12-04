// D-11 (ported from PR 111, reworded to what this UI shows): one vocabulary for verdicts and bases. Each entry has the
// words the screens show, what they mean, the other words that were used for the same thing (search finds them; new
// screens should not use them) and where they appear. Domain concepts (variant, scenario, IP …) are in GLOSSARY.md.
export type TermFamily = '판정' | '기준' | '결과' | '대상'
export interface TermEntry {
  id: string
  /** the term as the UI names it */
  term: string
  family: TermFamily
  /** badge / state words the screens show, in order */
  states?: string[]
  meaning: string
  /** words not to use for this (older or mixed wording) */
  avoid?: string[]
  where?: string
}
export const TERM_FAMILIES: TermFamily[] = ['판정', '기준', '결과', '대상']

export const TERMS: TermEntry[] = [
  { id: 'timing-verdict', term: 'Timing 판정', family: '판정', states: ['OK', 'Clock ↑', 'Fail'],
    meaning: 'RT 출력 간격 · stage 예산을 지금 clock으로 맞추는지. Clock ↑ = 규칙 clock보다 올려야 맞춤. RT 출력이 없는 scenario는 판정하지 않습니다.',
    avoid: ['pass', 'NG'], where: 'Timing Budget · 전체 variant · Scenario matrix' },
  { id: 'spec', term: 'spec 판정', family: '판정', states: ['OK', 'Fail', '해당 없음', '부분'],
    meaning: '탐색 조합이 그 variant의 spec(timing 판정 + 설정된 제약: SW 증가 허용 · peak BW · footprint …)을 모두 만족하는지. Fail이면 첫 사유를 행에 표시합니다. 부분 = 일부 조합만 계산된 run.',
    avoid: ['만족 / 불만족', 'pass'], where: '조합 탐색 · power option' },
  { id: 'verified', term: 'sim 검증', family: '판정', states: ['✓', '✗'],
    meaning: '추천 조합을 timeline으로 다시 시뮬레이션해 해석식 결과(power · BW)와 허용 오차 안에서 일치하는지(옆 숫자 = 차이 %). 모델 내부 교차 확인이며 실측 검증이 아닙니다.',
    avoid: ['silicon 검증', '실측 확인'], where: '조합 탐색 검증 열 · 예측 위험 (sim 검증 불일치)' },
  { id: 'eligible', term: 'eligible', family: '판정',
    meaning: 'spec 판정을 통과한 탐색 조합 — 추천과 예측 등록의 후보. eligible이 아닌 조합은 등록할 수 없습니다.',
    avoid: ['등록 가능(같은 뜻으로 섞어 쓰기)'], where: '조합 탐색 요약 · 추천 · 대안 조합 · 레버 선택' },
  { id: 'cpu-fit', term: 'CPU 배치 판정', family: '판정', states: ['충족', '조건부', '대기 미충족', '미충족', '자체 충족'],
    meaning: '다른 cluster · 주파수에 task를 배치했을 때 budget(slack)을 지키는지. 충족 = 우선순위(task_policy)로 같은 CPU 대기까지 넣어도 충족, 조건부 = 자체 실행시간으로는 충족이지만 우선순위가 없어 같은 CPU co-runner를 모두 기다리면 초과, 대기 미충족 = 우선순위를 넣은 대기로 초과, 미충족 = 자체 실행시간으로도 초과, 자체 충족 = 대기를 확인하지 않은 자체 실행시간 판정.',
    where: 'CPU what-if' },
  { id: 'whatif-verdict', term: 'What-if 판정', family: '판정', states: ['가능', '불가', '충족', '미달'],
    meaning: '질문 종류에 따라 단어가 다릅니다: 조건을 바꿔도 되는지는 가능 / 불가, 지금 값이 목표 · 기준을 지키는지는 충족 / 미달.',
    where: '한 조건 바꿔보기 (What-if)' },
  { id: 'calibration-condition', term: '조건 일치', family: '판정', states: ['조건 일치', '참고 비교 (조건 불일치)', '조건 미기록'],
    meaning: '예측과 실측을 같은 조건(해상도 · fps · clock …)에서 잰 것인지. 조건이 다르면 오차를 참고로만 봅니다.',
    where: '예측 ↔ 실측' },
  { id: 'iq', term: '화질 영향', family: '결과', states: ['화질 무손실', 'IQ 평가 필요', '화질 trade (lossy)'],
    meaning: '조합이 화질을 바꾸는지. 무손실 = 무압축 · lossless, IQ 평가 필요 = power option처럼 화질 평가가 필요, 화질 trade = lossy 포함(등록할 때 사유 필요).',
    avoid: ['keep / trade(영문 그대로)'], where: '조합 탐색 후보 표 · 레버 선택' },
  { id: 'baseline', term: 'baseline', family: '기준',
    meaning: '같은 variant의 지금 설정(탐색 전 기본 조합). "baseline 대비"는 추천 조합 − baseline.',
    avoid: ['기준(단독)', 'reference'], where: '조합 탐색 · What-if' },
  { id: 'power-reference', term: '전과제 기준', family: '기준',
    meaning: '과제 정책(review_policy)의 power reference — 이전 과제 같은 variant의 값. "전과제 대비"는 추천 조합 / 전과제 값이며 허용 폭(≤ +n %) 안이면 유지로 봅니다.',
    avoid: ['baseline', 'reference(단독)'], where: '조합 탐색 · 검토 보고서 · 예측 현황' },
  { id: 'anchor', term: '★ 기준 variant', family: '기준',
    meaning: '비교 표에서 다른 행의 Δ를 재는 행(파생 variant는 부모). 정렬과 무관하게 맨 위에 고정됩니다.', avoid: ['baseline'], where: 'Scenario · Compare' },
  { id: 'model-basis', term: '모델 기준', family: '기준',
    meaning: '계산에 쓴 config profile(모델 정의 + 가정값) 버전. 기준이 다르면 결과를 직접 비교하지 않고 경고합니다.', where: 'What-if · 조합 탐색 · 예측 현황' },
  { id: 'prediction', term: '예측', family: '대상',
    meaning: 'variant의 검토 기준으로 등록한 계산 결과. 탐색의 추천값과 구분합니다.', avoid: ['미등록 추천값을 예측이라고 부르기'], where: '예측 현황 · 보고서' },
  { id: 'recommendation', term: '추천', family: '대상',
    meaning: '탐색 run 안에서 eligible 조합 중 과제 정책(기본: 최저 total power)으로 고른 조합. 등록 전에는 예측이 아닙니다.', where: '조합 탐색' },
  { id: 'evidence', term: 'Evidence', family: '대상',
    meaning: '측정 또는 simulation 결과와 그 출처. 합성 측정이나 모델 예측을 물리 측정의 검증으로 보지 않습니다.', where: 'Pipeline · 예측 ↔ 실측' },
  { id: 'assumed', term: '가정값', family: '대상',
    meaning: 'value_source: assumed — 실측 · datasheet 근거 없이 넣은 값(지금 E2600은 offsite fixture). 민감도에서 영향이 큰 가정값부터 확인합니다.', where: '모든 계산 근거 · Library' },
]

export const termById = (id: string) => TERMS.find((t) => t.id === id)
export const termHref = (id: string) => `#/library?tab=terms&sel=${encodeURIComponent(id)}`

/** Search over every field, AND over space-separated words (same rule as the command palette). */
export function termMatches(t: TermEntry, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = [t.term, t.meaning, ...(t.states ?? []), ...(t.avoid ?? []), t.where ?? ''].join(' ').toLowerCase()
  return words.every((w) => hay.includes(w))
}
