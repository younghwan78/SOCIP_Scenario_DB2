// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { OPEN_CARD_EVENT, SectionNav, chipLabel, currentIndex, readCards } from './SectionNav'
import { Card } from './TimingCharts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
afterEach(() => { localStorage.clear(); document.body.innerHTML = '' })

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 80)) })

it('shortens a card title to its chip text', () => {
  expect(chipLabel('① Risk · Focus — 고객 성능/발열 목표 대비')).toBe('① Risk · Focus')
  expect(chipLabel('예측 현황 (current)')).toBe('예측 현황')
  expect(chipLabel('KPI · 기준(점선) 대비')).toBe('KPI · 기준(점선) 대비') // only a trailing "(…)" goes
  // a subject shared by several cards (a variant) says nothing: the part after " — "
  expect(chipLabel('r1-uhd30 — 오차 waterfall', new Set(['r1-uhd30']))).toBe('오차 waterfall')
  expect(chipLabel('r1-uhd30 — Power option (IQ 평가 대상)', new Set(['r1-uhd30']))).toBe('Power option')
  expect(chipLabel('r1-uhd30 — 오차 waterfall')).toBe('r1-uhd30')
})

it('reads the cards of a page in order, with their fold state', () => {
  const root = document.createElement('div')
  root.innerHTML = ['구성별 체계 오차', 'r1 — CPU · IP · BW 예측 vs 실측', 'r1 — 오차 waterfall', 'Rail별 실측'].map((t, i) =>
    `<section class="panel tb-card${i === 2 ? ' folded' : ''}"><div class="tb-card-head"><h2>${t}</h2></div><div class="tb-card-body"></div></section>`).join('')
    + '<section class="panel"><h2>not a card</h2></section>'
  const cards = readCards(root)
  expect(cards.map((c) => c.label)).toEqual(['구성별 체계 오차', 'CPU · IP · BW 예측 vs 실측', '오차 waterfall', 'Rail별 실측'])
  expect(cards.map((c) => c.folded)).toEqual([false, false, true, false])
  expect(cards[1].title).toBe('r1 — CPU · IP · BW 예측 vs 실측')
})

it('marks the lowest card that has reached the row; the left card of a row; the picked card at the end', () => {
  expect(currentIndex([], 50, false)).toBe(-1)
  expect(currentIndex([120, 400, 900], 50, false)).toBe(0) // before the first card
  expect(currentIndex([-300, 40, 900], 50, false)).toBe(1)
  expect(currentIndex([-300, 40, 40, 900], 50, false)).toBe(1) // two half-width cards side by side: the left one
  expect(currentIndex([-900, -300, 200, 500], 50, true)).toBe(3) // end of the page: the last card
  expect(currentIndex([-900, -300, 200, 500], 50, true, 2)).toBe(2) // … or the one picked from the row, when on screen
})

it('lists the page cards as chips, jumps under the row and opens a folded card on the way', async () => {
  localStorage.setItem('sdb.tb.card.c2.folded', 'true')
  const page = document.createElement('div')
  page.className = 'page tb-page'
  page.style.overflowY = 'auto'
  const scrollTo = vi.fn()
  page.scrollTo = scrollTo as unknown as typeof page.scrollTo
  document.body.appendChild(page)
  const root = createRoot(page)
  await act(async () => root.render(<>
    <SectionNav />
    <div className="tb-grid">
      <Card id="c1" title="① 첫 카드 — 설명">one</Card>
      <Card id="c2" title="② 둘째 카드">two</Card>
      <Card id="c3" title="③ 셋째 카드" foldable={false}>three</Card>
    </div>
  </>))
  await settle()
  const nav = page.querySelector<HTMLElement>('nav.secnav')!
  expect(nav.hidden).toBe(false)
  expect(nav.getAttribute('aria-label')).toBe('이 화면의 카드')
  const chips = () => [...nav.querySelectorAll<HTMLButtonElement>('.secnav-chip')]
  expect(chips().map((b) => b.textContent)).toEqual(['① 첫 카드', '② 둘째 카드', '③ 셋째 카드'])
  expect(chips().map((b) => b.classList.contains('folded'))).toEqual([false, true, false]) // remembered fold
  expect(chips()[1].title).toBe('② 둘째 카드\n접힌 카드 — 누르면 펼쳐서 이동')
  expect(nav.querySelector('.secnav-all')?.textContent).toBe('모두 펼치기')

  await act(async () => chips()[1].click())
  const c2 = page.querySelectorAll('section.tb-card')[1]
  expect(c2.classList.contains('folded')).toBe(false) // opened before the jump
  expect(localStorage.getItem('sdb.tb.card.c2.folded')).toBe('false')
  expect(scrollTo).toHaveBeenCalledTimes(1)
  expect(chips()[1].getAttribute('aria-current')).toBe('location')
  await settle()
  expect(chips()[1].classList.contains('folded')).toBe(false)
  expect(nav.querySelector('.secnav-all')).toBeNull()
  act(() => root.unmount())
})

it('stays out of the way on a page with fewer than two cards', async () => {
  const page = document.createElement('div')
  page.className = 'tb-page'
  document.body.appendChild(page)
  const root = createRoot(page)
  await act(async () => root.render(<><SectionNav /><Card id="solo" title="하나">x</Card></>))
  await settle()
  expect(page.querySelector<HTMLElement>('nav.secnav')!.hidden).toBe(true)
  act(() => root.unmount())
})

it('folds a card to its header and keeps the body mounted; the ④ timeline card has no fold control', async () => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => root.render(<>
    <Card id="f1" title="⑤ 간격" minHeight={200}><p className="inside">body</p></Card>
    <Card id="gantt" title="④ Pipeline timeline" foldable={false}><p>diagram</p></Card>
  </>))
  const [card, frozen] = [...host.querySelectorAll<HTMLElement>('section.tb-card')]
  const fold = card.querySelector<HTMLButtonElement>('button.tb-fold')!
  const body = card.querySelector<HTMLElement>('.tb-card-body')!
  expect(fold.getAttribute('aria-expanded')).toBe('true')
  expect(fold.getAttribute('aria-controls')).toBe(body.id)
  expect(fold.getAttribute('aria-label')).toBe('⑤ 간격 접기')
  expect(card.style.minHeight).toBe('200px')
  await act(async () => fold.click())
  expect(card.classList.contains('folded')).toBe(true)
  expect(body.hidden).toBe(true)
  expect(body.querySelector('.inside')).not.toBeNull() // still mounted
  expect(card.style.minHeight).toBe('') // a folded card is only its header
  expect(fold.getAttribute('aria-expanded')).toBe('false')
  expect(fold.getAttribute('aria-label')).toBe('⑤ 간격 펼치기')
  expect(localStorage.getItem('sdb.tb.card.f1.folded')).toBe('true')
  await act(async () => { card.dispatchEvent(new Event(OPEN_CARD_EVENT)) })
  expect(card.classList.contains('folded')).toBe(false)

  expect(frozen.querySelector('button.tb-fold')).toBeNull()
  expect(frozen.querySelector('.tb-card-body')!.hasAttribute('id')).toBe(false) // the ④ card's markup is as before
  expect(frozen.className).toBe('panel tb-card ')
  act(() => root.unmount())
})
