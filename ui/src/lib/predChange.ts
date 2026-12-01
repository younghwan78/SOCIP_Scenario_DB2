/** R-5: a registration that replaced an earlier one either moved the number or re-registered it within
 * SAME_VALUE_MW (a re-run after an engine or data refresh that changed nothing for this variant). Only the first is
 * a change worth explaining; mixing them made every refresh read as "everything changed". The second is worded as
 * "below the change threshold", not "same value": two values either side of a rounding edge (100.04 → 100.06) can
 * still show as 100.0 and 100.1. */
export const SAME_VALUE_MW = 0.05   // below the 0.1 mW the tables show

export type PreviousReg = { delta_mw: number } | null | undefined

export const isValueChange = (previous: PreviousReg) => !!previous && Math.abs(previous.delta_mw) >= SAME_VALUE_MW
export const isReRegistration = (previous: PreviousReg) => !!previous && Math.abs(previous.delta_mw) < SAME_VALUE_MW

export function splitChanges<R extends { previous?: PreviousReg }>(rows: R[]) {
  const changed = rows.filter((r) => isValueChange(r.previous))
  const same = rows.filter((r) => isReRegistration(r.previous))
  const first = rows.length - changed.length - same.length
  const meanDelta = changed.length ? changed.reduce((s, r) => s + (r.previous?.delta_mw ?? 0), 0) / changed.length : null
  return { changed, same, first, meanDelta }
}
