// D-2 bundle budget: run after `npm run build`. The entry chunk is what every page pays; a page chunk is what one
// route adds. The ELK layout engine (worker + bundled fallback) is loaded only by graph views and is excluded.
// Raise a limit only on purpose, in the same change that needs it.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

// initialKb: every JS file index.html loads before the first screen (entry + the shared chunks the bundler splits off,
// e.g. react-dom) — the entry alone understates it once a lazy chunk shares a module with the entry.
const LIMITS = { entryKb: 220, initialKb: 245, pageKb: 180, cssKb: 100, totalJsKb: 1350 } // raw (minified) kB, ELK excluded
const dir = join(process.cwd(), 'dist', 'assets')
const files = readdirSync(dir).map((name) => ({ name, kb: statSync(join(dir, name)).size / 1024 }))
const js = files.filter((f) => f.name.endsWith('.js') && !/^elk/.test(f.name))
const entry = js.filter((f) => /^index-/.test(f.name))
const css = files.filter((f) => f.name.endsWith('.css'))
const fail = []
const kb = (n) => `${n.toFixed(1)} kB`
for (const f of entry) if (f.kb > LIMITS.entryKb) fail.push(`entry ${f.name} ${kb(f.kb)} > ${LIMITS.entryKb} kB`)
for (const f of js) if (!entry.includes(f) && f.kb > LIMITS.pageKb) fail.push(`chunk ${f.name} ${kb(f.kb)} > ${LIMITS.pageKb} kB`)
for (const f of css) if (f.kb > LIMITS.cssKb) fail.push(`css ${f.name} ${kb(f.kb)} > ${LIMITS.cssKb} kB`)
const html = readFileSync(join(process.cwd(), 'dist', 'index.html'), 'utf8')
const initialNames = [...html.matchAll(/assets\/([^"']+\.js)/g)].map((m) => m[1])
const initial = js.filter((f) => initialNames.includes(f.name))
const initialKb = initial.reduce((s, f) => s + f.kb, 0)
const initialGz = initial.reduce((s, f) => s + gzipSync(readFileSync(join(dir, f.name))).length / 1024, 0)
if (initialKb > LIMITS.initialKb) fail.push(`initial JS (${initial.length} files from index.html) ${kb(initialKb)} > ${LIMITS.initialKb} kB`)
const total = js.reduce((s, f) => s + f.kb, 0)
if (total > LIMITS.totalJsKb) fail.push(`all JS ${kb(total)} > ${LIMITS.totalJsKb} kB`)
const top = [...js].sort((a, b) => b.kb - a.kb).slice(0, 3)
const gz = entry.map((f) => kb(gzipSync(readFileSync(join(dir, f.name))).length / 1024)).join(', ')
console.log(`bundle: entry ${entry.map((f) => kb(f.kb)).join(', ')} (gzip ${gz}); initial ${kb(initialKb)} in ${initial.length} files (gzip ${kb(initialGz)}); largest chunks ${top.map((f) => `${f.name} ${kb(f.kb)}`).join(', ')}; all JS ${kb(total)} (ELK excluded)`)
if (fail.length) { console.error(`bundle budget exceeded:\n  ${fail.join('\n  ')}`); process.exit(1) }
