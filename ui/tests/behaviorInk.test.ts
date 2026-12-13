import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FRAME_HUES, frameSliceStyle, FULLSTACK_GROUPS, independentStyle, INDEPENDENT_STYLE } from '../src/lib/timeline'
import { HANDOFF } from '../src/components/TimelineView'

// read from disk: Vitest does not load CSS sources (see tests/replay.ts)
const read = (p: string) => readFileSync(resolve(process.cwd(), 'src', p), 'utf-8')
const inkCss = read('components/BehaviorInk.css') + read('pages/DiagramTheme.css')
const mapped = (hex: string) => new RegExp(`(fill|stroke)="${hex}"`, 'i').test(inkCss)
const hexes = (text: string) => [...new Set(text.match(/(?<!&)#(?:[0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})(?![-\w])/g) ?? [])] // not ids such as url(#cad-ah)
/** Fallbacks for a layer the palette does not know (never drawn for the six full-stack layers). */
const UNMAPPED_OK = new Set(['#ccc', '#bbb', '#8C8574'])

describe('Behavior dark diagram (data-ink="behavior")', () => {
  it('every hand-off arrow colour has a dark mapping for the line and its arrowhead', () => {
    for (const { color } of Object.values(HANDOFF)) {
      expect(inkCss, `stroke ${color}`).toMatch(new RegExp(`\\[stroke="${color}" i\\]`))
      expect(inkCss, `fill ${color}`).toMatch(new RegExp(`\\[fill="${color}" i\\]`))
    }
  })
  it('every colour the Processing flow and the Cadence map draw is recoloured', () => {
    const behavior = read('pages/Behavior.tsx')
    const cadenceMap = behavior.slice(behavior.indexOf('function CadenceMap'), behavior.indexOf('// ---------------------------------------------------------------- Processing flow'))
    const used = [...hexes(read('components/HandoffView.tsx')), ...hexes(cadenceMap)].filter((h) => !UNMAPPED_OK.has(h))
    expect(used.filter((h) => !mapped(h))).toEqual([])
  })
  it('full-stack bars: HW stays the brightest, software layers recede, each with its own label ink', () => {
    // relative luminance of an hsl() fill (HSL lightness alone would rank a 56 % gold below a 76 % violet)
    const lum = (s: string) => {
      const [h, sat, l] = /^hsl\((\d+) (\d+)% (\d+)%\)$/.exec(s)!.slice(1).map(Number)
      const a = (sat / 100) * Math.min(l / 100, 1 - l / 100), k = (n: number) => (n + h / 30) % 12
      const ch = (n: number) => { const v = l / 100 - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }
      return .2126 * ch(0) + .7152 * ch(8) + .0722 * ch(4)
    }
    for (const f of FRAME_HUES.keys()) {
      const hw = frameSliceStyle(f, 'HW', true)
      for (const g of FULLSTACK_GROUPS.filter((x) => x !== 'HW')) {
        const sw = frameSliceStyle(f, g, true)
        expect((lum(hw.fill) + .05) / (lum(sw.fill) + .05), `f${f} ${g}`).toBeGreaterThan(3)
        expect(sw.ink).not.toBe(hw.ink)
      }
    }
    expect(independentStyle(true).ink).toBeDefined()
    // own-cadence work: a hue-less grey, so it never reads as one of the frame colours
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(independentStyle(true).fill.slice(i, i + 2), 16))
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(6)
    expect(independentStyle(false)).toBe(INDEPENDENT_STYLE)
  })
  it('dark frame colours: no green, cyan or blue; neighbouring frames never share a hue', () => {
    const hue = (s: string) => Number(/^hsl\((\d+) /.exec(s)![1])
    const frames = Array.from({ length: 8 }, (_, f) => f)
    for (const f of frames) for (const g of FULLSTACK_GROUPS) {
      const h = hue(frameSliceStyle(f, g, true).fill)
      expect(h < 75 || h > 255, `f${f} ${g} hue ${h}`).toBe(true)
    }
    for (const f of frames) expect(hue(frameSliceStyle(f + 1, 'HW', true).fill)).not.toBe(hue(frameSliceStyle(f, 'HW', true).fill))
  })
  it('light bars are unchanged (frozen fingerprints)', () => {
    expect(frameSliceStyle(0, 'HW')).toEqual({ fill: 'hsl(212 70% 48%)', stroke: 'hsl(212 60% 30%)', text: '#FFFFFF', pattern: null })
    expect(frameSliceStyle(1, 'HAL')).toEqual({ fill: 'hsl(26 62% 76%)', stroke: 'hsl(26 55% 38%)', text: '#1F2430', pattern: null })
  })
})
