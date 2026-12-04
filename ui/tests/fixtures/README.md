# Recorded API fixture and frozen-diagram fingerprints

`tests/routes.smoke.test.tsx` renders every route in jsdom from `api-fixture.json.gz` (no database, no browser) and
checks: no ErrorBoundary, no `console.error`, no request missing from the fixture, a `<main>` landmark. For the frozen
diagrams (IP sequence, DMA graph, IP internal, simulation timeline, Behavior timeline / flow, ④ Gantt) it compares a
DOM fingerprint (tags, attributes, text and the cascaded font / colour / stroke declarations) with
`fingerprints/<route>.txt`. jsdom has no layout, so box sizes and text widths are not covered.

## When a fingerprint fails

The diagram's DOM or CSS changed. If the change is deliberate, update the baselines and review the diff:

```
npx vitest run tests/routes.smoke.test.tsx -u
git diff tests/fixtures/fingerprints
```

## Re-recording the fixture (after an API change)

1. Run the API (`scenario_db_r88`) and the Vite dev server (`npm run dev`).
2. Start a receiver that writes each POST body to a file (any small local HTTP server on 127.0.0.1:3031 with CORS).
3. In the dev page: `sessionStorage.setItem('sdb.recordApi', '1')`, clear `sdb.*` keys from localStorage, then for each
   route in `api-fixture.json.gz` (`routes[*].hash`) open `/?r=N#<hash>`, wait until loading stops, and POST
   `{ route: location.hash, log: window.__SDB_API_RECORD__ }` to the receiver (`src/test/recordApi.ts` fills the log).
4. Merge the logs into `{ routes: { name: { hash, requests } }, exchanges: { "METHOD path[ body]": { status, response } } }`,
   gzip it to `api-fixture.json.gz`, then run the test with `-u` and review the fingerprint diff.

Data: project `proj-sm-s947b`, scenario `uc-cam-recording-e2600`, variant `cam-rec-r1-uhd30-vdis` (E2600 offsite
fixture with assumed values).
