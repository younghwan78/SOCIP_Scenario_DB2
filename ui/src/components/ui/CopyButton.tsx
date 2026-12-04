// Copy button (D-3 / D-10): copies text (a table as TSV, an id, a URL) and says so in a live region, so the result is
// announced and visible without a toast. Falls back to a hidden textarea where the async clipboard is unavailable
// (http on a LAN host, older browsers).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import './ui.css'

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true }
  } catch { /* fall through to the textarea copy */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = text; ta.setAttribute('readonly', ''); ta.className = 'sr-only'
    document.body.appendChild(ta); ta.select()
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy')
    ta.remove()
    return ok
  } catch { return false }
}

export function CopyButton({ text, children = '복사', label, small = true }: { text: string | (() => string); children?: ReactNode; label?: string; small?: boolean }) {
  const [state, setState] = useState<'idle' | 'done' | 'fail'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>()
  useEffect(() => () => clearTimeout(timer.current), [])
  const run = async () => {
    const ok = await copyText(typeof text === 'function' ? text() : text)
    setState(ok ? 'done' : 'fail')
    clearTimeout(timer.current); timer.current = setTimeout(() => setState('idle'), 1600)
  }
  return <>
    <button type="button" className={`btn${small ? ' sm' : ''} copy-btn${state === 'idle' ? '' : ` ${state}`}`} aria-label={label} onClick={run}>
      {state === 'done' ? '복사됨 ✓' : state === 'fail' ? '복사 실패' : children}
    </button>
    <span className="sr-only" role="status">{state === 'done' ? '클립보드에 복사했습니다' : state === 'fail' ? '복사하지 못했습니다' : ''}</span>
  </>
}
