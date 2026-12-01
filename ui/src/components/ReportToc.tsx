import { useEffect, useState } from 'react'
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

/** The section the reader is in: the last one whose top has scrolled past the top edge (+ a small margin). */
export function currentSection(doc: Document, sections: ReportSection[], margin = 48): string | null {
  let current: string | null = sections[0]?.id ?? null
  for (const s of sections) {
    const el = doc.getElementById(s.id)
    if (el && el.getBoundingClientRect().top <= margin) current = s.id
  }
  return current
}

export function ReportToc({ doc }: { doc: Document | null }) {
  const sections = doc ? readSections(doc) : []
  const key = sections.map((s) => s.id).join(',')
  const [active, setActive] = useState<string | null>(null)
  useEffect(() => {
    if (!doc || !sections.length) return
    const update = () => setActive(currentSection(doc, sections))
    update()
    const win = doc.defaultView
    if (!win) return
    win.addEventListener('scroll', update, { passive: true })
    return () => win.removeEventListener('scroll', update)
  }, [doc, key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!doc || sections.length < 2) return null
  const go = (id: string) => {
    doc.getElementById(id)?.scrollIntoView({ block: 'start' })
    setActive(id)
  }
  return <nav className="rpt-toc" aria-label="보고서 목차">
    <div className="faint rpt-toc-head">목차</div>
    {sections.map((s) => <a key={s.id} href={`#${s.id}`} aria-current={s.id === active ? 'location' : undefined}
      className={s.id === active ? 'on' : ''} onClick={(e) => { e.preventDefault(); go(s.id) }}>{s.title}</a>)}
  </nav>
}
