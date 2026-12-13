// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { Ctx } from '../App'
import type { ReportMeta } from '../lib/archExplore'

const snap = (rows: [string, number, boolean][]) => ({ scenarios: rows.map(([v, total, ok]) => ({ variant_id: v, scenario_id: 'uc-cam', fps: 30, spec_ok: ok, power: { total_mw: total, cpu_mw: total / 2, hw_mw: total / 4, bw_mw: total / 4 } })) })
vi.mock('../lib/reportSnapshot', async (orig) => {
  const real = await orig<typeof import('../lib/reportSnapshot')>()
  return { ...real, reportSnapshotApi: { detail: vi.fn(async (id: string) => ({ id, snapshot: id === 'RPT-new'
    ? snap([['v1', 600, true], ['v2', 300, true], ['v3', 90, true]])
    : snap([['v1', 500, true], ['v2', 300, true]]) })) } }
})
const { ReportSnapshotPanel } = await import('./ReportSnapshot')

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const meta = (id: string, at: string) => ({ id, title: id, status: 'draft', scope: 'project', project_ref: 'proj', generated_at: at, run_ids: [] }) as unknown as ReportMeta

it('R-4 table and R-3 comparison: the older report of the same project is A, only changed variants by default', async () => {
  const navigate = vi.fn()
  const host = document.createElement('div'); document.body.appendChild(host)
  const root = createRoot(host)
  const reports = [meta('RPT-new', '2026-12-05T00:00'), meta('RPT-old', '2026-12-01T00:00')]
  await act(async () => { root.render(<ReportSnapshotPanel report={reports[0]} reports={reports} ctx={{ navigate } as unknown as Ctx} />) })
  await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  const variants = host.querySelector('section[aria-label^="보고서 안 variant"]')!
  expect(variants.querySelectorAll('tbody tr')).toHaveLength(3)
  const compare = host.querySelector('section[aria-label="보고서 비교 (A ↔ B)"]')!
  expect(compare.querySelector<HTMLSelectElement>('select')!.value).toBe('RPT-old')
  const changed = [...compare.querySelectorAll('tbody tr')].map((tr) => tr.textContent ?? '').filter((t) => t.includes('v'))
  expect(changed.some((t) => t.includes('v1') && t.includes('+100.0'))).toBe(true)
  expect(changed.some((t) => t.includes('v3') && t.includes('B에만'))).toBe(true)
  expect(changed.some((t) => t.startsWith('v2'))).toBe(false)
  act(() => { (variants.querySelector('tbody tr') as HTMLElement).click() })
  expect(navigate).toHaveBeenCalledWith('timing', expect.objectContaining({ scenario: 'uc-cam' }))
  act(() => root.unmount()); host.remove()
})

it('R-3: a pick made for another report never turns into comparing the open report with itself', async () => {
  const host = document.createElement('div'); document.body.appendChild(host)
  const root = createRoot(host)
  const reports = [meta('RPT-new', '2026-12-05T00:00'), meta('RPT-old', '2026-12-01T00:00'), meta('RPT-mid', '2026-12-03T00:00')]
  const ctx = { navigate: vi.fn() } as unknown as Ctx
  const select = () => host.querySelector<HTMLSelectElement>('section[aria-label="보고서 비교 (A ↔ B)"] select')!
  // Without a key the panel stays mounted when the open report changes, as an unkeyed parent would leave it.
  await act(async () => { root.render(<ReportSnapshotPanel report={reports[0]} reports={reports} ctx={ctx} />) })
  await act(async () => { select().value = 'RPT-mid'; select().dispatchEvent(new Event('change', { bubbles: true })) })
  expect(select().value).toBe('RPT-mid')
  const { reportSnapshotApi } = await import('../lib/reportSnapshot')
  const detail = vi.mocked(reportSnapshotApi.detail)
  detail.mockClear()
  await act(async () => { root.render(<ReportSnapshotPanel report={reports[2]} reports={reports} ctx={ctx} />) })
  await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  // B is RPT-mid now; A falls back to the older report of the same project, never RPT-mid itself
  expect(detail.mock.calls.map(([id]) => id)).toContain('RPT-old')
  expect(select().value).toBe('RPT-old')
  act(() => root.unmount()); host.remove()
})
