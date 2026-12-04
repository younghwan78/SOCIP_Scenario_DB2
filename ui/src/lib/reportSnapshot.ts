// R-4 (variant table inside a report) and R-3 (two report snapshots side by side), UI only. Both read the frozen
// `snapshot` of GET /arch/reports/{id} and only line its stored values up: no engine or report rule is computed here
// (a difference is B − A of two stored numbers). Unknown snapshot keys are ignored, missing ones read "—", so a
// snapshot from another engine / in-house build still opens.
import { getJson } from './api'
import type { ReportMeta } from './archExplore'

export interface SnapScenario {
  variant_id: string; scenario_id: string; fps?: number | null; spec_ok?: boolean | null
  power?: { total_mw?: number | null; cpu_mw?: number | null; hw_mw?: number | null; bw_mw?: number | null } | null
  bw_mbs?: number | null; sw_margin_pct?: number | null; sw_margin_basis?: string | null; reasons?: string[] | null
  cls?: { group?: string | null; resolution?: string | null; codec?: string | null } | null
  engine_rev?: string | null
}
interface SnapRisk { key?: string; label?: string; title?: string; severity?: string; status?: string; detail?: string }
export interface Snapshot {
  scenarios?: SnapScenario[]
  criteria?: { fps?: { ok?: number; total?: number; fail?: string[] }; power?: { ok?: number; over?: number; total?: number } }
  conclusion?: { risks?: { title?: string; detail?: string }[] }
  risk_register?: SnapRisk[]
  risks?: SnapRisk[]
  [key: string]: unknown
}
export interface ReportDetail extends ReportMeta { snapshot?: Snapshot | null }

export const reportSnapshotApi = {
  detail: (id: string) => getJson<ReportDetail>(`/arch/reports/${encodeURIComponent(id)}`),
}

/** R-4: one row per variant, the stored numbers as they are. */
export interface ScenarioRow {
  variant_id: string; scenario_id: string; group: string; fps: number | null; spec_ok: boolean | null
  total_mw: number | null; cpu_mw: number | null; hw_mw: number | null; bw_mw: number | null; bw_mbs: number | null
  sw_margin_pct: number | null; sw_margin_basis: string; reasons: string[]
}
const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
export function scenarioRows(s: Snapshot | null | undefined): ScenarioRow[] {
  return (s?.scenarios ?? []).filter((r) => r && typeof r.variant_id === 'string').map((r) => ({
    variant_id: r.variant_id, scenario_id: r.scenario_id ?? '', group: r.cls?.group ?? '', fps: n(r.fps), spec_ok: typeof r.spec_ok === 'boolean' ? r.spec_ok : null,
    total_mw: n(r.power?.total_mw), cpu_mw: n(r.power?.cpu_mw), hw_mw: n(r.power?.hw_mw), bw_mw: n(r.power?.bw_mw), bw_mbs: n(r.bw_mbs),
    sw_margin_pct: n(r.sw_margin_pct), sw_margin_basis: r.sw_margin_basis ?? '', reasons: Array.isArray(r.reasons) ? r.reasons : [],
  }))
}

/** R-3 per-variant line: A and B values and B − A; `only` marks a variant present in one report. */
export interface CompareRow {
  variant_id: string; scenario_id: string; only: 'a' | 'b' | null
  a: ScenarioRow | null; b: ScenarioRow | null
  d_total: number | null; d_cpu: number | null; d_hw: number | null; d_bw: number | null
  /** the part (CPU · IP · BW) with the largest |B − A|, for "CPU만 ×2.7" style reading */
  driver: 'cpu' | 'hw' | 'bw' | null; ratio: number | null
  spec_changed: boolean; fps_changed: boolean
}
const diff = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? null : b - a)

export function compareRows(a: Snapshot | null | undefined, b: Snapshot | null | undefined): CompareRow[] {
  const A = new Map(scenarioRows(a).map((r) => [`${r.scenario_id}|${r.variant_id}`, r]))
  const B = new Map(scenarioRows(b).map((r) => [`${r.scenario_id}|${r.variant_id}`, r]))
  const keys = [...new Set([...A.keys(), ...B.keys()])]
  return keys.map((k) => {
    const ra = A.get(k) ?? null, rb = B.get(k) ?? null
    const parts = (['cpu', 'hw', 'bw'] as const).map((p) => ({ p, d: diff(ra?.[`${p}_mw`], rb?.[`${p}_mw`]) }))
    const top = parts.filter((x) => x.d !== null && x.d !== 0).sort((x, y) => Math.abs(y.d!) - Math.abs(x.d!))[0]
    const av = top ? ra?.[`${top.p}_mw`] : null, bv = top ? rb?.[`${top.p}_mw`] : null
    return {
      variant_id: (ra ?? rb)!.variant_id, scenario_id: (ra ?? rb)!.scenario_id, only: ra && rb ? null : ra ? 'a' : 'b', a: ra, b: rb,
      d_total: diff(ra?.total_mw, rb?.total_mw), d_cpu: parts[0].d, d_hw: parts[1].d, d_bw: parts[2].d,
      driver: top?.p ?? null, ratio: av && bv != null && av !== 0 ? bv / av : null,
      spec_changed: !!ra && !!rb && ra.spec_ok !== rb.spec_ok, fps_changed: !!ra && !!rb && ra.fps !== rb.fps,
    }
  })
}

/** Risks of the register (else the snapshot risk list) by key: new in B, resolved (only in A), kept. */
export function compareRisks(a: Snapshot | null | undefined, b: Snapshot | null | undefined) {
  const list = (s: Snapshot | null | undefined) => (s?.risk_register?.length ? s.risk_register : s?.risks ?? [])
    .filter((r) => r.status !== 'closed').map((r) => ({ key: r.key ?? r.title ?? '', title: r.title ?? r.key ?? '', severity: r.severity ?? '' }))
  const la = list(a), lb = list(b)
  const ka = new Set(la.map((r) => r.key)), kb = new Set(lb.map((r) => r.key))
  return { added: lb.filter((r) => !ka.has(r.key)), resolved: la.filter((r) => !kb.has(r.key)), kept: lb.filter((r) => ka.has(r.key)) }
}

/** Criteria and conclusion lines of both snapshots (stored counts and titles only). */
export function compareCriteria(a: Snapshot | null | undefined, b: Snapshot | null | undefined) {
  const fps = (s?: Snapshot | null) => (s?.criteria?.fps ? `${s.criteria.fps.ok ?? '—'} / ${s.criteria.fps.total ?? '—'}` : '—')
  const power = (s?: Snapshot | null) => (s?.criteria?.power ? `이하 ${s.criteria.power.ok ?? '—'} · 초과 ${s.criteria.power.over ?? '—'} / ${s.criteria.power.total ?? '—'}` : '—')
  const titles = (s?: Snapshot | null) => (s?.conclusion?.risks ?? []).map((r) => r.title ?? '').filter(Boolean)
  const ta = titles(a), tb = titles(b)
  return {
    rows: [{ label: '① fps 만족', a: fps(a), b: fps(b) }, { label: '② 전과제 대비 전력', a: power(a), b: power(b) },
      { label: 'variant 수', a: String(a?.scenarios?.length ?? '—'), b: String(b?.scenarios?.length ?? '—') }],
    conclusionAdded: tb.filter((t) => !ta.includes(t)), conclusionDropped: ta.filter((t) => !tb.includes(t)),
  }
}
