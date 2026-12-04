import { expect, it } from 'vitest'
import { compareCriteria, compareRisks, compareRows, scenarioRows, type Snapshot } from './reportSnapshot'

const row = (variant: string, total: number, cpu: number, hw: number, bw: number, extra: object = {}) =>
  ({ variant_id: variant, scenario_id: 'uc-cam', fps: 30, spec_ok: true, power: { total_mw: total, cpu_mw: cpu, hw_mw: hw, bw_mw: bw }, ...extra })
const A: Snapshot = {
  scenarios: [row('v1', 500, 100, 300, 100), row('v2', 800, 200, 400, 200), row('gone', 100, 10, 80, 10)],
  criteria: { fps: { ok: 3, total: 3 }, power: { ok: 1, over: 0, total: 1 } },
  conclusion: { risks: [{ title: 'DVFS table SAMPLE' }] },
  risk_register: [{ key: 'power_over_reference', title: '전력 초과', status: 'open' }, { key: 'old', title: '해소될 risk', status: 'open' }],
}
const B: Snapshot = {
  scenarios: [row('v1', 770, 370, 300, 100), row('v2', 800, 200, 400, 200, { spec_ok: false }), row('new', 50, 5, 40, 5)],
  criteria: { fps: { ok: 2, total: 3 }, power: { ok: 0, over: 1, total: 1 } },
  conclusion: { risks: [{ title: 'DVFS table SAMPLE' }, { title: 'spec 미달 1/3' }] },
  risk_register: [{ key: 'power_over_reference', title: '전력 초과', status: 'open' }, { key: 'fps', title: 'fps 미달', status: 'open' }],
  unknown_future_key: { anything: true },
}

it('R-4: rows are the stored values; a missing or odd field reads null, not a crash', () => {
  const rows = scenarioRows({ scenarios: [row('v1', 1, 2, 3, 4), { variant_id: 'x', scenario_id: 's', power: null, fps: 'n/a' } as never] })
  expect(rows[0]).toMatchObject({ total_mw: 1, cpu_mw: 2, hw_mw: 3, bw_mw: 4, fps: 30, spec_ok: true })
  expect(rows[1]).toMatchObject({ total_mw: null, fps: null, spec_ok: null, reasons: [] })
  expect(scenarioRows(null)).toEqual([])
})

it('R-3: B − A per part, the part that moved most and its ratio, one-sided variants, spec changes', () => {
  const rows = compareRows(A, B)
  const v1 = rows.find((r) => r.variant_id === 'v1')!
  expect(v1).toMatchObject({ d_total: 270, d_cpu: 270, d_hw: 0, d_bw: 0, driver: 'cpu', only: null })
  expect(v1.ratio).toBeCloseTo(3.7)
  expect(rows.find((r) => r.variant_id === 'v2')).toMatchObject({ d_total: 0, driver: null, spec_changed: true })
  expect(rows.find((r) => r.variant_id === 'gone')?.only).toBe('a')
  expect(rows.find((r) => r.variant_id === 'new')?.only).toBe('b')
})

it('R-3: risks new / resolved by key, criteria and conclusion lines side by side', () => {
  const r = compareRisks(A, B)
  expect(r.added.map((x) => x.key)).toEqual(['fps'])
  expect(r.resolved.map((x) => x.key)).toEqual(['old'])
  expect(r.kept.map((x) => x.key)).toEqual(['power_over_reference'])
  const c = compareCriteria(A, B)
  expect(c.rows[0]).toEqual({ label: '① fps 만족', a: '3 / 3', b: '2 / 3' })
  expect(c.conclusionAdded).toEqual(['spec 미달 1/3'])
  expect(c.conclusionDropped).toEqual([])
})
