// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { Ctx } from '../App'
import { provenanceApi, type ModelStatus } from '../lib/provenance'
import { ModelStatusChip, basisText, statusRows } from './ModelStatusChip'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
afterEach(() => vi.restoreAllMocks())

const basis = {
  label: 'cfg · pmp2 · e15', key: 'k1', recorded: true, predictions: 67, config_profile_ref: null, power_params_ref: 'pp-e2600',
  dvfs_table_ref: 'dvfs-e2600-sample', engine_rev: 'arch-exploration/15', config_version: null, power_params_version: 2,
}
const status: ModelStatus = {
  engine_rev: 'arch-exploration/15', project_ref: 'proj-x',
  predictions: { current: 67, stale_engine: 0, engines: { 'arch-exploration/15': 67 } },
  dvfs: [{ ref: 'dvfs-e2600-sample', sample: true, predictions: 67 }],
  measurements: { real: 1, synthetic: 74, empty: 9 },
  lineage: { power_model: 'v2-vf', bw_power_model: 'mif-linear' },
  bases: [basis], sw: [{ label: '정의값', predictions: 67 }],
}
const ctx = { project: 'proj-x', projects: [{ id: 'proj-x', soc: 'Exynos2600', board: 'SM-S947B', name: '', scenarios: 13, variants: 212 }] } as unknown as Ctx
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

it('spells out the short basis label', () => {
  expect(basisText(basis)).toBe('config 기본 · power params v2 · engine 15')
  expect(basisText({ ...basis, config_profile_ref: 'cfg-e2600' })).toBe('config 버전 미기록 · power params v2 · engine 15')
  expect(basisText({ ...basis, code: 'B1', config_profile_ref: 'cfg-e2600', config_version: 3, power_params_ref: null })).toBe('B1 · config v3 · power params 기본 · engine 15')
  expect(basisText({ ...basis, recorded: false })).toBe('설정 미기록 (이전 engine run) · engine 15')
  expect(basisText({ ...basis, engine_rev: null })).toBe('config 기본 · power params v2 · engine 미기록')
  expect(basisText({ ...basis, engine_rev: 'dev-build' })).toBe('config 기본 · power params v2 · engine dev-build')
})

it('turns the status bar items into labelled rows', () => {
  const rows = statusRows({ ...status, predictions: { ...status.predictions, stale_engine: 3 } }, 'proj-x')
  expect(rows.map((r) => [r.key, r.label, r.level])).toEqual([
    ['dvfs', 'DVFS table', 'warn'], ['meas', '측정 (전력 근거)', 'ok'], ['pred', '예측 기준', 'warn'], ['sw', 'SW 시간', 'info'], ['model', 'engine', 'info']])
  const by = Object.fromEntries(rows.map((r) => [r.key, r]))
  expect(by.dvfs.value).toBe('SAMPLE 1/1')
  expect(by.dvfs.href).toBe('#/library?project=proj-x')
  expect(by.meas.value).toBe('capture 실측 1 · 합성 74 · 전력 없음 9')
  expect(by.pred.value).toBe('config 기본 · power params v2 · engine 15 · 67건 · 이전 engine 3건 (재탐색 필요)')
  expect(by.pred.detail).toBe('config 기본 · pp-e2600 · dvfs-e2600-sample · arch-exploration/15')
  expect(by.sw.value).toBe('정의값 (실측 아님) · 67건')
  expect(by.model.value).toBe('arch-exploration/15 · v2-vf · mif-linear')
  // an API without bases: the bar's own prediction text, no SW row
  const plain = statusRows({ ...status, bases: undefined, sw: undefined })
  expect(plain.map((r) => r.key)).toEqual(['dvfs', 'meas', 'pred', 'model'])
  expect(plain.find((r) => r.key === 'pred')?.value).toBe('등록 예측 67')
})

it('shows the worst level on the chip and the rows in its popover; Esc closes it back to the chip', async () => {
  const spy = vi.spyOn(provenanceApi, 'modelStatus').mockResolvedValue(status)
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => root.render(<ModelStatusChip ctx={ctx} />))
  await settle()
  expect(spy).toHaveBeenCalledWith('proj-x')
  const chip = host.querySelector<HTMLButtonElement>('button.ms-chip')!
  expect(chip.disabled).toBe(false)
  expect(chip.getAttribute('aria-label')).toBe('모델 상태 — 확인 필요 1건')
  expect(chip.querySelector('.ms-chip-n')?.textContent).toBe('1')
  expect(chip.title).toContain('DVFS table: SAMPLE 1/1')
  await act(async () => chip.click())
  const pop = document.querySelector('[role="dialog"][aria-label="모델 상태"]')!
  expect(chip.getAttribute('aria-expanded')).toBe('true')
  expect(pop.textContent).toContain('Exynos2600 · SM-S947B')
  expect([...pop.querySelectorAll('.ms-row dt')].map((d) => d.textContent)).toEqual(['DVFS table', '측정 (전력 근거)', '예측 기준', 'SW 시간', 'engine'])
  expect(pop.querySelector('.ms-row.warn a')?.getAttribute('href')).toBe('#/library?project=proj-x')
  await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(document.activeElement).toBe(chip)
  act(() => root.unmount())
  host.remove()
})

it('renders nothing when the status cannot be read', async () => {
  vi.spyOn(provenanceApi, 'modelStatus').mockRejectedValue(new Error('500'))
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<ModelStatusChip ctx={ctx} />))
  await settle()
  expect(host.innerHTML).toBe('')
  act(() => root.unmount())
})
