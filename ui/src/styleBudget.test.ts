import { describe, expect, it } from 'vitest'
import budget from './styleBudget.json'

/** X-08 (U-06 follow-up, ported from #152 with the V-06 · V-08 token move): inline styles and colour literals may
 * only go down. Each .tsx file has a ceiling of ``style={{`` occurrences (a new file: 0) and the colour literals of
 * all .tsx files have one total ceiling. After moving styles to classes / tokens (tokens.css: --fs-*, --ctl-*,
 * --good-* · --bad-* · --warn-* · --info-*), lower the numbers in styleBudget.json (the failure message prints the
 * current counts). */
const files = import.meta.glob('./**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const source = Object.entries(files).filter(([p]) => !p.includes('.test.'))
const tsFiles = import.meta.glob('./**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const code = [...source, ...Object.entries(tsFiles).filter(([p]) => !p.includes('.test.'))]

const count = (text: string, re: RegExp) => (text.match(re) ?? []).length
/** title= on an HTML / SVG element (the tooltip attribute), not a component prop such as <Card title=…>: the nearest
 * opening tag before the match decides (lower-case = DOM element). */
function htmlTitles(text: string): number {
  let n = 0
  for (const m of text.matchAll(/\btitle=[{"]/g)) {
    const tags = [...text.slice(Math.max(0, m.index - 4000), m.index).matchAll(/<([A-Za-z][\w.]*)/g)]
    const tag = tags[tags.length - 1]?.[1]
    if (tag && /^[a-z]/.test(tag)) n++
  }
  return n
}
const INLINE = /style=\{\{/g
// hex colours (3 / 4 / 6 / 8 digits, not an HTML entity like &#123;) and rgb() / rgba()
const COLOUR = /(?<!&)#(?:[0-9A-Fa-f]{8}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{3,4})\b|rgba?\(/g

describe('style budget (X-08)', () => {
  it('no file adds inline styles', () => {
    const over = source.map(([p, t]) => [p.replace(/^\.\//, ''), count(t, INLINE)] as const)
      .filter(([p, n]) => n > ((budget.inline as Record<string, number>)[p] ?? 0))
    expect(over, `inline style ceiling exceeded (style={{ count): ${JSON.stringify(Object.fromEntries(over))}`).toEqual([])
  })
  it('lists only files that exist', () => {
    const known = new Set(source.map(([p]) => p.replace(/^\.\//, '')))
    expect(Object.keys(budget.inline).filter((k) => !known.has(k)), 'styleBudget.json names files that no longer exist').toEqual([])
  })
  it('colour literals do not grow', () => {
    const total = source.reduce((n, [, t]) => n + count(t, COLOUR), 0)
    expect(total, `colour literals in .tsx: ${total} (ceiling ${budget.colour_literals})`).toBeLessThanOrEqual(budget.colour_literals)
  })
  // D-1 / D-3 ratchets (12-04 review): numbers go through lib/format.ts, font sizes through tokens, explanations through
  // Hint / InfoTip instead of title= (not reachable by keyboard or touch). Lower these after each migration.
  it('.toFixed( does not grow (use lib/format.ts)', () => {
    const n = code.filter(([p]) => p !== './lib/format.ts').reduce((s, [, t]) => s + count(t, /\.toFixed\(/g), 0)
    expect(n, `.toFixed( in src: ${n} (ceiling ${budget.to_fixed})`).toBeLessThanOrEqual(budget.to_fixed)
  })
  it('inline fontSize literals do not grow (use --fs-* tokens / .t-* classes)', () => {
    const n = source.reduce((s, [, t]) => s + count(t, /fontSize:\s*['"]?\d/g), 0)
    expect(n, `inline fontSize in .tsx: ${n} (ceiling ${budget.inline_font_size})`).toBeLessThanOrEqual(budget.inline_font_size)
  })
  it('title= attributes do not grow (use Hint / InfoTip)', () => {
    const n = source.reduce((s, [, t]) => s + htmlTitles(t), 0)
    expect(n, `title= in .tsx: ${n} (ceiling ${budget.title_attr})`).toBeLessThanOrEqual(budget.title_attr)
  })
})
