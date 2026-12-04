// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { TermsTab } from './TermsTab'
import { TERM_FAMILIES, TERMS, termById, termHref, termMatches } from '../lib/terms'
import { PAGE_PURPOSE } from '../lib/strings'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const cleanups: (() => void)[] = []
afterEach(() => { cleanups.splice(0).forEach((f) => f()) })
function render(node: React.ReactElement) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(node))
  cleanups.push(() => { act(() => root.unmount()); host.remove() })
  return host
}

describe('term table', () => {
  it('has unique ids and every family used', () => {
    expect(new Set(TERMS.map((t) => t.id)).size).toBe(TERMS.length)
    expect(new Set(TERMS.map((t) => t.family))).toEqual(new Set(TERM_FAMILIES))
    expect(termById('spec')?.states).toContain('Fail')
    expect(termHref('cpu-fit')).toBe('#/library?tab=terms&sel=cpu-fit')
  })
  it('lists the words the screens show (not the PR 111 words this UI does not use)', () => {
    const shown = TERMS.flatMap((t) => t.states ?? [])
    for (const w of ['OK', 'Clock ↑', 'Fail', '조건부', '대기 미충족', '자체 충족', '화질 무손실', 'IQ 평가 필요']) expect(shown).toContain(w)
    for (const w of ['판정 미지원', '등록 가능', '✓ 일치']) expect(shown).not.toContain(w)
  })
  it('searches every field with AND over words', () => {
    const spec = termById('spec')!
    expect(termMatches(spec, '')).toBe(true)
    expect(termMatches(spec, 'footprint 조합')).toBe(true)
    expect(termMatches(spec, 'footprint 실측')).toBe(false)
    expect(termMatches(termById('verified')!, 'silicon')).toBe(true) // the avoided word finds the right term
  })
  it('has a one-line purpose for every screen', () => {
    for (const [page, text] of Object.entries(PAGE_PURPOSE)) expect(text.length, page).toBeGreaterThan(5)
  })
})

describe('TermsTab', () => {
  it('groups by family, marks the selected term and filters', () => {
    const host = render(<TermsTab selected="cpu-fit" />)
    expect([...host.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(TERM_FAMILIES)
    const row = host.querySelector('#term-cpu-fit')!
    expect(row.getAttribute('aria-current')).toBe('true')
    expect(row.querySelector('th[scope="row"]')!.textContent).toBe('CPU 배치 판정')
    const input = host.querySelector<HTMLInputElement>('input[type="search"]')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'lossy')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect([...host.querySelectorAll('tbody th[scope="row"]')].map((t) => t.textContent)).toEqual(['화질 영향'])
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'zzzz')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(host.querySelector('.empty')!.textContent).toContain('맞는 용어가 없습니다')
  })
})
