// D-7: undo / redo buttons for a condition list (lib/undo.ts). The keyboard shortcut is bound here too, so one
// UndoBar per page; it says what is undone ("조건 변경") so the buttons are not ambiguous next to text fields.
import { useUndoKeys } from '../../lib/undo'

export function UndoBar({ undo, redo, canUndo, canRedo, what = '조건 변경' }: {
  undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean; what?: string
}) {
  useUndoKeys(undo, redo)
  if (!canUndo && !canRedo) return null
  return <span className="row-1" role="group" aria-label={`${what} 되돌리기`}>
    <button type="button" className="btn sm" disabled={!canUndo} onClick={undo} aria-keyshortcuts="Control+Z">↶ 되돌리기</button>
    <button type="button" className="btn sm" disabled={!canRedo} onClick={redo} aria-keyshortcuts="Control+Shift+Z">↷ 다시 하기</button>
    <span className="faint t-caption">{what} · Ctrl+Z</span>
  </span>
}
