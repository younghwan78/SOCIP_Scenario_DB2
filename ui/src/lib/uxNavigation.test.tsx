// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PageLayout, usePanelPref } from '../components/Layout'
import { useWidth } from '../components/Charts'
import { isLayoutKey } from '../pages/Settings'
import { useListScroll, useListVisit, useVisitState } from './listVisit'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
let host: HTMLDivElement
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  host = document.createElement('div')
  root = createRoot(host)
  localStorage.clear()
  history.replaceState(null, '', '/')
})
afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

function Panels({ wide }: { wide: boolean }) {
  const [side, toggle] = usePanelPref('sidebar.open', true, wide, false)
  return <>
    <button aria-label="menu" aria-pressed={side} onClick={() => toggle((v) => !v)}>Menu</button>
    <PageLayout id="pipeline" wide={wide} top="tools" main="canvas" bottomOpenDefault
      bottomTabs={[{ id: 'one', label: 'IP', content: 'Selection' }]} />
  </>
}

it('restores the actual pre-existing panels after repeated wide views and temporary keyboard changes', () => {
  localStorage.setItem('sdb.pipeline.top.open', 'false')
  localStorage.setItem('sdb.pipeline.bottom.h', '315')
  const render = (wide: boolean) => act(() => root.render(<Panels wide={wide} />))
  const menu = () => host.querySelector<HTMLButtonElement>('[aria-label=menu]')!
  const bottom = () => host.querySelector<HTMLElement>('.pl-bottom')!
  render(false)
  expect(bottom().style.height).toBe('315px')
  for (let n = 0; n < 3; n++) {
    render(true)
    expect(menu().getAttribute('aria-pressed')).toBe('false')
    expect(bottom().style.height).toBe('')
    expect(host.querySelector('.pl-top.closed')).toBeTruthy()
    act(() => { menu().click(); window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, key: 'j' })) })
    expect(bottom().style.height).toBe('315px')
    expect(localStorage.getItem('sdb.pipeline.bottom.open')).toBeNull()
    expect(localStorage.getItem('sdb.sidebar.open')).toBeNull()
    render(false)
    expect(menu().getAttribute('aria-pressed')).toBe('true')
    expect(bottom().style.height).toBe('315px')
  }
  act(() => menu().click())
  render(true)
  render(false)
  expect(menu().getAttribute('aria-pressed')).toBe('false')
  expect(localStorage.getItem('sdb.sidebar.open')).toBe('false')
})

it('defers Sequence re-layout during manual viewport changes only', () => {
  let resize: (width: number) => void
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: (entries: { contentRect: { width: number } }[]) => void) {
      resize = (width) => callback([{ contentRect: { width } }])
    }
    observe() {}
    disconnect() {}
  })
  function Canvas() {
    const manual = useRef(false)
    const [ref, width] = useWidth<HTMLButtonElement>(600, manual)
    return <button ref={ref} onClick={() => { manual.current = !manual.current }}>{width}</button>
  }
  act(() => root.render(<Canvas />))
  act(() => resize(720))
  act(() => host.querySelector('button')!.click())
  act(() => resize(900))
  expect(host.textContent).toBe('720')
  act(() => host.querySelector('button')!.click())
  act(() => resize(910))
  expect(host.textContent).toBe('910')
})

it('preserves filters, a Set of candidates and both scroll axes only for the matching visit and scope', () => {
  function List({ project }: { project: string }) {
    const visit = useListVisit(project)
    const [query, setQuery] = useVisitState(visit, 'q', '')
    const [selection, pick] = useVisitState(visit, 'ids', new Set<string>())
    const ref = useListScroll(visit, true)
    return <div ref={ref}><button onClick={() => { setQuery('uhd'); pick(new Set(['r1'])) }}>{query}:{[...selection].join()}</button></div>
  }
  const render = (id: string) => act(() => root.render(<List key={id} project={id} />))
  render('a')
  const list = host.querySelector('div')!
  act(() => host.querySelector('button')!.click())
  list.scrollTop = 224
  list.scrollLeft = 122
  list.dispatchEvent(new Event('scroll'))
  const entry = history.state
  expect(Object.keys(entry)).toEqual(['listToken'])
  render('b')
  expect(host.textContent).toBe(':')
  render('a')
  expect(host.textContent).toBe('uhd:r1')
  expect(host.querySelector('div')!.scrollTop).toBe(224)
  expect(host.querySelector('div')!.scrollLeft).toBe(122)
  act(() => root.render(null))
  history.replaceState(null, '', '/')
  render('a')
  expect(host.textContent).toBe(':')
})

it('limits the presentation reset to known layout keys', () => {
  for (const key of ['sidebar.w', 'table.explorer.variants.hidden', 'tb.card.cpu-in.wide', 'pipeline.bottom.h', 'pipeline.split']) {
    expect(isLayoutKey('sdb.' + key)).toBe(true)
  }
  for (const key of ['views.pinned.local', 'views.recent.local', 'cpu.runs', 'project', 'compare.items', 'auth', 'private.unknown']) {
    expect(isLayoutKey('sdb.' + key)).toBe(false)
  }
})
