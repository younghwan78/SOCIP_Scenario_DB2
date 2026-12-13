// D-5: Ctrl+K command palette — screens, variants of the current scenario, scenarios, reports, IPs, recent pages,
// pinned items and saved views, plus actions (copy link, save / pin this view, add to compare, print). The
// condition-filter Variant picker stays one entry away ("Variant 고급 찾기").
import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { Page } from '../lib/route'
import { useAsync } from '../lib/route'
import { api, type CatalogItem } from '../lib/api'
import { archApi } from '../lib/archExplore'
import { libraryApi } from '../lib/library'
import { rankCommands, type Command } from '../lib/commands'
import { normHash, removeSaved, saveView, togglePin, useViews } from '../lib/views'
import { Dialog } from './ui/Dialog'
import { copyText } from './ui/CopyButton'
import './CommandPalette.css'

export interface PaletteProps {
  open: boolean; onClose: () => void
  /** screens; `query` opens a tab inside one (e.g. Library · 용어: "tab=terms"), added to link(page) */
  pages: { page: Page; label: string; keywords?: string; detail?: string; query?: string }[]
  link: (page: Page) => string
  variantHash: (scenario: string, variant: string) => string
  catalog: CatalogItem[]; scenario: string; variant: string
  /** what the current view is called (tab title without the product name) */
  currentLabel: string
  onPicker: () => void; onCompareAdd?: () => void; onToggleSidebar: () => void; onHelp: () => void
}

/** link(page) keeps the current project / scenario / variant; `extra` sets (or with '' removes) params on top. */
export function pageHref(link: (page: Page) => string, page: Page, extra?: string | Record<string, string | undefined>): string {
  const [path, query = ''] = link(page).split('?')
  const params = new URLSearchParams(query)
  const add = typeof extra === 'string' ? Object.fromEntries(new URLSearchParams(extra)) : extra ?? {}
  for (const [k, v] of Object.entries(add)) { if (v) params.set(k, v); else params.delete(k) }
  const qs = params.toString()
  return qs ? `${path}?${qs}` : path
}

export function CommandPalette(p: PaletteProps) {
  return <Dialog open={p.open} onClose={p.onClose} title="찾기 · 명령 (Ctrl+K)" size="md">{p.open && <PaletteBody {...p} />}</Dialog>
}

function PaletteBody({ onClose, pages, link, variantHash, catalog, scenario, variant, currentLabel, onPicker, onCompareAdd, onToggleSidebar, onHelp }: PaletteProps) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [note, setNote] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const recent = useViews('recent'), pinned = useViews('pinned'), saved = useViews('saved')
  const variantsQ = useAsync(() => (scenario ? api.variants(scenario) : Promise.resolve({ items: [], total: 0 })), [scenario])
  const reportsQ = useAsync(() => archApi.reports(), [])
  const ipsQ = useAsync(() => libraryApi.ips(), [])
  const here = typeof window === 'undefined' ? '' : normHash(window.location.hash || '#/')
  const isPinned = pinned.some((v) => v.hash === here)
  const go = (hash: string) => () => { window.location.hash = hash; onClose() }
  const q = query.trim()

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [
      { id: 'act:picker', group: '동작', label: 'Variant 고급 찾기 (조건 filter)', detail: '해상도 · fps · EIS · HDR · 카메라로 좁히기', keywords: 'variant picker filter 찾기', run: () => { onClose(); onPicker() } },
      { id: 'act:link', group: '동작', label: '지금 보기 링크 복사', detail: '같은 화면 · 대상 · 조건을 여는 주소', keywords: 'url link share 공유', run: async () => setNote((await copyText(window.location.href)) ? '링크를 복사했습니다' : '복사하지 못했습니다') },
      { id: 'act:pin', group: '동작', label: isPinned ? '지금 보기 고정 해제' : '지금 보기 고정', detail: currentLabel, keywords: 'pin 고정 즐겨찾기 bookmark', run: () => setNote(togglePin(here, currentLabel) ? '고정했습니다' : '고정을 해제했습니다') },
      ...(onCompareAdd && variant ? [{ id: 'act:compare', group: '동작' as const, label: `비교에 추가 — ${variant}`, keywords: 'compare 비교', run: () => { onClose(); onCompareAdd() } }] : []),
      { id: 'act:side', group: '동작', label: '사이드바 접기 · 펴기', detail: 'Ctrl+B', keywords: 'sidebar menu', run: () => { onToggleSidebar(); onClose() } },
      { id: 'act:print', group: '동작', label: '인쇄 · PDF로 저장', detail: '메뉴 · 도구 없이 카드만', keywords: 'print pdf', run: () => { onClose(); window.setTimeout(() => window.print(), 50) } },
      { id: 'act:help', group: '동작', label: '단축키 도움말', detail: '?', keywords: 'shortcut keyboard help behavior pipeline 도움말', run: () => { onClose(); onHelp() } },
      ...pinned.map((v) => ({ id: `pin:${v.hash}`, group: '고정' as const, label: v.label, detail: v.hash, hash: v.hash, run: go(v.hash) })),
      ...saved.map((v) => ({ id: `saved:${v.label}`, group: '저장된 보기' as const, label: v.label, detail: v.hash, hash: v.hash, run: go(v.hash) })),
      ...recent.filter((v) => v.hash !== here).map((v) => ({ id: `recent:${v.hash}`, group: '최근' as const, label: v.label, detail: v.hash, hash: v.hash, run: go(v.hash) })),
      ...pages.map((x) => ({ id: `page:${x.page}${x.query ? `?${x.query}` : ''}`, group: '화면' as const, label: x.label, detail: x.detail, keywords: `${x.page} ${x.keywords ?? ''}`, hash: pageHref(link, x.page, x.query), run: go(pageHref(link, x.page, x.query)) })),
      ...(variantsQ.data?.items ?? []).map((v) => ({ id: `variant:${v.id}`, group: 'Variant' as const, label: v.id, detail: scenario, keywords: (v.tags ?? []).join(' '),
        hash: variantHash(scenario, v.id), run: go(variantHash(scenario, v.id)), when: 'query' as const })),
      ...catalog.map((c) => ({ id: `scenario:${c.scenario_id}`, group: 'Scenario' as const, label: c.scenario_name || c.scenario_id, detail: `${c.scenario_id} · variant ${c.variant_count}`,
        keywords: `${c.scenario_id} ${c.category.join(' ')} ${c.domain.join(' ')}`, hash: pageHref(link, 'explorer', { project: c.project_id, scenario: c.scenario_id, variant: '' }),
        run: go(pageHref(link, 'explorer', { project: c.project_id, scenario: c.scenario_id, variant: '' })), when: 'query' as const })),
      ...(reportsQ.data ?? []).map((r) => ({ id: `report:${r.id}`, group: '보고서' as const, label: r.title, detail: `${r.generated_at?.slice(0, 10) ?? ''} · ${r.status} · ${r.id}`,
        keywords: `${r.id} ${r.project_ref ?? ''}`, hash: pageHref(link, 'reports', { report: r.id }), run: go(pageHref(link, 'reports', { report: r.id })), when: 'query' as const })),
      ...(ipsQ.data?.items ?? []).map((ip) => ({ id: `ip:${ip.id}`, group: 'IP' as const, label: ip.id, detail: ip.category, hash: pageHref(link, 'library', { tab: 'ip', sel: ip.id }),
        run: go(pageHref(link, 'library', { tab: 'ip', sel: ip.id })), when: 'query' as const })),
    ]
    return list
  }, [q, isPinned, here, currentLabel, variant, scenario, pinned, saved, recent, pages, link, variantHash, catalog, variantsQ.data, reportsQ.data, ipsQ.data]) // eslint-disable-line react-hooks/exhaustive-deps -- callbacks from App are stable in effect
  // "save as <query>" always matches, so it goes last: Enter keeps opening the best match
  const shown = useMemo<Command[]>(() => [...rankCommands(commands, q), ...(q ? [{ id: 'act:save', group: '동작' as const, label: `지금 보기를 "${q}"(으)로 저장`,
    detail: `${currentLabel} · 저장된 보기는 이 브라우저 · 이 기록자에게만`, run: () => { saveView(here, q); setNote(`"${q}" 저장했습니다`); setQuery('') } }] : [])], [commands, q, currentLabel, here])
  const at = Math.min(active, Math.max(shown.length - 1, 0))
  const cur = shown[at]
  const loading = q && (variantsQ.loading || reportsQ.loading || ipsQ.loading)
  /** sources that failed: their items are missing from the results, so say so instead of looking like "no match" */
  const failed = [variantsQ.error && 'variant', reportsQ.error && '보고서', ipsQ.error && 'IP'].filter(Boolean).join(' · ')

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(at + 1, shown.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(at - 1, 0)) }
    else if (e.key === 'Enter' && cur) { e.preventDefault(); cur.run() }
    else if (e.altKey && e.key.toLowerCase() === 'p' && cur?.hash) { e.preventDefault(); setNote(togglePin(cur.hash, cur.label) ? `"${cur.label}" 고정` : `"${cur.label}" 고정 해제`) }
    else if (e.shiftKey && e.key === 'Delete' && cur?.group === '저장된 보기') { e.preventDefault(); removeSaved(cur.label); setNote(`"${cur.label}" 삭제`) }
  }
  let lastGroup = ''
  // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- the keys of the combobox and list below
  return <div className="cmdk" onKeyDown={onKey}>
    <input ref={input} className="input cmdk-input" autoFocus role="combobox" aria-expanded aria-controls="cmdk-list" aria-autocomplete="list"
      aria-activedescendant={cur ? `cmdk-${at}` : undefined} aria-label="찾기 · 명령" placeholder="화면 · variant · scenario · 보고서 · IP · 동작 (공백 = AND)"
      value={query} onChange={(e) => { setQuery(e.target.value); setActive(0) }} />
    <div id="cmdk-list" role="listbox" aria-label="결과" className="cmdk-list">
      {shown.map((c, i) => {
        const head = c.group !== lastGroup ? c.group : null
        lastGroup = c.group
        const pinnedMark = c.hash && pinned.some((v) => v.hash === normHash(c.hash!)) && c.group !== '고정'
        return <div key={c.id} role="presentation">
          {head && <div className="cmdk-group" role="presentation">{head}</div>}
          {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events -- keyboard goes through the combobox (arrows + Enter), as in the Variant picker */}
          <div id={`cmdk-${i}`} role="option" aria-selected={i === at} tabIndex={-1} className={`cmdk-item${i === at ? ' on' : ''}`}
            onMouseMove={() => { if (i !== at) setActive(i) }} onClick={() => c.run()}>
            <span className="cmdk-label">{c.label}{pinnedMark && <span className="faint" aria-label="고정됨"> ★</span>}</span>
            {c.detail && <span className="cmdk-detail mono">{c.detail}</span>}
          </div>
        </div>
      })}
      {failed && <div className="cmdk-empty" role="alert">{failed} 목록을 불러오지 못해 결과에서 빠져 있습니다. 서버 연결을 확인하고 다시 여세요.</div>}
      {!shown.length && <div className="cmdk-empty">{loading ? '불러오는 중…' : '맞는 항목이 없습니다. 다른 낱말로 찾거나 “Variant 고급 찾기”를 쓰세요.'}</div>}
    </div>
    <div className="cmdk-foot faint t-caption"><span>↑↓ 이동 · Enter 열기 · Alt+P 고정 · Shift+Delete 저장된 보기 삭제 · Esc 닫기</span>
      <span role="status">{note}</span></div>
  </div>
}
