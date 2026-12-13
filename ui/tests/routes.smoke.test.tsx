// @vitest-environment jsdom
// D-2 quality gate without a browser: every route renders from recorded API responses (no ErrorBoundary, no
// console error, no unrecorded request, one <h1>, no duplicate id, every button named), and the frozen diagrams (IP sequence / DMA graph / IP internal / simulation
// timeline / Behavior timeline · flow / ④ Gantt) keep their DOM fingerprint. After a deliberate diagram change, update
// the baselines with `npx vitest run tests/routes.smoke.test.tsx -u` and review the diff. Re-record the fixture as
// described in tests/fixtures/README.md when the API changes.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { fingerprint, loadAppCss, loadFixture, replayFetch } from './replay'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const FROZEN = '.workspace, .ipv-page, .behavior-pane, section.tb-card[aria-label^="④"]'
const DIAGRAM_ROUTES = new Set(['pipeline-sequence', 'pipeline-dma', 'pipeline-ip', 'pipeline-sim', 'behavior', 'behavior-flow', 'timing'])

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia
  window.scrollTo = () => {}
  Element.prototype.scrollIntoView ??= function () {}
  const style = document.createElement('style'); style.textContent = appCss.css; document.head.appendChild(style)
  // Web Animations (Home title motion) are not in jsdom: a finished no-op animation
  Element.prototype.animate ??= function () { return { cancel() {}, finish() {}, pause() {}, play() {}, onfinish: null, finished: Promise.resolve(), addEventListener() {}, removeEventListener() {} } as unknown as Animation }
})
afterAll(() => { vi.unstubAllGlobals() })

const fixture = loadFixture()
const appCss = loadAppCss()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function renderRoute(hash: string) {
  vi.resetModules()
  localStorage.clear(); sessionStorage.clear()
  // the frozen fingerprints were recorded in the light theme; the app now starts dark
  localStorage.setItem('sdb.home.light', 'true')
  const replay = replayFetch(fixture)
  vi.stubGlobal('fetch', replay.fetcher)
  const errors: string[] = []
  const spy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { errors.push(args.map(String).join(' ').slice(0, 300)) })
  window.history.replaceState(null, '', `/${hash}`)
  const { default: App } = await import('../src/App')
  const { ChartTipProvider } = await import('../src/components/ChartTip')
  const host = document.createElement('div'); document.body.appendChild(host)
  let root: Root | null = null
  await act(async () => { root = createRoot(host); root.render(<ChartTipProvider><App /></ChartTipProvider>) })
  // settle: lazy page chunks, chained requests, ELK layout
  const start = Date.now()
  while (Date.now() - start < 45_000) {
    await act(async () => { await sleep(50) })
    const busy = host.querySelector('.busy, [aria-busy="true"]') || /화면을 불러오는 중/.test(host.textContent ?? '')
    if (!busy && replay.idleFor() > 800) break
  }
  return { host, errors, misses: replay.misses, done: async () => { spy.mockRestore(); await act(async () => root?.unmount()); host.remove() } }
}

describe('route smoke + frozen diagram fingerprints (recorded API)', () => {
  for (const [name, route] of Object.entries(fixture.routes)) {
    it(name, async () => {
      const r = await renderRoute(route.hash)
      try {
        expect(r.host.querySelector('.page-error-boundary'), 'ErrorBoundary').toBeNull()
        expect(r.misses, 'requests missing from the fixture').toEqual([])
        expect(r.errors, 'console.error').toEqual([])
        expect(r.host.querySelector('main, [role="main"]'), '<main> landmark').not.toBeNull()
        expect(r.host.querySelectorAll('h1').length, 'one <h1> per page').toBe(1)
        const ids = [...r.host.querySelectorAll('[id]')].map((e) => e.id)
        // TimelineView (frozen) defines its SVG fill patterns per instance; two timelines on Pipeline repeat identical defs
        const FROZEN_SHARED_IDS = new Set(['tl-pat-m2m', 'tl-pat-sw'])
        expect(ids.filter((id, i) => ids.indexOf(id) !== i && !FROZEN_SHARED_IDS.has(id)), 'duplicate ids').toEqual([])
        expect([...r.host.querySelectorAll('button')].filter((b) => !(b.getAttribute('aria-label') || b.getAttribute('aria-labelledby') || b.getAttribute('title') || b.textContent?.trim())).map((b) => b.outerHTML.slice(0, 120)), 'buttons without a name').toEqual([])
        if (DIAGRAM_ROUTES.has(name)) {
          const roots = [...r.host.querySelectorAll(FROZEN)]
          expect(roots.length, 'frozen diagram root').toBeGreaterThan(0)
          await expect(roots.map((root) => fingerprint(root, appCss.vars)).join('\n----\n')).toMatchFileSnapshot(`./fixtures/fingerprints/${name}.txt`)
        }
      } finally { await r.done() }
    }, 90_000)
  }
})
