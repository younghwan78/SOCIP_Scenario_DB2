// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { delimited, exportSvgs, exportTables, fileStem, spreadsheetSafe, svgText, tableRows, tablesText } from './exporting'
import { Card } from '../components/ui/Card'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
afterEach(() => { document.body.innerHTML = '' })

const html = (s: string) => { const d = document.createElement('div'); d.innerHTML = s; document.body.appendChild(d); return d }

it('reads a table as shown: hint buttons and hidden helper text left out, colspan keeps columns aligned', () => {
  const d = html(`<table><thead><tr><th>IP</th><th colspan="2">Power <span class="hint"><button class="hint-trigger">ⓘ</button><span role="tooltip">설명</span></span></th></tr></thead>
    <tbody><tr><td>ISP</td><td>12.5</td><td>mW</td></tr><tr><td>MFC,  "HEVC"</td><td>3</td><td><span aria-hidden="true">▲</span>mW</td></tr></tbody></table>`)
  const rows = tableRows(d.querySelector('table')!)
  expect(rows).toEqual([['IP', 'Power', ''], ['ISP', '12.5', 'mW'], ['MFC, "HEVC"', '3', 'mW']])
  expect(delimited(rows, 'csv').split('\r\n')[2]).toBe('"MFC, ""HEVC""",3,mW')
  expect(delimited(rows, 'tsv').split('\n')[1]).toBe('ISP\t12.5\tmW')
})

it('defuses spreadsheet formulas in CSV / TSV cells but keeps signed numbers numeric', () => {
  expect(['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx'].map(spreadsheetSafe)).toEqual(["'=1+1", "'+SUM(A1)", "'-2+3", "'@cmd", "'\tx"])
  expect(['-12.5', '+3%', '1,200', '-1e-3', 'ISP', '—'].map(spreadsheetSafe)).toEqual(['-12.5', '+3%', '1,200', '-1e-3', 'ISP', '—'])
  expect(delimited([['=HYPERLINK("http://x","c")', '-4.0']], 'csv')).toBe(`"'=HYPERLINK(""http://x"",""c"")",-4.0`)
  expect(delimited([['=1+1', '-4.0']], 'tsv')).toBe("'=1+1\t-4.0")
})

it('skips frozen areas, one-row tables and icon-size SVGs', () => {
  const d = html(`<table><tr><td>only one row</td></tr></table>
    <table><tr><th>a</th></tr><tr><td>1</td></tr></table>
    <div class="workspace"><table><tr><th>x</th></tr><tr><td>2</td></tr></table><svg viewBox="0 0 400 200"></svg></div>
    <svg viewBox="0 0 400 200"><rect width="10" height="10"/></svg><button><svg viewBox="0 0 400 200"></svg></button><svg viewBox="0 0 16 16"></svg>`)
  expect(exportTables(d)).toHaveLength(1)
  expect(tablesText(exportTables(d), 'csv')).toBe('a\r\n1')
  expect(exportSvgs(d)).toHaveLength(1)
})

it('a standalone SVG carries its computed presentation styles and size', () => {
  const style = document.createElement('style'); style.textContent = '.bar { fill: rgb(0, 114, 178); }'; document.head.appendChild(style)
  const d = html('<svg viewBox="0 0 300 100"><rect class="bar" width="10" height="10"/></svg>')
  const text = svgText(d.querySelector('svg')!)
  expect(text).toContain('xmlns="http://www.w3.org/2000/svg"')
  expect(text).toContain('width="300"')
  expect(text).toMatch(/<rect[^>]*style="[^"]*fill:\s*rgb\(0, 114, 178\)/)
  style.remove()
})

it('file names come from the card title', () => { expect(fileStem('① 1 frame 예산 — stage별 slot')).toBe('①-1-frame-예산-stage별-slot') })

it('Card offers the export menu only when its body holds a table, and copies it', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  const host = document.createElement('div'); document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(<>
    <Card id="t1" title="IP 표"><table><tbody><tr><th>IP</th><th>mW</th></tr><tr><td>ISP</td><td>1.0</td></tr></tbody></table></Card>
    <Card id="t2" title="글만"><p>text</p></Card>
    <Card id="t3" title="④ Pipeline timeline" foldable={false}><table><tbody><tr><th>a</th></tr><tr><td>1</td></tr></tbody></table></Card>
  </>))
  const menus = host.querySelectorAll('details.card-export')
  expect(menus).toHaveLength(1)
  expect(menus[0].closest('section')?.getAttribute('aria-label')).toBe('IP 표')
  await act(async () => { [...menus[0].querySelectorAll('button')].find((b) => b.textContent?.startsWith('표 복사'))!.click() })
  expect(writeText).toHaveBeenCalledWith('IP\tmW\nISP\t1.0')
  act(() => root.unmount())
})
