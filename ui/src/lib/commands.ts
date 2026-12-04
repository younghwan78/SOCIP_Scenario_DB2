// D-5 command palette: the item model and the match / rank rule (pure, so it is tested without a screen).

export type CommandGroup = '동작' | '고정' | '저장된 보기' | '최근' | '화면' | 'Variant' | 'Scenario' | '보고서' | 'IP'
export const GROUP_ORDER: CommandGroup[] = ['동작', '고정', '저장된 보기', '최근', '화면', 'Variant', 'Scenario', '보고서', 'IP']

export interface Command {
  id: string
  group: CommandGroup
  label: string
  /** second line: id, path, what it does */
  detail?: string
  /** extra words that match but are not shown (English / Korean names, ids) */
  keywords?: string
  /** navigation target; such items can be pinned */
  hash?: string
  run: () => void
  /** shown only when the query is empty (e.g. recent) or only when typing (e.g. 3,000 variants) */
  when?: 'empty' | 'query'
}

const norm = (s: string) => s.toLowerCase().normalize('NFC')

/** Every space-separated word must occur (AND, as in the Variant picker); a word at the start of the label or of a
 * word in it ranks higher, an exact label match highest. Returns null when it does not match. An action's detail
 * (e.g. the current view's name on "pin this view") is not searched, so typing a screen name finds the screen. */
export function matchScore(c: Command, query: string): number | null {
  const words = norm(query).split(/\s+/).filter(Boolean)
  if (!words.length) return 0
  const label = norm(c.label), hay = `${label} ${c.group === '동작' ? '' : norm(c.detail ?? '')} ${norm(c.keywords ?? '')}`
  let score = 0
  for (const w of words) {
    const at = hay.indexOf(w)
    if (at < 0) return null
    if (label === w) score += 100
    else if (label.startsWith(w)) score += 40
    else if (new RegExp(`(^|[\\s·:/_-])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(label)) score += 20
    else if (label.includes(w)) score += 10
    else score += 2
  }
  return score
}

/** Filter, rank and cap: groups keep their order, items inside a group go by score; at most `perGroup` per group. */
export function rankCommands(all: Command[], query: string, perGroup = 8): Command[] {
  const q = query.trim()
  const out: Command[] = []
  for (const g of GROUP_ORDER) {
    const hits = all.filter((c) => c.group === g && (q ? c.when !== 'empty' : c.when !== 'query'))
      .map((c) => ({ c, s: matchScore(c, q) })).filter((x): x is { c: Command; s: number } => x.s !== null)
      .sort((a, b) => b.s - a.s)
    out.push(...hits.slice(0, perGroup).map((x) => x.c))
  }
  return out
}
