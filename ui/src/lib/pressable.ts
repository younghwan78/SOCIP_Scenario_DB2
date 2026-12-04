// V-13: mouse-only clickable rows and chart rows, reachable by keyboard (the rule DataTable rows already follow).
import type { KeyboardEvent } from 'react'

/** Enter / Space on the element itself — not on a button, link or input inside it — runs the click action. */
export const onActivateKey = (run: () => void) => (e: KeyboardEvent<Element>) => {
  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
  e.preventDefault()
  run()
}

/** A hand-made table row that opens or picks something: focusable, Enter / Space = click. The cells stay the
 * row's accessible text (no aria-label), so a screen reader still reads the row's values. `data-press` scopes the
 * focus style (tokens.css) to these rows, so other focusable rows and diagram nodes keep their own. */
export function pressRow(run: () => void) {
  return { onClick: run, tabIndex: 0, onKeyDown: onActivateKey(run), 'data-press': '' }
}

/** A non-row element that acts as a button (an SVG chart row, a span): role, name and pressed state. */
export function pressButton(run: () => void, label: string, pressed?: boolean) {
  return { onClick: run, tabIndex: 0, role: 'button' as const, 'aria-label': label, 'aria-pressed': pressed, onKeyDown: onActivateKey(run), 'data-press': '' }
}
