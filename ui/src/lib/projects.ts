// Project (SoC 과제) scoping and cross-project scenario matching.
import type { CatalogItem } from './api'

export interface ProjectInfo {
  id: string
  soc: string
  board: string
  name: string
  scenarios: number
  variants: number
}

export const socLabel = (s?: string | null) => (s ?? '').replace(/^soc-/, '').replace(/^exynos/i, 'Exynos') || 'SoC 미정'
export const projLabel = (p: string) => p.replace(/^proj-/, '').toUpperCase()

/** Pre-2026-09-26 scenario ids → unified canonical use case (uc-<domain>-<use case>). */
export const LEGACY_CANONICAL: Record<string, string> = {
  'uc-camera-recording': 'uc-cam-recording', 'uc-camera-recording-apv': 'uc-cam-recording-apv', 'uc-camera-preview': 'uc-cam-preview',
  'uc-camera-capture': 'uc-cam-capture', 'uc-video-playback-local': 'uc-vid-playback-local', 'uc-youtube-playback': 'uc-vid-youtube',
  'uc-video-call': 'uc-call-video', 'uc-voice-call': 'uc-call-voice', 'uc-audio-mp3-playback': 'uc-aud-mp3-playback',
  'uc-audio-streaming': 'uc-aud-streaming', 'uc-gallery-display': 'uc-disp-gallery',
}

/** Canonical use case of any scenario id: drop the SoC suffix (-e2600, -e2800c) and map legacy names. */
export function canonicalKey(id: string | undefined | null): string {
  const base = String(id ?? '').replace(/-e\d{4}[a-z]*$/, '')
  return LEGACY_CANONICAL[base] ?? base
}

/** Cross-project join key: metadata.canonical_usecase, else derived from the scenario id. */
export const canonicalOf = (c: Pick<CatalogItem, 'scenario_id' | 'canonical_usecase'>): string => canonicalKey(c.canonical_usecase || c.scenario_id)

export function projectsOf(catalog: CatalogItem[]): ProjectInfo[] {
  const m = new Map<string, ProjectInfo>()
  for (const c of catalog) {
    const p = m.get(c.project_id) ?? { id: c.project_id, soc: socLabel(c.soc_ref), board: c.board_type ?? projLabel(c.project_id), name: c.project_name ?? '', scenarios: 0, variants: 0 }
    p.scenarios += 1
    p.variants += c.variant_count
    m.set(c.project_id, p)
  }
  return [...m.values()].sort((a, b) => a.soc.localeCompare(b.soc, undefined, { numeric: true }) || a.id.localeCompare(b.id))
}

export const projectText = (p: ProjectInfo | undefined) => (p ? `${p.soc} · ${p.board}` : '')
/** Narrow top bar (≤ 1600 px): "Exynos2600 · SM-S947B" → "E2600 · S947B". */
export const projectShort = (p: ProjectInfo) => `${p.soc.replace(/^Exynos\s*/i, 'E')} · ${p.board.replace(/^SM-/i, '')}`

/** Short tag distinguishing projects in labels (e.g. "2700·E2700-REF" → "2700"). */
export function projectTag(p: ProjectInfo | undefined, all: ProjectInfo[]): string {
  if (!p) return '?'
  const num = p.soc.match(/\d{3,}/)?.[0]
  const sameSoc = all.filter((x) => x.soc === p.soc).length > 1
  return num && !sameSoc ? num : `${num ?? p.soc}/${p.board}`
}

/** Scenario of `project` matching the canonical use case of `from` (same scenario in another 과제). */
export function counterpart(catalog: CatalogItem[], from: CatalogItem | undefined, project: string): CatalogItem | undefined {
  const inProject = catalog.filter((c) => c.project_id === project)
  if (!from) return undefined
  return inProject.find((c) => canonicalOf(c) === canonicalOf(from)) ?? inProject.find((c) => c.scenario_name === from.scenario_name)
}

export const DEFAULT_CANONICAL = 'uc-cam-recording'

/** Default scenario inside a project: camera recording if present, else the first. */
export function defaultScenario(scoped: CatalogItem[]): CatalogItem | undefined {
  return scoped.find((c) => canonicalOf(c) === DEFAULT_CANONICAL) ?? scoped.find((c) => c.scenario_name === 'Camera Recording') ?? scoped[0]
}

// ---- comparison set: ordered (scenario, variant) pairs, first = reference ----
export interface CompareItem { scenario: string; variant: string }
const SEP = '~'

export function parseItems(raw: string | undefined): CompareItem[] {
  const out: CompareItem[] = []
  for (const tok of (raw ?? '').split(',').filter(Boolean)) {
    const i = tok.indexOf(SEP)
    if (i <= 0) continue
    const it = { scenario: tok.slice(0, i), variant: tok.slice(i + 1) }
    if (it.variant && !out.some((o) => o.scenario === it.scenario && o.variant === it.variant)) out.push(it)
  }
  return out
}

export const formatItems = (items: CompareItem[]) => items.map((i) => `${i.scenario}${SEP}${i.variant}`).join(',')

/** Legacy `scenario` + `variants=a,b` URLs map onto items. */
export function compareItems(params: Record<string, string>, scenario: string, variant: string): CompareItem[] {
  const items = parseItems(params.items)
  if (items.length) return items
  const ids = (params.variants ?? variant).split(',').filter(Boolean)
  return [...new Set(ids)].map((v) => ({ scenario, variant: v }))
}

export function addItem(items: CompareItem[], add: CompareItem): CompareItem[] {
  return items.some((i) => i.scenario === add.scenario && i.variant === add.variant) ? items : [...items, add]
}

// ---- Compare set persistence: kept until the user clears it (survives page changes and reloads)
const COMPARE_KEY = 'scenariodb.compare.items'
/** Last compare set as the ``items`` URL value, or '' when none is kept. Storage may be unavailable. */
export function loadCompareSet(): string {
  try { return window.localStorage.getItem(COMPARE_KEY) ?? '' } catch { return '' }
}
export function saveCompareSet(items: string | undefined): void {
  try {
    if (items && parseItems(items).length) window.localStorage.setItem(COMPARE_KEY, items)
    else window.localStorage.removeItem(COMPARE_KEY)
  } catch { /* private window / blocked storage: the set simply is not kept */ }
}
