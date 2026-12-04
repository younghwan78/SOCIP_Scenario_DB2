// D-5: recent pages, pinned items and saved views, kept in this browser per identity (API key id, else the declared
// recorder ID, else "local") so two people sharing a PC do not share lists. A view is a hash route: the link
// reproduces it on any machine; nothing here goes to the server.
import { useCallback, useSyncExternalStore } from 'react'
import { actorIdentity } from './auth'

export interface ViewRef { hash: string; label: string; at: string }
type Kind = 'recent' | 'pinned' | 'saved'
const LIMIT: Record<Kind, number> = { recent: 12, pinned: 30, saved: 50 }
const EVENT = 'sdb-views-changed'

const keyOf = (kind: Kind) => `sdb.views.${kind}.${actorIdentity() || 'local'}`
export function readViews(kind: Kind): ViewRef[] {
  try {
    const v = JSON.parse(localStorage.getItem(keyOf(kind)) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is ViewRef => !!x && typeof (x as ViewRef).hash === 'string' && typeof (x as ViewRef).label === 'string') : []
  } catch { return [] }
}
function write(kind: Kind, list: ViewRef[]) {
  try { localStorage.setItem(keyOf(kind), JSON.stringify(list.slice(0, LIMIT[kind]))) } catch { /* storage full / unavailable */ }
  window.dispatchEvent(new Event(EVENT))
}

/** Normalised hash: "#/page?a=1&b=2" with the query keys sorted, so the same view is one entry. */
export function normHash(hash: string): string {
  const raw = hash.replace(/^#?\/?/, '')
  const [path, query = ''] = raw.split('?')
  const p = new URLSearchParams(query)
  const sorted = [...p.entries()].filter(([, v]) => v !== '').sort(([a], [b]) => a.localeCompare(b))
  const qs = new URLSearchParams(sorted).toString()
  return `#/${path}${qs ? `?${qs}` : ''}`
}

export function rememberPage(hash: string, label: string) {
  const h = normHash(hash)
  write('recent', [{ hash: h, label, at: new Date().toISOString() }, ...readViews('recent').filter((v) => v.hash !== h)])
}
export function togglePin(hash: string, label: string): boolean {
  const h = normHash(hash), list = readViews('pinned')
  const on = !list.some((v) => v.hash === h)
  write('pinned', on ? [{ hash: h, label, at: new Date().toISOString() }, ...list] : list.filter((v) => v.hash !== h))
  return on
}
export function saveView(hash: string, label: string) {
  const h = normHash(hash), name = label.trim()
  if (!name) return
  write('saved', [{ hash: h, label: name, at: new Date().toISOString() }, ...readViews('saved').filter((v) => v.label !== name)])
}
export function removeSaved(label: string) { write('saved', readViews('saved').filter((v) => v.label !== label)) }

/** The lists, re-read when any of them changes (this tab or another). */
export function useViews(kind: Kind): ViewRef[] {
  const subscribe = useCallback((fn: () => void) => {
    window.addEventListener(EVENT, fn); window.addEventListener('storage', fn)
    return () => { window.removeEventListener(EVENT, fn); window.removeEventListener('storage', fn) }
  }, [])
  const snap = useSyncExternalStore(subscribe, () => localStorage.getItem(keyOf(kind)) ?? '[]')
  return parseList(snap)
}
const parsed = new Map<string, ViewRef[]>()
function parseList(text: string): ViewRef[] {
  let v = parsed.get(text)
  if (!v) { try { v = JSON.parse(text) as ViewRef[] } catch { v = [] } parsed.clear(); parsed.set(text, v) }
  return v
}
