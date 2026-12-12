// D-11 (port of PR 111 U-11): the verdict vocabulary in one place — the words the screens show, what they mean, the
// words not to use, where they appear. Library · 용어; the command palette and term links open it with ?sel=<id>.
import { useEffect, useMemo, useState } from 'react'
import { TERM_FAMILIES, TERMS, termMatches } from '../lib/terms'
import './TermsTab.css'

export function TermsTab({ selected }: { selected?: string }) {
  const [q, setQ] = useState('')
  const shown = useMemo(() => TERMS.filter((t) => termMatches(t, q)), [q])
  useEffect(() => {
    if (selected) document.getElementById(`term-${selected}`)?.scrollIntoView?.({ block: 'center' })
  }, [selected])
  return <section className="card terms" aria-label="용어">
    <div className="terms-head">
      <input type="search" className="dt-filter" value={q} onChange={(e) => setQ(e.target.value)} placeholder="용어 · 뜻 · 예전 표현 찾기" aria-label="용어 찾기" />
      <span className="faint t-caption">badge는 "표시 단어"만 씁니다. "쓰지 않는 표현"은 같은 뜻의 예전 · 혼용 문구입니다. 도메인 개념(variant · scenario · IP …)은 저장소의 GLOSSARY.md에 있습니다.</span>
    </div>
    {!shown.length && <div className="empty">맞는 용어가 없습니다. <button className="btn" onClick={() => setQ('')}>필터 해제</button></div>}
    {TERM_FAMILIES.map((f) => {
      const rows = shown.filter((t) => t.family === f)
      if (!rows.length) return null
      return <div key={f} className="table-x">
        <h3 className="terms-family">{f}</h3>
        <table className="tb-mini-table terms-table">
          <thead><tr><th className="c-term">용어</th><th className="c-states">표시 단어</th><th>뜻</th><th className="c-side">쓰지 않는 표현</th><th className="c-side">쓰는 곳</th></tr></thead>
          <tbody>{rows.map((t) => <tr key={t.id} id={`term-${t.id}`} className={t.id === selected ? 'selected' : undefined} aria-current={t.id === selected ? 'true' : undefined}>
            <th scope="row">{t.term}</th>
            <td>{t.states?.length ? t.states.map((s) => <span key={s} className="badge">{s}</span>) : <span className="faint">—</span>}</td>
            <td>{t.meaning}</td>
            <td className="faint">{t.avoid?.join(' · ') ?? '—'}</td>
            <td className="faint">{t.where ?? '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>
    })}
  </section>
}
