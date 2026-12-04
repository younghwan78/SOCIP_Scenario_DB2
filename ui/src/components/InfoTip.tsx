// ⓘ next to a control: an explanation that used to take a line of its own, opened on demand, so the
// line goes back to the diagrams and results (V-01 · V-02 · V-03). Same click popover as
// TimingInputsHelp / BasisPopover: Esc (focus back to the trigger), an outside click or a scroll closes it.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import './InfoTip.css'

/** Open state of a popover anchored under its trigger. */
export function useAnchoredPopover<T extends HTMLElement>() {
  const [at, setAt] = useState<DOMRect | null>(null)
  const btn = useRef<T>(null)
  const pop = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!at) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setAt(null); btn.current?.focus() } }
    // the trigger toggles on its own click; closing it here too would reopen it right after
    const down = (e: MouseEvent) => { const t = e.target as Node; if (!pop.current?.contains(t) && !btn.current?.contains(t)) setAt(null) }
    // the popover is fixed: once its anchor scrolls away it would point at nothing
    const scroll = (e: Event) => { if (!pop.current?.contains(e.target as Node)) setAt(null) }
    window.addEventListener('keydown', key)
    window.addEventListener('scroll', scroll, true)
    const t = setTimeout(() => window.addEventListener('mousedown', down), 0)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('scroll', scroll, true); window.removeEventListener('mousedown', down); clearTimeout(t) }
  }, [at])
  const toggle = () => setAt((cur) => (cur ? null : btn.current?.getBoundingClientRect() ?? null))
  const close = () => setAt(null)
  return { at, open: at !== null, toggle, close, btn, pop }
}

/** Fixed position under the anchor, kept inside the window. */
export function popoverStyle(at: DOMRect, width: number, align: 'start' | 'end' = 'start'): CSSProperties {
  const w = Math.min(width, window.innerWidth - 16)
  const x = align === 'end' ? at.right - w : at.left
  const left = Math.max(8, Math.min(x, window.innerWidth - w - 8))
  const top = Math.max(8, Math.min(at.bottom + 6, window.innerHeight - 160))
  return { left, top, width: w, maxHeight: `calc(100vh - ${top + 12}px)` }
}

export function InfoTip({ label, children, width = 420 }: { label: string; children: ReactNode; width?: number }) {
  const p = useAnchoredPopover<HTMLButtonElement>()
  const id = useId()
  return <>
    <button ref={p.btn} type="button" className={`help-q info-tip ${p.open ? 'on' : ''}`} aria-label={label} title={label}
      aria-haspopup="dialog" aria-expanded={p.open} aria-controls={p.open ? id : undefined}
      onClick={(e) => { e.stopPropagation(); p.toggle() }}>i</button>
    {p.at && <div ref={p.pop} id={id} className="verdict-pop info-pop" role="dialog" aria-label={label} style={popoverStyle(p.at, width)}>
      <div className="vp-head"><b>{label}</b><span className="grow" /><button type="button" className="btn tb-mini" aria-label="닫기" onClick={p.close}>✕</button></div>
      <div className="info-pop-body">{children}</div>
    </div>}
  </>
}
