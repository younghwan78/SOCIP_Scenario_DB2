import { useLayoutEffect, useState } from 'react'
import { useMediaQuery } from '../lib/motion'
import { usePref } from './Layout'
import { Dialog } from './ui/Dialog'

type DiagramMode = 'auto' | 'light' | 'dark'

export function useAppearance() {
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)')
  // Keep the original Home choice when upgrading. Follow the OS until a choice is made.
  const [saved, setLight] = usePref<boolean | null>('home.light', null)
  const light = typeof saved === 'boolean' ? saved : !systemDark
  const [preference, setDiagram] = usePref<DiagramMode>('diagram.theme', 'auto')
  const diagram = preference === 'light' || preference === 'dark' ? preference : 'auto'
  const [focusLinks, setFocusLinks] = usePref('diagram.focusLinks', false)
  useLayoutEffect(() => {
    if (light) return
    // Include portal dialogs without extending the theme through the analysis panes.
    void import('../night.css')
    document.body.setAttribute('data-night', '')
    return () => document.body.removeAttribute('data-night')
  }, [light])
  const printing = useMediaQuery('print')
  const darkDiagram = !printing && (diagram === 'auto' ? !light : diagram === 'dark')
  return { light, setLight, diagram, setDiagram, darkDiagram, focusLinks, setFocusLinks }
}

export type Appearance = ReturnType<typeof useAppearance>

export function AppearanceButton({ appearance: a }: { appearance: Appearance }) {
  const [open, setOpen] = useState(false)
  return <>
    <button className="btn appearance" aria-label="테마 및 연결선 설정" title="테마 및 연결선 설정"
      aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor"/>
      </svg>
    </button>
    <Dialog title="테마 및 연결선" size="sm" open={open} onClose={() => setOpen(false)}
      footer={<button className="btn primary" onClick={() => setOpen(false)}>완료</button>}>
      <b>앱 테마</b>
      <div className="seg theme-options" role="group" aria-label="앱 테마">
        {([true, false] as const).map(light => <button key={String(light)} aria-pressed={a.light === light}
          className={a.light === light ? 'on' : ''} onClick={() => a.setLight(light)}>{light ? '라이트' : '다크'}</button>)}
      </div>
      <b>Sequence · Timing Trace · Timing Budget 타임라인</b>
      <div className="seg theme-options" role="group" aria-label="도표 테마">
        {([['auto', '앱 테마 따르기'], ['light', '항상 밝게'], ['dark', '항상 어둡게']] as const).map(([key, name]) =>
          <button key={key} aria-pressed={a.diagram === key} className={a.diagram === key ? 'on' : ''}
            onClick={() => a.setDiagram(key)}>{name}</button>)}
      </div>
      <label className="theme-links"><input type="checkbox" checked={a.focusLinks}
        onChange={e => a.setFocusLinks(e.target.checked)} /> 선택한 항목의 연결선만 보기</label>
      <span className="muted">IP나 막대를 선택하면 직접 연결된 선만 보입니다. 선택을 해제하면 전체 연결선이 다시 표시됩니다.</span>
    </Dialog>
  </>
}
