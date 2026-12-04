// Replays the recorded API exchanges (tests/fixtures/api-fixture.json.gz, recorded with src/test/recordApi.ts from the
// E2600 offsite fixture) so whole pages render in jsdom without a database: route smoke + frozen-diagram
// fingerprints (D-2). Requests that were not recorded answer 404 and are listed in `misses`.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

export interface Fixture { routes: Record<string, { hash: string; requests: number }>; exchanges: Record<string, { status: number; response: string }> }

let cached: Fixture | null = null
export function loadFixture(): Fixture {
  cached ??= JSON.parse(gunzipSync(readFileSync(resolve(process.cwd(), 'tests/fixtures/api-fixture.json.gz'))).toString('utf-8')) as Fixture
  return cached
}

export function replayFetch(fixture: Fixture) {
  const misses: string[] = []
  let inFlight = 0, lastActivity = Date.now()
  const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://localhost/')
    const at = url.pathname.indexOf('/api/v1')
    const path = at >= 0 ? url.pathname.slice(at + 7) + url.search : url.pathname
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = typeof init?.body === 'string' ? init.body : null
    const key = `${method} ${path}${body ? ` ${body}` : ''}`
    inFlight++; lastActivity = Date.now()
    try {
      await new Promise((r) => setTimeout(r, 0))
      const hit = fixture.exchanges[key]
      if (!hit) { misses.push(key.slice(0, 160)); return new Response(JSON.stringify({ detail: 'not recorded' }), { status: 404, headers: { 'Content-Type': 'application/json' } }) }
      return new Response(hit.response, { status: hit.status, headers: { 'Content-Type': 'application/json' } })
    } finally { inFlight--; lastActivity = Date.now() }
  }
  return { fetcher, misses, idleFor: () => (inFlight ? 0 : Date.now() - lastActivity) }
}

/** The app's CSS in import order (tokens → styles → component CSS → theme), for computed-style fingerprints. Vitest does
 * not apply CSS imports, so the files are injected as <style> elements. Custom properties are resolved here because
 * jsdom leaves var() unresolved. */
export function loadAppCss(): { css: string; vars: Map<string, string> } {
  const src = resolve(process.cwd(), 'src')
  const files: string[] = []
  const walk = (dir: string) => readdirSync(dir).sort().forEach((n) => { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith('.css')) files.push(p) })
  walk(src)
  const first = ['tokens.css', 'styles.css'].map((n) => join(src, n)), last = [join(src, 'theme.css')]
  const ordered = [...first, ...files.filter((f) => !first.includes(f) && !last.includes(f)), ...last]
  const css = ordered.map((f) => readFileSync(f, 'utf-8')).join('\n')
  const vars = new Map<string, string>()
  for (const m of css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) vars.set(m[1], m[2].trim())
  return { css, vars }
}

const STYLE_PROPS: [string, string][] = [['font-size', 'fs'], ['font-family', 'ff'], ['font-weight', 'fw'], ['line-height', 'lh'], ['color', 'c'],
  ['fill', 'fill'], ['stroke', 'stroke'], ['stroke-width', 'sw'], ['background-color', 'bg'], ['opacity', 'op'], ['letter-spacing', 'ls']]

function resolveVars(value: string, vars: Map<string, string>, depth = 0): string {
  if (depth > 8 || !value.includes('var(')) return value
  return resolveVars(value.replace(/var\((--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (_, name: string, fb?: string) => vars.get(name) ?? fb ?? ''), vars, depth + 1)
}

/** Canonical DOM text for fingerprints: tags, sorted attributes, text, and (with `vars`) the cascaded font / colour /
 * stroke declarations of each element; React useId values normalised. */
export function fingerprint(el: Element, vars?: Map<string, string>): string {
  const out: string[] = []
  const norm = (v: string) => v.replace(/:r[0-9a-z]+:/g, ':id:').replace(/«r[0-9a-z]+»/g, ':id:')
  const walk = (node: Node, depth: number) => {
    const pad = ' '.repeat(depth)
    if (node.nodeType === 3) { const t = node.textContent?.trim(); if (t) out.push(`${pad}"${norm(t)}"`); return }
    if (node.nodeType !== 1) return
    const e = node as Element
    const attrs = [...e.attributes].map((a) => `${a.name}=${JSON.stringify(norm(a.value))}`).sort().join(' ')
    let style = ''
    if (vars) {
      const cs = getComputedStyle(e)
      style = STYLE_PROPS.map(([prop, short]) => { const v = cs.getPropertyValue(prop); return v ? `${short}=${resolveVars(v, vars)}` : '' }).filter(Boolean).join(';')
    }
    out.push(`${pad}<${e.tagName.toLowerCase()}${attrs ? ` ${attrs}` : ''}>${style ? ` {${style}}` : ''}`)
    e.childNodes.forEach((c) => walk(c, depth + 1))
  }
  walk(el, 0)
  return out.join('\n') + '\n'
}
