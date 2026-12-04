// D-1: one place for how numbers read on screen (digits, sign, missing value, grouping, unit).
// Output equals Number.prototype.toFixed for finite numbers so moving a call here never changes a displayed digit;
// what changes is that a missing / non-finite value reads "—" everywhere instead of "NaN", "undefined" or a crash.
// Frozen diagrams keep their own formatting.

export const MISSING = '—'
type Num = number | null | undefined

const finite = (v: Num): v is number => typeof v === 'number' && Number.isFinite(v)

/** `v.toFixed(digits)`; "—" when missing. */
export function num(v: Num, digits = 1): string {
  return finite(v) ? v.toFixed(digits) : MISSING
}

/** Signed difference: "+1.2", "-0.4", "0.0"; "—" when missing. */
export function signedNum(v: Num, digits = 1): string {
  if (!finite(v)) return MISSING
  const s = v.toFixed(digits)
  return v > 0 && Number(s) !== 0 ? `+${s}` : s
}

/** Thousands-grouped (1,234.5) with fixed digits; for counts and large mW / MB values in tables. */
export function grouped(v: Num, digits = 0): string {
  return finite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : MISSING
}

/** A ratio (0.123) as percent text ("12%"). */
export function pctOf(ratio: Num, digits = 0): string {
  return finite(ratio) ? `${(ratio * 100).toFixed(digits)}%` : MISSING
}

/** A value that is already in percent (12.3) as text ("12.3%"), optionally signed. */
export function pct(v: Num, digits = 1, signed = false): string {
  if (!finite(v)) return MISSING
  return `${signed ? signedNum(v, digits) : v.toFixed(digits)}%`
}

/** Quantity kinds and their usual digits on screen. */
export const QUANTITY = {
  mW: { unit: 'mW', digits: 1 }, mA: { unit: 'mA', digits: 0 }, MHz: { unit: 'MHz', digits: 0 }, mV: { unit: 'mV', digits: 0 },
  fps: { unit: 'fps', digits: 1 }, ms: { unit: 'ms', digits: 2 }, 'GB/s': { unit: 'GB/s', digits: 2 }, MB: { unit: 'MB', digits: 1 },
} as const
export type Quantity = keyof typeof QUANTITY

/** "123.4 mW" — value, a thin space-free single space, unit; "—" alone when missing. */
export function qty(v: Num, kind: Quantity, digits: number = QUANTITY[kind].digits, signed = false): string {
  if (!finite(v)) return MISSING
  return `${signed ? signedNum(v, digits) : v.toFixed(digits)} ${QUANTITY[kind].unit}`
}
