// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Ctx } from '../App'
import { ReportsPage } from './Reports'
import { archApi, type ReportMeta } from '../lib/archExplore'
import { ReportToc, currentSection, frameDocument, readSections } from '../components/ReportToc'
import { sortReports, staleText } from '../components/ReportList'
import { stripCommonPrefix } from '../lib/idLabels'

vi.mock('../components/CandidateReview', () => ({ CandidateReview: () => null }))
vi.mock('../components/RiskRegister', () => ({ RiskRegisterCard: () => null }))
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let host: HTMLDivElement, root: ReturnType<typeof createRoot>
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks() })

const report = (id: string, over: Partial<ReportMeta> = {}): ReportMeta => ({
  id, title: `title ${id}`, status: 'draft', target_soc_ref: null, project_ref: 'p', scenario_type: 'x', run_ids: ['run-1'],
  dvfs_table_ref: null, engine_rev: 'arch-exploration/15', html_sha256: 'a'.repeat(64), generated_by: null,
  generated_at: '2026-12-01T10:00:00', spec_ok: 3, explored: 4, scope: 'project', ...over })

const reportDoc = () => {
  const doc = document.implementation.createHTMLDocument('report')
  doc.body.innerHTML = `<header><h1>Report</h1></header>
    <section id='s1'><h2>① 검토 요약</h2><p>a</p></section>
    <section id='s2'><h2>② 결론</h2><p>b</p></section>
    <section id='nohead'><p>no heading</p></section>
    <section id='s3'><h2>③ 사내 추가 구역</h2></section>`
  return doc
}

it('drops only the dash prefix every id shares and never empties a label', () => {
  const f = stripCommonPrefix(['cam-rec-f1-fhd30', 'cam-rec-r1-uhd30'])
  expect([f('cam-rec-f1-fhd30'), f('cam-rec-r1-uhd30')]).toEqual(['f1-fhd30', 'r1-uhd30'])
  const g = stripCommonPrefix(['yt-1080p-audio-bg', 'yt-1080p-video'])
  expect(g('yt-1080p-video')).toBe('video')
  const mixed = stripCommonPrefix(['cam-rec-a', 'yt-b'])
  expect(mixed('cam-rec-a')).toBe('cam-rec-a')
  expect(stripCommonPrefix(['cam-rec-a'])('cam-rec-a')).toBe('cam-rec-a')
  const nested = stripCommonPrefix(['a-b', 'a-b-c'])
  expect([nested('a-b'), nested('a-b-c')]).toEqual(['b', 'b-c'])
})

it('reads the sections the stored report actually has, whatever they are called', () => {
  expect(readSections(reportDoc())).toEqual([
    { id: 's1', title: '① 검토 요약' }, { id: 's2', title: '② 결론' }, { id: 's3', title: '③ 사내 추가 구역' }])
  expect(frameDocument(null)).toBeNull()
  const blocked = { get contentDocument(): Document { throw new DOMException('cross-origin', 'SecurityError') } } as unknown as HTMLIFrameElement
  expect(frameDocument(blocked)).toBeNull()
})

it('marks the section scrolled to and scrolls the report when a contents entry is clicked', async () => {
  const doc = reportDoc()
  const top: Record<string, number> = { s1: -400, s2: 20, s3: 600 }
  for (const id of Object.keys(top)) doc.getElementById(id)!.getBoundingClientRect = () => ({ top: top[id] }) as DOMRect
  expect(currentSection(doc, readSections(doc))).toBe('s2')
  const scrolled: string[] = []
  for (const id of Object.keys(top)) doc.getElementById(id)!.scrollIntoView = () => { scrolled.push(id) }
  await act(async () => root.render(<ReportToc doc={doc} />))
  const links = [...host.querySelectorAll<HTMLAnchorElement>('nav[aria-label="보고서 목차"] a')]
  expect(links.map((a) => a.textContent)).toEqual(['① 검토 요약', '② 결론', '③ 사내 추가 구역'])
  expect(host.querySelector('a[aria-current="location"]')?.textContent).toBe('② 결론')
  await act(async () => links[2].click())
  expect(scrolled).toEqual(['s3'])
  expect(host.querySelector('a[aria-current="location"]')?.textContent).toBe('③ 사내 추가 구역')
  await act(async () => root.render(<ReportToc doc={null} />))
  expect(host.querySelector('nav')).toBeNull()                     // unreadable report: no contents, the report still shows
})

it('sorts newest first and words the stale state', () => {
  expect(sortReports([report('a', { generated_at: '2026-11-01T00:00' }), report('b', { generated_at: null }), report('c')]).map((r) => r.id)).toEqual(['c', 'a', 'b'])
  expect(staleText(undefined).text).toBe('…')
  expect(staleText(null).text).toBe('확인 불가')
  expect(staleText({ changed: 0, oldEngine: 0 })).toEqual({ text: '같음', warn: false })
  expect(staleText({ changed: 3, oldEngine: 2 }).text).toBe('다름 3 · 이전 engine 2')
})

it('lists the project reports as a table, checks each against current predictions and opens the picked one', async () => {
  const navigate = vi.fn()
  const ctx = { project: 'p', projects: [], params: { report: 'r-old' }, navigate, setProject: vi.fn() } as unknown as Ctx
  vi.spyOn(archApi, 'reports').mockResolvedValue([
    report('r-old', { generated_at: '2026-11-20T09:00:00', status: 'published', review: { status: 'published', reviewer: 'kim', note: 'ok', by: null, at: '2026-11-21T00:00:00' }, review_count: 2 }),
    report('r-new'), report('r-other', { project_ref: 'q' })])
  vi.spyOn(archApi, 'reportStale').mockImplementation(async (id) => (id === 'r-old'
    ? { stale: true, changed: [{ variant_id: 'cam-rec-f1-fhd30', snapshot: 'x', current: 'y' }, { variant_id: 'cam-rec-r1-uhd30', snapshot: 'x', current: 'y' }], engine_rev: 'e', old_engine: [] }
    : { stale: false, changed: [], engine_rev: 'e', old_engine: [] }) as never)
  await act(async () => root.render(<ReportsPage ctx={ctx} />))
  const table = host.querySelector('section[aria-label="보고서 목록"] table')!
  const rows = [...table.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))
  expect(rows).toEqual([
    ['draft', '과제', 'title r-new', '2026-12-01 10:00', 'arch-exploration/15', '3 / 4', '—', '같음'],
    ['published', '과제', 'title r-old', '2026-11-20 09:00', 'arch-exploration/15', '3 / 4', 'kim · 2건', '다름 2'],
  ])
  expect(table.querySelector('tr.selected')?.textContent).toContain('title r-old')
  expect(host.querySelector('select[aria-label="보고서 선택"]')).toBeNull()
  expect(host.querySelector('.rpt-list-others summary')?.textContent).toBe('다른 과제 보고서 1건')
  // the stale list names variants without a hard-coded scenario prefix
  await act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('현재 예측과 다름'))!.click())
  expect(host.textContent).toContain('보고서 이후 바뀐 예측: f1-fhd30, r1-uhd30')
  await act(async () => (table.querySelector('tbody tr button') as HTMLButtonElement).click())
  expect(navigate).toHaveBeenCalledWith(undefined, { report: 'r-new' }, true)
})
