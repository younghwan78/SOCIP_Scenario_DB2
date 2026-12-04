import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

/** U-05 · V-12: an explanation that is not hover-only. The trigger is a button: pointer hover or keyboard focus
 * shows the text, a click / Enter / Space pins it (touch, a screen shared in a meeting), Escape or leaving the
 * button closes it. The text is linked by ``aria-describedby`` so screen readers read it with the button.
 * Use it instead of ``title=`` for anything that carries a reason or a number.
 *
 * The visible popover is drawn in <body> next to the trigger (fixed position, flipped above near the bottom),
 * so a scrolling card or table does not clip it; it closes when anything scrolls or the window resizes. */
export function Hint({ text, children, label = '설명' }: { text: ReactNode; children?: ReactNode; label?: string }) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const [pinned, setPinned] = useState(false)
  const [peek, setPeek] = useState(false)
  const open = pinned || peek
  useEffect(() => {
    if (!open) return
    const close = () => { setPinned(false); setPeek(false) }
    window.addEventListener('scroll', close, { capture: true, passive: true })
    window.addEventListener('resize', close)
    return () => { window.removeEventListener('scroll', close, { capture: true }); window.removeEventListener('resize', close) }
  }, [open])
  if (text == null || text === '' || (Array.isArray(text) && text.length === 0)) return <>{children}</>
  return <span className={`hint${open ? ' open' : ''}`} onMouseEnter={() => setPeek(true)} onMouseLeave={() => setPeek(false)}>
    {children}
    <button ref={trigger} type="button" className="hint-trigger" aria-label={label} aria-describedby={id} aria-expanded={open}
      onClick={(e) => { e.stopPropagation(); setPinned((p) => !p) }}
      onKeyDown={(e) => { if (e.key === 'Escape') { setPinned(false); setPeek(false) } }}
      onFocus={(e) => { if (focusVisible(e.currentTarget)) setPeek(true) }}
      onBlur={() => { setPinned(false); setPeek(false) }}>ⓘ</button>
    <span role="tooltip" id={id} hidden>{text}</span>
    {open && <HintPop anchor={trigger}>{text}</HintPop>}
  </span>
}

const focusVisible = (el: Element) => { try { return el.matches(':focus-visible') } catch { return true } }

/** Fixed-position copy of the text for sighted users (the hidden span above is what assistive technology reads). */
function HintPop({ anchor, children }: { anchor: RefObject<HTMLElement>; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const a = anchor.current, el = ref.current
    if (!a || !el) return
    const r = a.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight
    const vw = document.documentElement.clientWidth || window.innerWidth, vh = document.documentElement.clientHeight || window.innerHeight
    const below = r.bottom + 4 + h <= vh - 8 || r.top - 4 - h < 8
    setPos({ left: Math.max(8, Math.min(r.left, vw - 8 - w)), top: below ? r.bottom + 4 : r.top - 4 - h })
  }, [anchor, children])
  return createPortal(
    <div ref={ref} className="hint-pop" aria-hidden="true" style={pos ?? { left: 0, top: 0, visibility: 'hidden' }}>{children}</div>,
    document.body)
}
