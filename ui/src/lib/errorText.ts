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

/** D-7 · D-8 (UI only): what a failed read means and what to do, by status. The server text stays as the detail. */
export interface ErrorExplained { title: string; next: string | null; retryable: boolean; parts: ApiErrorParts }
export function explainError(text: string): ErrorExplained {
  const parts = parseApiError(text)
  const s = parts.status
  if (s === 401) return { title: '인증이 필요합니다', next: '설정 → API 연결에서 API key를 확인하세요.', retryable: false, parts }
  if (s === 403) return { title: '권한 없음', next: '이 동작에 필요한 역할(writer 이상)이 이 API key에 없습니다. 관리자에게 역할을 요청하세요.', retryable: false, parts }
  if (s === 404) return { title: '대상을 찾을 수 없습니다', next: '다른 scenario · variant를 고르거나, DB에 해당 데이터가 적재되었는지 확인하세요.', retryable: false, parts }
  if (s === 409) return { title: '다른 변경과 충돌했습니다', next: '최신 내용을 다시 불러온 뒤 다시 시도하세요.', retryable: true, parts }
  if (s === 422) return { title: '입력 조건을 서버가 받지 않았습니다', next: '아래 자세히의 이유를 보고 조건을 고치세요.', retryable: false, parts }
  if (s === 429 || s === 503) return { title: '서버가 바쁩니다', next: '잠시 뒤 다시 시도하세요.', retryable: true, parts }
  if (s !== null && s >= 500) return { title: '서버 오류', next: '다시 시도해도 같으면 API 로그를 확인하세요.', retryable: true, parts }
  if (s === null && /failed to fetch|networkerror|load failed|network request failed/i.test(text))
    return { title: 'API에 연결할 수 없습니다', next: 'FastAPI(:18000)가 실행 중인지, 네트워크를 확인하세요.', retryable: true, parts }
  return { title: '불러오지 못했습니다', next: null, retryable: true, parts }
}
