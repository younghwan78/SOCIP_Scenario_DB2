// Hash router with shareable query context: #/pipeline?project=…&scenario=…&variant=…
import { useCallback, useEffect, useState } from 'react'
import { withReadSignal } from './readRequestScope'

export type Page = 'home' | 'explorer' | 'matrix' | 'pipeline' | 'behavior' | 'compare' | 'timing' | 'timing-fleet' | 'explore' | 'predictions' | 'reports' | 'calibration' | 'cpu' | 'whatif' | 'library' | 'settings' | 'design'
export interface Route { page: Page; params: Record<string, string> }

const PAGES: Page[] = ['home', 'explorer', 'matrix', 'pipeline', 'behavior', 'compare', 'timing', 'timing-fleet', 'explore', 'predictions', 'reports', 'calibration', 'cpu', 'whatif', 'library', 'settings',
  // D-3: the primitive / token catalog exists only in the dev server (npm run dev); a build lands '#/design' on Home
  ...(import.meta.env.DEV ? ['design' as const] : [])]

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '')
  const [path, query = ''] = raw.split('?')
  // '#/' (brand link) and unknown paths land on Home
  const page = (PAGES as string[]).includes(path) ? (path as Page) : 'home'
  const params: Record<string, string> = {}
  new URLSearchParams(query).forEach((v, k) => { params[k] = v })
  return { page, params }
}

export function formatHash(route: Route): string {
  const q = new URLSearchParams(Object.entries(route.params).filter(([, v]) => v !== undefined && v !== ''))
  const s = q.toString()
  return `#/${route.page}${s ? `?${s}` : ''}`
}

/** Context keys carried across pages. */
export const CONTEXT_KEYS = ['project', 'scenario', 'variant', 'experiment'] as const

export type NavTarget = { page?: Page; params?: Record<string, string | undefined> }

/** A comparison belongs to one scenario; repeated picks must not duplicate columns. */
export function addComparison(currentScenario: string, currentIds: string, scenario: string, variant: string): string {
  const ids = currentScenario === scenario ? currentIds.split(',').filter(Boolean) : []
  return [...new Set([...ids, variant])].join(',')
}

export function useRoute(): [Route, (next: NavTarget, replace?: boolean) => void] {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash))
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash))
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const navigate = useCallback((next: NavTarget, replace = false) => {
    const cur = parseHash(window.location.hash)
    const page = next.page ?? cur.page
    // Context keys persist across pages; page-specific keys reset on page change.
    const base: Record<string, string> = {}
    for (const k of CONTEXT_KEYS) if (cur.params[k]) base[k] = cur.params[k]
    const carry = page === cur.page ? cur.params : base
    const params: Record<string, string> = { ...carry }
    for (const [k, v] of Object.entries(next.params ?? {})) {
      if (v === undefined || v === '') delete params[k]
      else params[k] = v
    }
    const hash = formatHash({ page, params })
    if (replace) window.history.replaceState(page === cur.page ? window.history.state : null, '', hash)
    else window.history.pushState(null, '', hash)
    setRoute({ page, params })
  }, [])
  return [route, navigate]
}

export interface AsyncState<T> { data: T | undefined; error: string | undefined; loading: boolean; retry: () => void }

/** An async read tied to `deps`. `retry` runs it again with the same deps (the error state's "다시 시도", D-7). */
export function useAsync<T>(fn: (signal: AbortSignal) => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const key = [...deps, attempt]
  const [state, setState] = useState<{ data: T | undefined; error: string | undefined; loading: boolean; deps: unknown[]; retry: () => void }>(
    { data: undefined, error: undefined, loading: true, deps: key, retry })
  useEffect(() => {
    let alive = true
    const controller = new AbortController()
    setState({ data: undefined, error: undefined, loading: true, deps: key, retry })
    Promise.resolve().then(() => withReadSignal(controller.signal, () => fn(controller.signal))).then((data) => { if (alive) setState({ data, error: undefined, loading: false, deps: key, retry }) })
      .catch((e: unknown) => { if (alive) setState({ data: undefined, error: e instanceof Error ? e.message : String(e), loading: false, deps: key, retry }) })
    return () => { alive = false; controller.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, key)
  // Hide the old result during the render before the new effect runs as well.
  return key.length === state.deps.length && key.every((v, i) => Object.is(v, state.deps[i])) ? state : { data: undefined, error: undefined, loading: true, retry }
}
