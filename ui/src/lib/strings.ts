// D-11: shared UI text that more than one place shows. PAGE_PURPOSE is the "이 화면에서 하는 일" line next to each
// screen title (and in the command palette): what the screen answers, so a first-time reader knows where they are.
import type { Page } from './route'

export const PAGE_PURPOSE: Record<Page, string> = {
  home: '과제 · scenario 현황과 바로가기.',
  explorer: '한 scenario의 variant를 한 표에서 보고 ★ 기준 variant와 값(power · BW · timing)을 비교합니다.',
  matrix: '모든 scenario × variant의 등록 예측, timing 판정, 실측 여부를 한눈에 봅니다.',
  pipeline: '한 variant의 IP graph · DMA · sequence와 simulation 입력을 확인합니다.',
  behavior: 'full-stack trace(App ~ HW)로 한 variant가 frame마다 어떻게 동작하는지 설명합니다. 계산 입력은 Pipeline에 있습니다.',
  compare: '고른 variant들(과제가 달라도)의 KPI · timing · 근거를 나란히 비교합니다.',
  timing: '한 variant가 지금 clock으로 RT 출력 간격 · stage 예산을 맞추는지(Timing 판정)와 필요한 clock을 봅니다.',
  'timing-fleet': '과제의 모든 variant의 Timing 판정과 필요한 clock을 한 표에서 봅니다.',
  explore: '압축 · DVFS · SW 배치 조합을 범위로 탐색해 spec을 지키는 최저 power 조합을 찾고, 골라서 예측으로 등록합니다.',
  predictions: '등록된 예측의 현황 · 위험 · 신선도: 고객 성능 · 발열 목표를 위협하는 항목부터 봅니다.',
  reports: 'spec 단계 Architecture 검토 보고서를 만들고, 보고서끼리 variant 값 변화를 비교합니다.',
  calibration: '예측과 실측의 차이를 category별로 봅니다. 조건이 다른 측정은 참고 비교로 따로 표시합니다.',
  cpu: '측정한 frame profile을 EAS · schedutil로 재현하고, cluster 배치 · 주파수를 바꿨을 때 budget과 전력을 봅니다.',
  whatif: '한 variant에서 조건 하나(해상도 · fps · mode · 압축 …)를 바꾸면 power · BW · timing이 어떻게 달라지는지 봅니다.',
  library: '예측 · 탐색 계산에 쓰는 IP · DVFS · 압축 · sensor · SW timing 입력값과 출처, 그리고 판정 용어.',
  settings: 'API 연결 · 기록자 ID · 화면 설정.',
  design: '개발용: 공용 부품과 token 카탈로그.',
}
