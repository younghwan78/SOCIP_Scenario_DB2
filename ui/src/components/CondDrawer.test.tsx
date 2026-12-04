// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { CondDrawer, changedConditions } from './CondDrawer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

it('folds the controls under the summary and counts the conditions off the default', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const onToggle = vi.fn()
  const draw = (open: boolean, changed: string[] = []) => act(async () => root.render(
    <CondDrawer open={open} onToggle={onToggle} changed={changed} summary={<span className="sum">FHD 30fps · mean</span>}>
      <div className="controls">controls</div>
    </CondDrawer>))
  await draw(false)
  const btn = host.querySelector<HTMLButtonElement>('button.cond-toggle')!
  const body = host.querySelector<HTMLElement>('#cond-drawer-body')!
  expect(host.querySelector('section')?.getAttribute('aria-label')).toBe('계산 조건')
  expect(btn.getAttribute('aria-expanded')).toBe('false')
  expect(btn.getAttribute('aria-controls')).toBe('cond-drawer-body')
  expect(body.hidden).toBe(true) // the controls stay mounted, only hidden
  expect(body.querySelector('.controls')).not.toBeNull()
  expect(host.querySelector('.sum')?.textContent).toBe('FHD 30fps · mean')
  expect(host.querySelector('.cond-n')).toBeNull()
  expect(btn.title).toBe('조건 controls 펼치기')
  await act(async () => btn.click())
  expect(onToggle).toHaveBeenCalledTimes(1)

  await draw(true, ['EIS on', 'SW margin 30%'])
  expect(btn.getAttribute('aria-expanded')).toBe('true')
  expect(body.hidden).toBe(false)
  expect(host.querySelector('.cond-n')?.textContent).toBe('기본 외 2')
  expect(btn.title).toBe('조건 controls 접기\n기본과 다른 조건: EIS on · SW margin 30%')
  act(() => root.unmount())
})

it('lists only the conditions that differ from the default', () => {
  const base = { statistic: 'mean', defaultStatistic: 'mean', eis: 'auto', scale: 1, cpuModel: 'flat', throughput: undefined, margin: 0.25, offBasisProfile: null, measured: false, powerParams: '' }
  expect(changedConditions(base)).toEqual([])
  expect(changedConditions({ ...base, statistic: 'p95', eis: 'on', scale: 1.2, cpuModel: 'measured', throughput: 'pipelined', margin: 0.3, offBasisProfile: 'cfg-a', measured: true, powerParams: 'pp-2' }))
    .toEqual(['SW 통계 p95', 'EIS on', '차기 SW ×1.2', 'CPU 측정 profile', '처리량 pipeline (buffer)', 'SW margin 30%', 'profile cfg-a', '실측 입력', 'power params pp-2'])
  expect(changedConditions({ ...base, throughput: 'stage' })).toEqual(['처리량 stage 1 frame'])
  expect(changedConditions({ ...base, margin: 0.25 + 1e-12 })).toEqual([]) // float noise is not a change
})
