import { useEffect, useRef, useState } from 'react'
import { ApiError, getJson, postJson } from '../lib/api'
import { useActorIdentity } from '../lib/auth'
import { useAsync } from '../lib/route'
import type { WhatIfScope, WhatIfSettings, WhatIfTargets } from '../lib/scenarioWhatIf'
import { ReviewSurface, type Surface } from './ReviewSurface'
import styles from './WhatIfConversation.css?inline'

type Summary = { id: string; title: string; revision: number; updated: string }
type Turn = {
  id: string; seq: number; question: string; created: string; state: 'queued' | 'running' | 'done' | 'cancelled' | 'failed'
  basis: { model: WhatIfScope & WhatIfSettings; baseline_hash: string; analysis_hash: string; plans?: Record<string, unknown>; limitations: string[] }
  answer?: { text: string; surface: Surface; suggestions: string[] } | null
}
type Thread = Pick<Summary, 'id' | 'revision' | 'title'> & { turns: Turn[] }
type Props = { scope: WhatIfScope; model: WhatIfSettings; targets?: WhatIfTargets; refresh: () => void }
const pending = (t?: Turn) => t?.state === 'queued' || t?.state === 'running'
const errorText = (e: unknown) => e instanceof Error ? e.message : '대화 요청에 실패했습니다.'
// A 4xx other than timeout / rate limit will not heal by itself (deleted thread, lost access); anything else may be a blip.
const transient = (e: unknown) => !(e instanceof ApiError && e.status !== undefined && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429)
// Intranet Vite deployments may not have crypto.randomUUID.
function uuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(bytes, (v, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + v.toString(16).padStart(2, '0')).join('')
}

function download(log: HTMLElement, title: string) {
  const doc = document.implementation.createHTMLDocument(title)
  const style = doc.createElement('style')
  style.textContent = styles + 'body{max-width:960px;padding:26px;margin:auto;font:16px/1.6 sans-serif}.rv-log{height:auto;overflow:visible}'
  const meta = doc.createElement('meta')
  meta.setAttribute('charset', 'utf-8')
  doc.head.prepend(meta, style)
  const copy = log.cloneNode(true) as HTMLElement
  copy.querySelectorAll('button').forEach(el => el.remove())
  const heading = doc.createElement('h1')
  heading.textContent = title
  doc.body.append(heading, copy)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['<!doctype html>', doc.documentElement.outerHTML], { type: 'text/html;charset=utf-8' }))
  a.download = 'ScenarioDB-review-' + Date.now() + '.html'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

function SavedTurn({ turn }: { turn: Turn }) {
  const { basis, answer } = turn
  return <article>
    <small>#{turn.seq} · {new Date(turn.created).toLocaleString('ko-KR')} · {basis.model.variant_id}</small>
    <div className="rv-question">{turn.question}</div>
    {answer ? <>
      <b className="rv-author">검토 도우미</b>
      <p className="rv-text">{answer.text}</p>
      <ReviewSurface surface={answer.surface} />
    </> : <p role="status">{turn.state === 'queued' ? '세션 연결 대기 중 · 화면을 닫아도 요청이 유지됩니다.' :
        turn.state === 'running' ? '세션에서 검토 중…' : turn.state === 'failed' ?
        '세션이 여러 번 답하지 못해 요청을 종료했습니다. 질문을 나누거나 조건을 구체적으로 적어 다시 보내세요.' : '요청이 취소되었습니다.'}</p>}
    <details><summary>검토 당시 기준 · {basis.model.scenario_id}</summary>
      <p>과제 {basis.model.project_ref} · {basis.model.variant_id}</p>
      <small>기준 {basis.baseline_hash} · 모델 {basis.analysis_hash}</small>
      <pre>{JSON.stringify({ ...basis.model, plans: basis.plans }, null, 2)}</pre>
      {basis.limitations.map((s, i) => <p key={i}>{s}</p>)}
    </details>
  </article>
}

export default function WhatIfConversation({ scope, model, targets, refresh }: Props) {
  const path = '/conversations/' + encodeURIComponent(scope.project_ref)
  const actor = useActorIdentity()
  const tabKey = JSON.stringify(['reviewThread', actor, scope.project_ref])
  const [selected, setSelected] = useState<string | null>(() => {
    try { return sessionStorage.getItem(tabKey) } catch { return null }
  })
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [pollError, setPollError] = useState('')
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState('')
  const [thread, setThread] = useState<Thread>()
  const [tick, setTick] = useState(0)
  const [edit, setEdit] = useState<string | null>(null)
  const [approved, setApproved] = useState('')
  const log = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const lastRequest = useRef<{ key: string; id: string; thread: string } | null>(null)
  const list = useAsync(() => getJson<Summary[]>(path, {}, false), [path, tick])
  const id = selected ?? list.data?.[0]?.id ?? ''
  const current = thread?.id === id ? thread : undefined
  const turns = current?.turns ?? []
  const last = turns[turns.length - 1]
  const draft = drafts[id] ?? ''
  const setDraft = (text: string) => setDrafts(prev => ({ ...prev, [id]: text }))
  const changed = !!last && !!targets && (last.basis.baseline_hash !== targets.baseline_hash ||
    last.basis.analysis_hash !== targets.analysis_hash || last.basis.model.variant_id !== scope.variant_id ||
    last.basis.model.scenario_id !== scope.scenario_id)
  const token = [id, last?.id, targets?.baseline_hash, targets?.analysis_hash].join('/')
  const blocked = changed && approved !== token
  const ready = !!targets?.analysis_hash && !busy && !pending(last) && !blocked && !list.error && !list.loading && (!id || current)
  useEffect(() => {
    if (!id) return
    const ctrl = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let delay = 3000
    async function load() {
      try {
        const result = await getJson<Thread>(path + '/' + id, {}, false, ctrl.signal)
        if (ctrl.signal.aborted) return
        setThread(result); setPollError(''); delay = 3000
        if (pending(result.turns[result.turns.length - 1])) timer = setTimeout(load, delay)
      } catch (e) {
        if (ctrl.signal.aborted) return
        setPollError(errorText(e))
        // An API restart or network blip must not freeze a pending answer: keep polling, slower each time.
        if (transient(e)) { delay = Math.min(delay * 2, 30000); timer = setTimeout(load, delay) }
      }
    }
    void load()
    return () => { ctrl.abort(); clearTimeout(timer) }
  }, [path, id, tick])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [last?.id, last?.state, id])
  function open(next: string) {
    try {
      if (next) sessionStorage.setItem(tabKey, next)
      else sessionStorage.removeItem(tabKey)
    } catch { /* The server still holds the transcript. */ }
    setSelected(next); setError(''); setPollError(''); setEdit(null); setApproved('')
  }
  function reload() { setError(''); setPollError(''); setTick(v => v + 1) }
  async function send() {
    const q = draft.trim()
    if (!ready || !q || !targets) return
    setBusy(true); setError('')
    try {
      const revision = current?.revision ?? 0
      const key = JSON.stringify([id, revision, q, scope, model, targets.analysis_hash])
      if (lastRequest.current?.key !== key) lastRequest.current = { key, id: uuid(), thread: id || uuid() }
      const request = lastRequest.current
      await postJson(path + '/' + request.thread + '/messages', {
        id: request.id, revision, question: q, model: { ...scope, ...model },
        baseline_hash: targets.baseline_hash, analysis_hash: targets.analysis_hash,
      })
      lastRequest.current = null
      setDraft(''); open(request.thread); setThread(undefined); reload()
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  async function manage(action: 'rename' | 'delete' | 'cancel') {
    if (!current || busy || (action === 'delete' && !window.confirm('이 대화와 저장된 답변을 삭제할까요?'))) return
    setBusy(true)
    try {
      await postJson(path + '/' + id + '/manage', { action, title: edit ?? '', revision: current.revision, turn_id: last?.id })
      if (action === 'delete') { setDraft(''); open(''); setThread(undefined) }
      setEdit(null); reload()
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  const suggestions = last?.answer?.suggestions.length ? last.answer.suggestions : last ?
    ['이전 결과를 표로 비교해 줘', '지금까지의 결론과 남은 가정을 정리해 줘'] :
    ['현재 기준의 병목을 분석해 줘', '주요 지표를 그래프로 보여 줘']
  return <section className="rv-shell" aria-label="과제별 검토 대화">
    <style>{styles}</style>
    <aside>
      <button className="btn primary" disabled={busy} onClick={() => open('')}>＋ 새 대화</button>
      <input className="input" aria-label="대화 제목 검색" placeholder="내 대화 검색" value={filter} onChange={e => setFilter(e.target.value)} />
      <div>{list.data?.filter(x => x.title.toLowerCase().includes(filter.toLowerCase())).map(x =>
        <button key={x.id} disabled={busy} aria-pressed={x.id === id} onClick={() => open(x.id)}>
          {x.title}<small>{x.revision}개 문답 · {new Date(x.updated).toLocaleDateString('ko-KR')}</small>
        </button>)}</div>
    </aside>
    <div className="rv-main">
      <header>
        {edit === null ? <b>{current?.title ?? (id ? '대화 불러오는 중…' : '새 대화')}</b> :
          <form onSubmit={e => { e.preventDefault(); void manage('rename') }}>
            <input aria-label="대화 제목" className="input" value={edit} maxLength={100} onChange={e => setEdit(e.target.value)} />
            <button className="btn" disabled={busy || !edit.trim()}>저장</button>
            <button type="button" className="btn" onClick={() => setEdit(null)}>취소</button></form>}
        {current && edit === null && <>
          <button className="btn" disabled={busy} onClick={() => setEdit(current.title)}>이름 변경</button>
          <button className="btn" onClick={() => log.current && download(log.current, current.title)}>대화 내려받기</button>
          <button className="btn" disabled={busy} onClick={() => void manage('delete')}>삭제</button></>}
      </header>
      <div className="rv-context">현재 기준 · {scope.project_ref} / {scope.scenario_id} / {scope.variant_id} · {targets?.fps ?? '—'} fps</div>
      <div className="rv-log" ref={log} role="log" aria-label="검토 내역">
        {!id && !list.loading && !list.error && <div className="rv-empty"><h3>이 조건에서 무엇을 확인할까요?</h3>
          <p>선택한 기준과 함께 사내 검토 세션에 전달합니다.<br />답변과 근거는 이 과제의 내 대화에 저장됩니다.</p></div>}
        {turns.map(t => <SavedTurn key={t.id} turn={t} />)}
      </div>
      {(error || pollError || list.error) && <div className="rv-alert" role="alert">{error || pollError || list.error}
        <button className="btn" onClick={() => { reload(); refresh() }}>기준과 대화 새로고침</button></div>}
      {blocked && <div className="rv-alert">이전 답변과 기준이 다릅니다. 저장된 결과는 그대로 유지됩니다.
        <button className="btn" onClick={() => setApproved(token)}>현재 기준으로 이어 묻기</button></div>}
      <form className="rv-compose" onSubmit={e => { e.preventDefault(); void send() }}>
        <div className="toolbar">{pending(last) ?
          <button type="button" disabled={busy} className="btn" onClick={() => void manage('cancel')}>요청 취소</button> :
          suggestions.map((s, i) => <button key={i} className="btn" disabled={busy} type="button" onClick={() => { setDraft(s); input.current?.focus() }}>{s}</button>)}</div>
        <div><textarea ref={input} className="input" aria-label="검토 메시지" rows={2} maxLength={2000} disabled={busy}
          value={draft} placeholder="이전 조건을 이어서 질문하세요 · Shift + Enter 줄바꿈" onChange={e => setDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); void send() } }} />
          <button className="btn primary" disabled={!ready || !draft.trim()}>{busy ? '처리 중…' : '보내기 ↑'}</button></div>
        <small>사내 승인 범위의 자료만 입력하세요. AI 해석은 연결된 근거와 함께 확인하세요.
          {actor.startsWith('user:') && <> 대화는 기록자 ID({actor.slice(5)}) 기준으로 모입니다. 같은 ID를 입력하면 누구나 볼 수 있으니 민감한 내용은 적지 마세요.</>}</small>
      </form>
    </div>
  </section>
}
