import { useEffect, useRef, useState } from 'react'
import './SectionNav.css'

/** V-11: one row of chips for the cards of a long page, pinned to the top of the page while it scrolls. The chip
 * of the card being read is marked, and a click scrolls that card under the row (opening it when it is folded).
 * The cards are read from the page itself (`section.tb-card` and its heading), so a page adds one line:
 * `<SectionNav />` above its cards. Same rule as the report contents (ReportToc): nothing is assumed about how many
 * cards there are or what they are called. */

/** Event a folded Card listens for: SectionNav opens the card it jumps to. */
export const OPEN_CARD_EVENT = 'sdb:card-open'

export interface NavCard { el: HTMLElement; title: string; label: string; folded: boolean }

const stripParen = (s: string) => s.replace(/\s*\([^()]*\)\s*$/, '').trim()

/** Chip text: the card title before " — ", without a trailing "(…)". When that part names the subject shared by
 * several cards (a variant: "r1-uhd30 — 변경 원인", "r1-uhd30 — 오차 waterfall"), the part after " — ". */
export function chipLabel(title: string, sharedHeads: ReadonlySet<string> = new Set()): string {
  const [head, ...rest] = title.split(' — ')
  const h = stripParen(head)
  const tail = stripParen(rest.join(' — '))
  if (tail && sharedHeads.has(h)) return tail
  return h || title.trim()
}

/** The cards of a page in reading order, titled by their heading. */
export function readCards(root: ParentNode): NavCard[] {
  const cards = [...root.querySelectorAll<HTMLElement>('section.tb-card')].map((el) => ({
    el, title: (el.querySelector(':scope > .tb-card-head h2')?.textContent ?? el.getAttribute('aria-label') ?? '').trim(),
    folded: el.classList.contains('folded'),
  })).filter((c) => c.title)
  const seen = new Map<string, number>()
  for (const c of cards) { const h = stripParen(c.title.split(' — ')[0]); seen.set(h, (seen.get(h) ?? 0) + 1) }
  const shared = new Set([...seen].filter(([, n]) => n > 1).map(([h]) => h))
  return cards.map((c) => ({ ...c, label: chipLabel(c.title, shared) }))
}

const sameCards = (a: NavCard[], b: NavCard[]) =>
  a.length === b.length && a.every((c, i) => c.el === b[i].el && c.title === b[i].title && c.folded === b[i].folded)

/** The nearest ancestor that scrolls vertically (the page body), else the document's scroller. */
export function scrollParent(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY
    if (oy === 'auto' || oy === 'scroll') return p
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement
}

/** Index of the card being read from the cards' viewport tops: the lowest-placed card whose top has passed `line`
 * (a tie is the first in reading order, i.e. the left card of a row); before the first card, the first. At the end
 * of the page, where the last cards can never reach the line, the card picked from the row when it is on screen,
 * else the last. */
export function currentIndex(tops: number[], line: number, atEnd: boolean, pickedOnScreen: number | null = null): number {
  if (!tops.length) return -1
  if (atEnd) return pickedOnScreen ?? tops.length - 1
  let cur = 0
  let curTop = -Infinity
  tops.forEach((t, i) => { if (t <= line && t > curTop + 0.5) { cur = i; curTop = t } })
  return cur
}

/** A card counts as reached when its top is within this distance below the row (a jump lands it 8 px below). */
const REACHED_PX = 12
/** Page changes and scrolling are read at most this often (a timer, so a throttled frame rate does not hold it up). */
const THROTTLE_MS = 50

export function SectionNav({ label = '이 화면' }: { label?: string }) {
  const navRef = useRef<HTMLElement>(null)
  const chipsRef = useRef<HTMLDivElement>(null)
  const [cards, setCards] = useState<NavCard[]>([])
  const [cur, setCur] = useState(-1)
  const picked = useRef<HTMLElement | null>(null)

  // read the page's cards now and whenever the page changes (cards arrive with their data, a card is folded)
  useEffect(() => {
    const nav = navRef.current
    if (!nav) return
    const root = nav.closest('.tb-page') ?? nav.parentElement ?? document.body
    let timer = 0
    const scan = () => { timer = 0; const next = readCards(root); setCards((prev) => (sameCards(prev, next) ? prev : next)) }
    scan()
    const mo = new MutationObserver(() => { if (!timer) timer = window.setTimeout(scan, THROTTLE_MS) })
    mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
    return () => { mo.disconnect(); window.clearTimeout(timer) }
  }, [])

  // the card being read follows the page's scroll position
  useEffect(() => {
    const nav = navRef.current
    if (!nav || cards.length < 2) return
    const sc = scrollParent(nav)
    const docScroller = sc === document.scrollingElement || sc === document.documentElement
    // sticky stops at the page's padding edge: pin the row to the visible top instead, so nothing scrolls above it
    nav.style.top = docScroller ? '' : `${-(parseFloat(getComputedStyle(sc).paddingTop) || 0)}px`
    let timer = 0
    const update = () => {
      timer = 0
      const navBottom = nav.getBoundingClientRect().bottom
      const tops = cards.map((c) => c.el.getBoundingClientRect().top)
      const viewBottom = docScroller ? window.innerHeight : sc.getBoundingClientRect().bottom
      const atEnd = sc.scrollHeight > sc.clientHeight + 1 && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2
      const p = picked.current ? cards.findIndex((c) => c.el === picked.current) : -1
      const pickedOnScreen = p >= 0 && tops[p] >= navBottom - 2 && tops[p] < viewBottom ? p : null
      setCur(currentIndex(tops, navBottom + REACHED_PX, atEnd, pickedOnScreen))
    }
    const schedule = () => { if (!timer) timer = window.setTimeout(update, THROTTLE_MS) }
    update()
    const target: HTMLElement | Window = docScroller ? window : sc
    target.addEventListener('scroll', schedule, { passive: true })
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    ro?.observe(sc)
    return () => { target.removeEventListener('scroll', schedule); ro?.disconnect(); window.clearTimeout(timer) }
  }, [cards])

  // keep the marked chip inside the row when the chips overflow it
  useEffect(() => {
    const box = chipsRef.current
    const chip = box?.children[cur] as HTMLElement | undefined
    if (!box || !chip) return
    const left = chip.offsetLeft
    const right = left + chip.offsetWidth
    if (left < box.scrollLeft) box.scrollLeft = Math.max(0, left - 8)
    else if (right > box.scrollLeft + box.clientWidth) box.scrollLeft = right - box.clientWidth + 8
  }, [cur])

  const go = (i: number) => {
    const c = cards[i]
    const nav = navRef.current
    if (!c || !nav) return
    picked.current = c.el
    if (c.el.classList.contains('folded')) c.el.dispatchEvent(new Event(OPEN_CARD_EVENT)) // opens synchronously (flushSync)
    setCur(i)
    const sc = scrollParent(nav)
    const scTop = sc === document.scrollingElement || sc === document.documentElement ? 0 : sc.getBoundingClientRect().top
    // an instant jump like the report contents: one repaint (remote desktops), no animation to wait for
    sc.scrollTo({ top: Math.max(0, c.el.getBoundingClientRect().top - scTop + sc.scrollTop - nav.offsetHeight - 8) })
  }
  const openAll = () => cards.filter((c) => c.el.classList.contains('folded')).forEach((c) => c.el.dispatchEvent(new Event(OPEN_CARD_EVENT)))
  const folded = cards.filter((c) => c.folded).length

  return (
    <nav ref={navRef} className="secnav" aria-label={`${label}의 카드`} hidden={cards.length < 2}>
      <span className="secnav-head">{label}</span>
      <div ref={chipsRef} className="secnav-chips">
        {cards.map((c, i) => (
          <button key={i} type="button" data-target={c.el.dataset.card} className={`secnav-chip${c.folded ? ' folded' : ''}`} aria-current={i === cur ? 'location' : undefined}
            title={c.folded ? `${c.title}\n접힌 카드 — 누르면 펼쳐서 이동` : c.title} onClick={() => go(i)}>{c.label}</button>
        ))}
      </div>
      {folded > 0 && <button type="button" className="secnav-all" onClick={openAll} title={`접힌 카드 ${folded}개를 모두 펼칩니다`}>모두 펼치기</button>}
    </nav>
  )
}
