// D-1 (12-01 4a): values the screen computes itself with a copy of an engine / report rule. The server and the
// frozen report remain the source of truth; these badges say so where such a value is shown, so a reader who sees
// a different number in the report knows which one to trust.
export type UiRule = 'risk' | 'judgePower' | 'stageSlack' | 'batteryMa'

export const UI_RULES: Record<UiRule, { label: string; what: string; differs: string }> = {
  risk: {
    label: '화면 계산',
    what: '예측 위험도(성능 · 소비전류 · 신뢰도)는 화면이 예측 현황 표에서 계산합니다 (predRisk.assessRisk · minSlackPct).',
    differs: '보고서의 위험 규칙(reporting/risk_rules)과 기준이 따로 있고, SW 여유는 공유 CPU 부하를 빼고 pipeline 기준으로 셉니다. 보고서 값이 우선입니다.',
  },
  judgePower: {
    label: '화면 계산',
    what: '기준 대비 전력 판정은 서버 규칙(services/review.judge_power)을 화면이 복사해 계산합니다.',
    differs: '서버 판정과 다르게 보이면 서버(검토 · 보고서) 값이 우선입니다.',
  },
  stageSlack: {
    label: '화면 계산',
    what: 'stage별 여유(slack)는 서버 규칙을 화면이 복사해 계산합니다 (timingBudget.stageSlack).',
    differs: '서버 판정과 다르게 보이면 서버 timing 판정이 우선입니다.',
  },
  batteryMa: {
    label: '화면 계산',
    what: 'mA는 화면이 AP 예측 전력(mW)을 배터리 전압 · 효율로 나눠 계산한 AP 전류입니다 (battery.maText).',
    differs: '보고서의 지속 전류는 공통 소모(base)를 더한 "AP + 공통" 값이라 이 값보다 큽니다.',
  },
}

export const uiRuleText = (rule: UiRule) => `${UI_RULES[rule].what} ${UI_RULES[rule].differs}`
