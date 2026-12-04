// "화면 계산" badge (D-1): marks a value the UI computes with a copy of an engine / report rule (lib/uiRules.ts).
// Same look family as the provenance badges (.prov); the explanation is a Hint (keyboard / touch reachable).
import { Hint } from '../Hint'
import { UI_RULES, uiRuleText, type UiRule } from '../../lib/uiRules'

export function UiCalcBadge({ rule }: { rule: UiRule }) {
  return <Hint text={uiRuleText(rule)} label={`${UI_RULES[rule].label}: 설명`}>
    <span className="prov prov-uicalc">{UI_RULES[rule].label}</span>
  </Hint>
}
