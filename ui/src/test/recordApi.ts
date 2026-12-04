// Dev-only API recorder for the route smoke / frozen-diagram fingerprint fixtures (D-2).
// In a dev build, sessionStorage['sdb.recordApi'] = '1' + reload wraps fetch before the app starts and keeps every
// /api/ exchange in window.__SDB_API_RECORD__ (method, path relative to /api/v1, request body, status, response
// text). steps are in tests/fixtures/README.md. Production builds drop this code (import.meta.env.DEV is false).
export interface RecordedExchange { method: string; path: string; body: string | null; status: number; response: string }

export function installApiRecorder(): void {
  if (!import.meta.env.DEV) return
  try { if (sessionStorage.getItem('sdb.recordApi') !== '1') return } catch { return }
  const w = window as unknown as { __SDB_API_RECORD__?: RecordedExchange[] }
  const log: RecordedExchange[] = (w.__SDB_API_RECORD__ = [])
  const original = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await original(input, init)
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href)
    const at = url.pathname.indexOf('/api/v1')
    if (at >= 0) {
      const body = typeof init?.body === 'string' ? init.body : null
      res.clone().text().then((response) => log.push({ method: (init?.method ?? 'GET').toUpperCase(), path: url.pathname.slice(at + 7) + url.search, body, status: res.status, response }))
    }
    return res
  }
}
