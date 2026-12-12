// Card: the resizable, foldable panel every page uses. It lived in TimingCharts.tsx (the frozen ④ Gantt file);
// it moved here so the shared card can change without touching the frozen diagram file (D-3 first step).
// TimingCharts.tsx re-exports it for older imports.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { usePref } from '../Layout'
import { OPEN_CARD_EVENT } from '../SectionNav' // (its CSS also styles the fold control)
import { ExportMenu, useExportable } from './ExportMenu'
import './ui.css'

/** Resizable card: drag the bottom-right corner for height, toggle full width, fold to the header row (V-11, kept
 * per card). Charts follow the body width. */
export function Card({ id, title, note, children, actions, defaultWide = false, minHeight = 160, help, foldable = true }: {
  id: string; title: ReactNode; note?: ReactNode; children: ReactNode; actions?: ReactNode; defaultWide?: boolean; minHeight?: number
  /** "?" button → explanation panel (what the card means, how to read / use it) */
  help?: ReactNode
  /** false: no fold control (the ④ timeline card keeps its header exactly as before) */
  foldable?: boolean
}) {
  const [wide, setWide] = usePref(`tb.card.${id}.wide`, defaultWide)
  // height dragged with the bottom-right corner (CSS resize) is kept per card until reset
  const [height, setHeight] = usePref<number | null>(`tb.card.${id}.h`, null)
  const [foldPref, setFolded] = usePref(`tb.card.${id}.folded`, false)
  const folded = foldable && foldPref
  const bodyId = useId()
  const ref = useRef<HTMLElement>(null)
  const [showHelp, setShowHelp] = useState(false)
  // D-10: table copy / CSV and chart SVG / PNG when the body holds one (never on the unfoldable ④ card or in frozen areas)
  const body = useRef<HTMLDivElement>(null)
  const found = useExportable(body, foldable)
  // SectionNav opens a folded card it jumps to, before it measures where to scroll
  useEffect(() => {
    const el = ref.current
    if (!el || !foldable) return
    const open = () => flushSync(() => setFolded(false))
    el.addEventListener(OPEN_CARD_EVENT, open)
    return () => el.removeEventListener(OPEN_CARD_EVENT, open)
  }, [foldable, setFolded])
  const keepHeight = () => {
    const h = parseInt(ref.current?.style.height ?? '', 10)
    if (h > 0 && h !== height) setHeight(h)
  }
  const resetHeight = () => { if (ref.current) ref.current.style.height = ''; setHeight(null) }
  const name = typeof title === 'string' ? title : id
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- records the CSS-resize height after a drag (mouse only by nature)
    <section ref={ref} data-card={foldable ? id : undefined} className={`panel tb-card ${wide ? 'wide' : ''}${folded ? ' folded' : ''}`} aria-label={name}
      style={folded ? undefined : { minHeight, ...(height ? { height } : {}) }} onMouseUp={keepHeight}>
      <div className="tb-card-head">
        {foldable && <button type="button" className="tb-fold" aria-expanded={!folded} aria-controls={bodyId} aria-label={`${name} ${folded ? '펼치기' : '접기'}`}
          title={folded ? '펼치기' : '접기'} onClick={() => setFolded((f) => !f)}><span aria-hidden="true">▾</span></button>}
        <h2>{title}</h2>
        {help && <button className={`help-q ${showHelp ? 'on' : ''}`} onClick={() => setShowHelp((v) => !v)} aria-label="도움말" aria-expanded={showHelp} title="이 카드 설명">?</button>}
        {note && <span className="faint tb-note">{note}</span>}
        <span className="grow" />
        {actions}
        <ExportMenu body={body} name={name} found={found} />
        {height !== null && !folded && <button className="btn tb-mini" onClick={resetHeight} title="높이를 기본(내용 크기)으로" aria-label="높이 초기화">↕</button>}
        <button className="btn tb-mini wide-toggle" onClick={() => setWide((w) => !w)} title={wide ? '반폭으로' : '전체 폭으로'} aria-label={wide ? '반폭으로' : '전체 폭으로'}>{wide ? '⇤⇥' : '⇔'}</button>
      </div>
      {help && showHelp && !folded && <div className="help-panel">{help}</div>}
      {/* folded: the body stays mounted (sort, selection and scroll inside it are kept), only hidden */}
      <div ref={body} id={foldable ? bodyId : undefined} className="tb-card-body" hidden={folded}>{children}</div>
    </section>
  )
}
