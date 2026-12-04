// Modal dialog (D-3): the Variant-picker frame (.backdrop / .dialog) as a primitive. Focus moves in on open, Tab
// stays inside, Escape and a backdrop click close, and focus returns to the opener. Portalled to <body>.
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import './ui.css'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
export const focusables = (root: HTMLElement | null): HTMLElement[] =>
  root ? [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => !e.hidden && !e.closest('[hidden]')) : []

/** Tab / Shift+Tab wrap inside `root` (returns true when it handled the key). */
export function trapTab(e: KeyboardEvent, root: HTMLElement | null): boolean {
  if (e.key !== 'Tab' || !root) return false
  const list = focusables(root)
  if (!list.length) { e.preventDefault(); root.focus(); return true }
  const first = list[0], last = list[list.length - 1], at = document.activeElement
  if (e.shiftKey && (at === first || at === root)) { e.preventDefault(); last.focus(); return true }
  if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); return true }
  return false
}

export function Dialog({ open, onClose, title, children, footer, size = 'md', initialFocus, onKeyDown }: {
  open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg'
  /** element to focus on open (default: the first focusable inside the body, else the dialog) */
  initialFocus?: RefObject<HTMLElement>
  /** extra keys (arrows, Enter) handled before the dialog's own Escape / Tab */
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose })
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    const target = initialFocus?.current ?? focusables(body.current)[0] ?? ref.current
    target?.focus()
    return () => { if (opener && document.contains(opener)) opener.focus() }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps -- focus once per opening; initialFocus is a ref
  if (!open) return null
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e)
    if (e.defaultPrevented) return
    if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); return }
    trapTab(e, ref.current)
  }
  return createPortal(
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- backdrop click closes; Escape closes from the keyboard
    <div className="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the dialog owns its keyboard (Escape, Tab trap) */}
      <div ref={ref} className={`dialog ui-dialog ${size === 'lg' ? '' : size}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={key}>
        <div className="dialog-head"><h2 id={titleId}>{title}</h2><span className="grow" />
          <button type="button" className="btn sm" onClick={onClose} aria-label="닫기">✕</button></div>
        <div ref={body} className="ui-dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>, document.body)
}
