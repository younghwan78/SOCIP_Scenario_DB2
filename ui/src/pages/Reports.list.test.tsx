// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Ctx } from '../App'
import { ReportsPage } from './Reports'
import { archApi, type ReportMeta } from '../lib/archExplore'
import { ReportToc, currentSection, frameDocument, readSections, topInset } from '../components/ReportToc'
import { ReportList, sortReports, staleText, useReportStale } from '../components/ReportList'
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

/** A report in a real frame (its own window), with a sticky menu and a short closing section. */
function framedReport() {
  const iframe = document.createElement('iframe')
  document.body.appendChild(iframe)
  const doc = iframe.contentDocument!, win = doc.defaultView!
  doc.body.innerHTML = `<header><h1>Report</h1></header><nav style="position:sticky;top:0">menu</nav>
    <section id='s1'><h2>① 요약</h2></section><section id='s2'><h2>② 본문</h2></section><section id='s3'><h2>③ 부록</h2></section>`
  doc.querySelector('nav')!.getBoundingClientRect = () => ({ top: 0, height: 40 }) as DOMRect
  const top: Record<string, number> = { s1: 100, s2: 1300, s3: 1600 }
  let y = 0
  for (const id of Object.keys(top)) doc.getElementById(id)!.getBoundingClientRect = () => ({ top: top[id] - y }) as DOMRect
  Object.defineProperty(win, 'innerHeight', { value: 800, configurable: true })
  Object.defineProperty(win, 'scrollY', { get: () => y, configurable: true })
  Object.defineProperty(doc.documentElement, 'scrollHeight', { value: 2000, configurable: true })
  const scrolls: number[] = []
  win.scrollTo = ((o: ScrollToOptions) => { y = Math.min(o.top ?? 0, 1200); scrolls.push(o.top ?? 0); win.dispatchEvent(new Event('scroll')) }) as typeof win.scrollTo
  return { iframe, doc, win, scrolls }
}

it('scrolls a picked section below the report sticky menu and settles the end of the report', async () => {
  const { iframe, doc, win, scrolls } = framedReport()
  try {
    expect(topInset(doc)).toBe(40)
    await act(async () => root.render(<ReportToc doc={doc} />))
    const links = () => [...host.querySelectorAll<HTMLAnchorElement>('nav[aria-label="보고서 목차"] a')]
    const current = () => host.querySelector('a[aria-current="location"]')?.textContent
    await act(async () => links()[1].click())
    expect(scrolls).toEqual([1300 - 40 - 4])                       // the heading is aimed under the menu, not behind it
    expect(current()).toBe('② 본문')                               // end of the report: ② and ③ both on screen, ② picked
    await act(async () => links()[2].click())                     // the short appendix never reaches the top edge
    expect(current()).toBe('③ 부록')
    await act(async () => { win.dispatchEvent(new Event('wheel')); win.dispatchEvent(new Event('scroll')) })
    expect(current()).toBe('③ 부록')                               // scrolled by hand to the end: the last section
    await act(async () => links()[0].click())
    expect(scrolls[scrolls.length - 1]).toBe(100 - 40 - 4)
    expect(current()).toBe('① 요약')
    expect(currentSection(doc, readSections(doc), 48, null)).toBe('s1')
  } finally { iframe.remove() }
})

it('checks report staleness a few at a time, row by row, without asking twice', async () => {
  const resolvers = new Map<string, () => void>()
  const asked: string[] = []
  vi.spyOn(archApi, 'reportStale').mockImplementation((id) => { asked.push(id); return new Promise((res) => {
    resolvers.set(id, () => res({ stale: id === 'r1', changed: id === 'r1' ? [{ variant_id: 'v' }] : [], engine_rev: 'e', old_engine: [] } as never)) }) })
  let seen = new Map<string, unknown>()
  function Probe({ ids, tick }: { ids: string[]; tick: number }) { seen = useReportStale(ids, tick); return null }
  const ids = Array.from({ length: 10 }, (_, i) => `r${i}`)
  await act(async () => root.render(<Probe ids={ids.slice(0, 2)} tick={0} />))
  expect(asked).toEqual(['r0', 'r1'])
  await act(async () => resolvers.get('r1')!())                    // one answer shows before the other arrives
  expect(seen.get('r1')).toEqual({ changed: 1, oldEngine: 0 })
  expect(seen.has('r0')).toBe(false)
  await act(async () => root.render(<Probe ids={ids} tick={0} />))  // "모두 보기": only new rows, at most 4 in flight
  expect(asked.slice(2)).toEqual(['r0', 'r2', 'r3', 'r4'])          // r0 was dropped unanswered, so it is asked again
  await act(async () => { for (const id of ['r0', 'r2']) resolvers.get(id)!() })
  expect(asked.slice(6)).toEqual(['r5', 'r6'])
  await act(async () => root.render(<Probe ids={ids.slice(0, 2)} tick={1} />))  // a refresh asks again, old answer stays
  expect(asked.slice(-2)).toEqual(['r0', 'r1'])
  expect(seen.get('r1')).toEqual({ changed: 1, oldEngine: 0 })
})

it('keeps the open report and its frame while the list refreshes on focus', async () => {
  const ctx = { project: 'p', projects: [], params: { report: 'r-new' }, navigate: vi.fn(), setProject: vi.fn() } as unknown as Ctx
  let answer: (v: ReportMeta[]) => void = () => {}
  const reports = vi.spyOn(archApi, 'reports').mockResolvedValueOnce([report('r-new')])
  vi.spyOn(archApi, 'reportStale').mockResolvedValue({ stale: false, changed: [], engine_rev: 'e', old_engine: [] } as never)
  await act(async () => root.render(<ReportsPage ctx={ctx} />))
  const frame = host.querySelector('iframe.rpt-frame')
  expect(frame).not.toBeNull()
  reports.mockImplementationOnce(() => new Promise((res) => { answer = res }))
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(host.querySelector('iframe.rpt-frame')).toBe(frame)          // same element: not reloaded mid-refresh
  await act(async () => answer([report('r-new')]))
  expect(host.querySelector('iframe.rpt-frame')).toBe(frame)
})

it('shows the open report own stale answer in its list row, so list and detail agree', async () => {
  vi.spyOn(archApi, 'reportStale').mockResolvedValue({ stale: false, changed: [], engine_rev: 'e', old_engine: [] } as never)
  await act(async () => root.render(<ReportList mine={[report('a'), report('b', { generated_at: '2026-11-01T00:00' })]} others={[]}
    currentId="b" currentStale={{ changed: 2, oldEngine: 0 }} tick={0} onPick={vi.fn()} />))
  const cells = [...host.querySelectorAll('tbody tr')].map((tr) => tr.lastElementChild?.textContent)
  expect(cells).toEqual(['같음', '다름 2'])
})

it('keeps metadata visible and retries only the frame when the HTML request returns JSON', async () => {
  const ctx = { project: 'p', projects: [], params: { report: 'r-new' }, navigate: vi.fn() } as unknown as Ctx
  const list = vi.spyOn(archApi, 'reports').mockResolvedValue([report('r-new')])
  vi.spyOn(archApi, 'reportStale').mockResolvedValue({ stale: false, changed: [], old_engine: [] } as never)
  await act(async () => root.render(<ReportsPage ctx={ctx} />))
  const first = host.querySelector<HTMLIFrameElement>('iframe.rpt-frame')!
  Object.defineProperty(first, 'contentDocument', { value: { contentType: 'application/json' } })
  act(() => { first.dispatchEvent(new Event('load')) })
  expect(first.hidden).toBe(true)
  expect(host.textContent).toContain('저장본 · 2026-12-01 10:00')
  const pdf = [...host.querySelectorAll('button')].find((b) => b.textContent === 'PDF')!
  expect(pdf.disabled).toBe(true)
  act(() => host.querySelector<HTMLButtonElement>('.report-recovery button')!.click())
  const second = host.querySelector<HTMLIFrameElement>('iframe.rpt-frame')!
  expect(second).not.toBe(first)
  expect(second.src).toBe(first.src)
  expect(second.hidden).toBe(false)
  expect(list).toHaveBeenCalledTimes(1)
})
