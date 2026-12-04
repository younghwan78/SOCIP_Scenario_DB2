// V-17: API error text in the user's words. ApiError messages read "422 Unprocessable Entity — /cpu/rebalance · detail"
// (GET and the admitted POST) or "… — /path: detail" (plain POST); see lib/api.ts.

export interface ApiErrorParts { status: number | null; path: string | null; detail: string }

/** "timing coupling: timing coupling: X" → "timing coupling: X" — a server wrapper that repeats its own prefix. */
export function dedupePrefix(text: string): string {
  return text.replace(/^([^:\n]{1,60}: )(?:\1)+/, '$1')
}

/** Status, path and detail of an ApiError message; anything else is all detail. */
export function parseApiError(text: string): ApiErrorParts {
  const m = /^(\d{3})\b[^—]*—\s*(\/\S*?)(?:(?:\s·\s|:\s)([\s\S]*))?$/.exec(text.trim())
  if (!m) return { status: null, path: null, detail: dedupePrefix(text.trim()) }
  return { status: Number(m[1]), path: m[2], detail: dedupePrefix((m[3] ?? '').trim()) }
}

/** The CPU rebalance / sweep refused the run because the CPU fps differs from the profile variant's Timing Budget
 * period (services/cpu.py _timing_coupling, only while the timing coupling is enforced). */
export const isFpsMismatch = (text: string) => /fps does not match the scenario variant/i.test(text)
