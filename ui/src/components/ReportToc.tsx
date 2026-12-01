import { useEffect, useRef, useState } from 'react'
import './ReportToc.css'

export interface ReportSection { id: string; title: string }

/** R-1: the report's own sections, read from the stored HTML (`<section id>` + its first heading). Nothing is
 * assumed about how many sections there are or what they are called, so a report body changed elsewhere still
 * gets a matching table of contents. */
export function readSections(doc: Document): ReportSection[] {
  return [...doc.querySelectorAll<HTMLElement>('section[id]')]
    .map((s) => ({ id: s.id, title: (s.querySelector('h1, h2, h3')?.textContent ?? '').trim() }))
    .filter((s) => s.title)
}

/** The document of a loaded report frame, or null when the browser does not let the page read it
 * (report served from another origin): the table of contents is then left out. */
export function frameDocument(frame: HTMLIFrameElement | null): Document | null {
  try { return frame?.contentDocument ?? null } catch { return null }
}

/** Height the report's own top-pinned bars cover (e.g. its sticky section menu), so a heading scrolled to sits
 * below them instead of behind. Only the body's children and nav bars are looked at: no assumption about which. */
export function topInset(doc: Document): number {
  const win = doc.defaultView
  if (!win || !doc.body) return 0
  let inset = 0
  for (const el of new Set([...doc.body.children, ...doc.querySelectorAll('nav')]) as Set<Element>) {
    const st = win.getComputedStyle(el)
    if (st.position !== 'sticky' && st.position !== 'fixed') continue
    const top = parseFloat(st.top)
    if (!Number.isFinite(top) || top > 1) continue
    inset = Math.max(inset, top + el.getBoundingClientRect().height)
  }
  return inset
}

const atBottom = (doc: Document) => {
  const win = doc.defaultView, root = doc.documentElement
  return !!win && root.scrollHeight > win.innerHeight && win.scrollY + win.innerHeight >= root.scrollHeight - 2
}

/** The section the reader is in: the last one whose top has scrolled past the top edge (+ margin). At the end of
 * the report, where a short closing section can never reach the top, the last section counts, or the one the
 * reader picked from the contents when it is on screen. */
export function currentSection(doc: Document, sections: ReportSection[], margin = 48, picked?: string | null): string | null {
  let current: string | null = sections[0]?.id ?? null
  for (const s of sections) {
    const el = doc.getElementById(s.id)
    if (el && el.getBoundingClientRect().top <= margin) current = s.id
  }
  if (sections.length && atBottom(doc)) {
    const top = picked ? doc.getElementById(picked)?.getBoundingClientRect().top : undefined
    return top !== undefined && top >= 0 && top < (doc.defaultView?.innerHeight ?? 0) ? picked! : sections[sections.length - 1].id
  }
  return current
}

export function ReportToc({ doc }: { doc: Document | null }) {
  const sections = doc ? readSections(doc) : []
  const key = sections.map((s) => s.id).join(',')
  const [active, setActive] = useState<string | null>(null)
  const picked = useRef<string | null>(null)   // last contents click; only used to settle the end of the report
  useEffect(() => {
    if (!doc || !sections.length) return
    const update = () => setActive(currentSection(doc, sections, Math.max(48, topInset(doc) + 8), picked.current))
    update()
    const win = doc.defaultView
    if (!win) return
    const forget = () => { picked.current = null }   // the reader scrolls on their own again
    const input = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const
    win.addEventListener('scroll', update, { passive: true })
    for (const t of input) win.addEventListener(t, forget, { passive: true })
    return () => { win.removeEventListener('scroll', update); for (const t of input) win.removeEventListener(t, forget) }
  }, [doc, key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!doc || sections.length < 2) return null
  const go = (id: string) => {
    const el = doc.getElementById(id), win = doc.defaultView
    if (!el) return
    picked.current = id
    if (win) win.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + win.scrollY - topInset(doc) - 4) })
    else el.scrollIntoView({ block: 'start' })
    setActive(id)
  }
  return <nav className="rpt-toc" aria-label="보고서 목차">
    <div className="faint rpt-toc-head">목차</div>
    {sections.map((s) => <a key={s.id} href={`#${s.id}`} aria-current={s.id === active ? 'location' : undefined}
      className={s.id === active ? 'on' : ''} onClick={(e) => { e.preventDefault(); go(s.id) }}>{s.title}</a>)}
  </nav>
}
