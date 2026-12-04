// Recorder ID until in-house SSO: the ID the server writes into created_by / actor fields when authentication is
// off. One form (top-bar chip popover, Settings, record forms) and the server's own answer (GET /auth/whoami).
import { useId, useState } from 'react'
import { api, type WhoAmI } from '../lib/api'
import { recorderIdProblem, setRecorderId, useActorIdentity, useCredentialKeyId, useRecorderId } from '../lib/auth'
import { useAsync } from '../lib/route'
import { popoverStyle, useAnchoredPopover } from './InfoTip'
import './Recorder.css'

const SOURCE: Record<WhoAmI['source'], string> = { local: '미지정 (인증 꺼짐)', declared: '입력한 기록자 ID', key: 'API 키', sso: 'SSO' }
export const LOCAL_SUBJECT = 'local-auth-disabled'

/** What the server records for this tab, as it answers itself. */
export function useWhoAmI() {
  const identity = useActorIdentity()
  return useAsync(() => api.whoami(), [identity])
}

export function WhoAmIText({ who }: { who: WhoAmI | undefined }) {
  if (!who) return <span className="faint">확인 중…</span>
  return <span><b className="mono">{who.subject}</b> <span className="faint">· {SOURCE[who.source] ?? who.source}</span></span>
}

export function RecorderForm({ onSaved }: { onSaved?: () => void }) {
  const current = useRecorderId(), keyId = useCredentialKeyId(), id = useId()
  const [value, setValue] = useState(current)
  const [error, setError] = useState<string | null>(null)
  const problem = recorderIdProblem(value)
  const save = (next: string) => { const e = setRecorderId(next); setError(e); if (!e) { setValue(next.trim()); onSaved?.() } }
  return <form className="rec-form" onSubmit={(e) => { e.preventDefault(); save(value) }}>
    <label htmlFor={id}>기록자 ID</label>
    <div className="rec-row">
      <input id={id} className="input mono" autoComplete="username" spellCheck={false} maxLength={64} placeholder="예: hong.gildong"
        value={value} aria-invalid={!!problem || undefined} aria-describedby={`${id}-help`} onChange={(e) => { setValue(e.target.value); setError(null) }} />
      <button className="btn primary" disabled={!!problem || value.trim() === current}>저장</button>
      <button className="btn" type="button" disabled={!current} onClick={() => save('')}>지우기</button>
    </div>
    <div id={`${id}-help`} className={problem || error ? 'rec-help err-text' : 'rec-help faint'} role={problem || error ? 'alert' : undefined}>
      {problem || error || '영문 · 숫자 · . _ @ - (64자 이하). 이 브라우저에 저장되고, 저장 · 등록 · 댓글 · 실험의 작성자로 기록됩니다.'}
    </div>
    {keyId && <div className="rec-help faint">API 키({keyId})가 연결되어 있어 서버는 Key ID로 기록합니다. 기록자 ID는 키를 해제하면 쓰입니다.</div>}
    <div className="rec-help faint">사내 SSO 연동 전 임시 방식입니다. 본인 확인 없이 입력한 값이 그대로 기록되며, 개인 실험은 이 ID 기준으로 구분됩니다.</div>
  </form>
}

/** Top-bar chip: who records, and a popover to set it. */
export function RecorderChip() {
  const recorder = useRecorderId(), keyId = useCredentialKeyId()
  const p = useAnchoredPopover<HTMLButtonElement>()
  const id = useId()
  const who = useWhoAmI()
  const shown = keyId || recorder
  return <>
    <button ref={p.btn} type="button" className={`ms-chip rec-chip ${p.open ? 'on' : ''} ${shown ? '' : 'unset'}`}
      aria-haspopup="dialog" aria-expanded={p.open} aria-controls={p.open ? id : undefined}
      aria-label={shown ? `기록자 ${shown}` : '기록자 미지정'} onClick={p.toggle}>
      <span className="rec-chip-pre">기록자 </span><span className="rec-chip-id">{shown || '미지정'}</span><span className="ms-chip-caret" aria-hidden="true">▾</span>
    </button>
    {p.at && <div ref={p.pop} id={id} className="verdict-pop rec-pop" role="dialog" aria-label="기록자 ID" style={popoverStyle(p.at, 420, 'end')}>
      <div className="vp-head"><b>기록자 ID</b><span className="grow" /><button type="button" className="btn tb-mini" aria-label="닫기" onClick={p.close}>✕</button></div>
      <RecorderForm onSaved={p.close} />
      <div className="rec-help">서버가 기록하는 이름: {who.error ? <span className="faint">확인 실패</span> : <WhoAmIText who={who.data} />}</div>
    </div>}
  </>
}

/** One line above a record form: who it will be recorded as, with an inline change. */
export function RecorderLine() {
  const recorder = useRecorderId(), keyId = useCredentialKeyId()
  const [open, setOpen] = useState(false)
  const shown = keyId || recorder
  return <div className="rec-line">
    <span className="faint">기록자</span> {shown ? <b className="mono">{shown}</b> : <span className="faint">미지정 ({LOCAL_SUBJECT}로 기록)</span>}
    {!keyId && <button type="button" className="btn tb-mini" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? '닫기' : shown ? '변경' : '입력'}</button>}
    {open && <RecorderForm onSaved={() => setOpen(false)} />}
  </div>
}
