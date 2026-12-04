// D-7: undo / redo for condition changes (What-if change list, Timing Budget conditions). UI state only: an undo
// re-applies an earlier value through the page's own setter, so whatever that setter does (URL, experiment
// context) happens again exactly as for a manual edit. Text fields keep the browser's own undo.
import { useCallback, useEffect, useRef, useState } from 'react'

export interface UndoState<T> { past: T[]; future: T[] }
export const UNDO_LIMIT = 50

/** `current` is about to be replaced by a user edit: remember it, forget the redo branch. */
export function record<T>(s: UndoState<T>, current: T, limit = UNDO_LIMIT): UndoState<T> {
  return { past: [...s.past, current].slice(-limit), future: [] }
}
/** Step back: the value to apply and the new stacks (`current` goes onto the redo side). */
export function stepBack<T>(s: UndoState<T>, current: T): { value: T; state: UndoState<T> } | null {
  if (!s.past.length) return null
  return { value: s.past[s.past.length - 1], state: { past: s.past.slice(0, -1), future: [current, ...s.future] } }
}
export function stepForward<T>(s: UndoState<T>, current: T): { value: T; state: UndoState<T> } | null {
  if (!s.future.length) return null
  return { value: s.future[0], state: { past: [...s.past, current], future: s.future.slice(1) } }
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Undo stack that follows one value: every change of `current` (a manual edit, a loaded candidate, an answer
 * applied to the builder) is recorded, except the ones `undo` / `redo` themselves apply through `apply`. */
export function useUndoStack<T>(current: T, apply: (v: T) => void) {
  const [state, setState] = useState<UndoState<T>>({ past: [], future: [] })
  const stack = useRef(state)
  const prev = useRef(current)
  const pending = useRef<{ value: T } | null>(null) // the value an undo / redo is applying
  const applyRef = useRef(apply)
  useEffect(() => { applyRef.current = apply })
  useEffect(() => {
    if (sameJson(prev.current, current)) return
    const mine = pending.current && sameJson(pending.current.value, current)
    pending.current = null
    if (!mine) { stack.current = record(stack.current, prev.current); setState(stack.current) }
    prev.current = current
  }, [current])
  const move = useCallback((step: typeof stepBack) => {
    const r = step(stack.current, prev.current)
    if (!r) return
    stack.current = r.state; setState(r.state)
    pending.current = { value: r.value }
    applyRef.current(r.value)
  }, [])
  const undo = useCallback(() => move(stepBack), [move])
  const redo = useCallback(() => move(stepForward), [move])
  return { undo, redo, canUndo: state.past.length > 0, canRedo: state.future.length > 0 }
}

const editable = (el: Element | null) => !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable)

/** Ctrl/Cmd+Z = undo, Ctrl/Cmd+Shift+Z or Ctrl+Y = redo, while focus is not in a text field (that keeps its own undo). */
export function useUndoKeys(undo: () => void, redo: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || editable(document.activeElement)) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo() }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo, enabled])
}
