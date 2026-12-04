// D-11: "?" opens the list of keyboard shortcuts (they were only on a button label and a title before).
import { Dialog } from './ui/Dialog'

export const SHORTCUTS: { keys: string; what: string; where: string }[] = [
  { keys: 'Ctrl+K', what: '찾기 · 명령 (화면 · variant · scenario · 보고서 · IP · 동작)', where: '어디서나' },
  { keys: 'Ctrl+B', what: '사이드바 접기 · 펴기', where: '어디서나' },
  { keys: '?', what: '이 단축키 도움말', where: '입력 칸 밖' },
  { keys: 'Ctrl+Z · Ctrl+Shift+Z', what: '조건 변경 되돌리기 · 다시 하기', where: 'What-if 레버 목록 · Timing Budget 조건 (입력 칸 밖)' },
  { keys: '↑ ↓ · Enter', what: '결과 이동 · 열기', where: '찾기 · 명령, Variant 고급 찾기' },
  { keys: 'Alt+P', what: '선택한 항목 고정 · 해제', where: '찾기 · 명령' },
  { keys: 'Shift+Enter', what: '선택한 variant를 비교에 추가', where: 'Variant 고급 찾기' },
  { keys: 'Esc', what: '대화상자 · 설명 닫기', where: '대화상자 · Hint' },
  { keys: 'Tab · Shift+Tab', what: '다음 · 이전 조작 요소 (대화상자 안에서는 안에서만)', where: '어디서나' },
  { keys: 'Ctrl+P', what: '인쇄 · PDF (메뉴 · 도구 없이)', where: '어디서나' },
]

export function ShortcutHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Dialog open={open} onClose={onClose} title="단축키" size="md">
    <table className="tb-mini-table"><thead><tr><th>키</th><th>하는 일</th><th>쓰는 곳</th></tr></thead>
      <tbody>{SHORTCUTS.map((s) => <tr key={s.keys}><td><span className="kbd">{s.keys}</span></td><td>{s.what}</td><td className="faint">{s.where}</td></tr>)}</tbody></table>
    <p className="faint t-caption">macOS에서는 Ctrl 대신 ⌘도 됩니다. 입력 칸 안에서는 브라우저의 기본 동작(글자 되돌리기 등)이 우선합니다.</p>
  </Dialog>
}
