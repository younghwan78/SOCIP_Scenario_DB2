// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import * as api from '../lib/api'
import type { WhatIfTargets } from '../lib/scenarioWhatIf'
import { ReviewSurface, type Surface } from './ReviewSurface'
import WhatIfConversation from './WhatIfConversation'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
afterEach(() => { vi.restoreAllMocks(); sessionStorage.clear() })
const scope = { project_ref: 'proj-sm-s947b', scenario_id: 'uc-cam-recording-e2600', variant_id: 'cam-rec-r1-uhd120' }
const basis = { model: scope, baseline_hash: 'a'.repeat(64), analysis_hash: 'b'.repeat(64), limitations: [] }
const surface: Surface = { version: '1.0', createSurface: { surfaceId: 'review', catalogId: 'urn:scenariodb:review:1',
  components: [{ id: 'root', component: 'Column', children: ['bar'] }, { id: 'bar', component: 'Bars', title: '전력',
    rows: [{ source: '기준', label: '모델', value: 200, unit: 'mW', ref: '1:base.modeled_power_mw' }] }] } }

it('restores the transcript, preserves surfaces, and sends the next turn with the pinned scope', async () => {
  const host = document.createElement('div'), root = createRoot(host)
  document.body.append(host)
  const turn = { seq: 1, id: 'first', basis, state: 'done', question: '처리량은?', created: new Date().toISOString(),
    answer: { text: '<img src=x>', surface, suggestions: ['표로 보여줘'] } }
  const thread = { id: 'saved', title: '테스트', revision: 1, turns: [turn] }
  const path = '/conversations/' + scope.project_ref
  vi.spyOn(api, 'getJson').mockImplementation(async url => url === path ? [thread] : thread)
  const post = vi.spyOn(api, 'postJson').mockResolvedValue({})
  const show = async (hash: string) => {
    const targets = { ...scope, baseline_hash: hash, analysis_hash: basis.analysis_hash } as WhatIfTargets
    await act(async () => root.render(<WhatIfConversation scope={scope} model={{}} refresh={() => {}} targets={targets} />))
  }
  await show(basis.baseline_hash)
  expect(host.querySelectorAll('article')).toHaveLength(1)
  expect(host.querySelector('img')).toBeNull()
  expect(host.querySelector('.rv-chart')?.textContent).toContain('200 mW')
  await show('d'.repeat(64))
  const click = async (label: string) => {
    const btn = [...host.querySelectorAll('button')].find(b => b.textContent === label)!
    await act(async () => btn.click())
  }
  await click('표로 보여줘')
  await click('보내기 ↑')
  expect(post).not.toHaveBeenCalled()
  await click('현재 기준으로 이어 묻기')
  await click('보내기 ↑')
  expect(post).toHaveBeenCalledWith(path + '/saved/messages', expect.objectContaining({
    question: '표로 보여줘', revision: 1, model: scope, baseline_hash: 'd'.repeat(64),
  }))
  await act(async () => root.unmount())
  host.remove()
})

it('does not execute unknown components or load remote catalogs', async () => {
  const host = document.createElement('div'), root = createRoot(host)
  const custom = structuredClone(surface)
  custom.createSurface.components[1].component = 'Html'
  await act(async () => root.render(<ReviewSurface surface={custom} />))
  expect(host.querySelector('table')).toBeTruthy()
  custom.createSurface.catalogId = 'https://untrusted.invalid'
  await act(async () => root.render(<ReviewSurface surface={custom} />))
  expect(host.querySelector('table')).toBeNull()
  await act(async () => root.unmount())
})
