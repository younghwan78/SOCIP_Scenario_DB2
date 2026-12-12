import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { DARK_GANTT, STAGE_COLOR, SW_COLOR, type TimingReport } from '../lib/timingBudget'
import { frameHue, frameSliceStyle } from '../lib/timeline'
import { Gantt } from './TimingCharts'

it('keeps the frame hue and SW pattern while making dark software slices distinct', () => {
  for (const f of [0, 1, 2, 3, 4, 5]) {
    const sw = frameSliceStyle(f, 'SW', true)
    expect(sw.fill).toContain(`hsl(${frameHue(f)} `)
    expect(sw.fill).not.toBe(frameSliceStyle(f, 'SW').fill)
    expect(sw.stroke).not.toBe(frameSliceStyle(f, 'RT', true).stroke)
    expect(sw.pattern).toBe('sw')
    expect(sw.dash).toBe('3 2')
  }
})

it('applies the Gantt palette without moving bars or changing frame boundaries', () => {
  const report = { timeline: [
    { node: 'byrp', stage: 'rt', type: 'hw', frame: 0, start_ms: 0, end_ms: 8 },
    { node: 'eis', stage: 'output', type: 'sw', frame: 1, start_ms: 40, end_ms: 45 },
  ], intervals: { tolerance: .001 }, fps: 30, period_ms: 1000 / 30 } as TimingReport
  const render = (dark: boolean) => renderToStaticMarkup(<Gantt report={report} detail dark={dark} />)
  const light = render(false), dark = render(true)
  expect(light).not.toContain('data-ink')
  expect(dark).toContain('data-ink="gantt"')
  for (const color of [STAGE_COLOR.rt, SW_COLOR]) expect(light).toContain(color)
  for (const color of [DARK_GANTT.rt, DARK_GANTT.sw]) expect(dark).toContain(color)
  const geometry = (html: string) => html.match(/<svg.*?<\/svg>/)?.[0].replace(/fill="[^"]+"/g, '')
  expect(geometry(light)).toContain('stroke-dasharray="4 3"')
  expect(geometry(dark)).toEqual(geometry(light))
})
