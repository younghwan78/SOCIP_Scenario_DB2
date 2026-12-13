// D-10: copy / CSV for any rendered table and SVG / PNG for any rendered chart, read from the DOM as shown, so the
// 98 hand-made tables and the charts get the same tools as DataTable without touching how each one is built.
// Frozen diagram areas are never offered (FROZEN_ROOTS); the export reads, it never changes the page.

export const FROZEN_ROOTS = '.workspace, .ipv-page, .behavior-pane, section.tb-card[aria-label^="④"]'

/** What a cell reads as on paper: text without the Hint "ⓘ" buttons, sort arrows or hidden helper text. */
function cellText(cell: Element): string {
  const c = cell.cloneNode(true) as Element
  c.querySelectorAll('.hint-trigger, [role=tooltip], [aria-hidden=true], .sr-only, button.tb-mini, .dt-resize').forEach((x) => x.remove())
  return (c.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** Rows of a table as text; a colspan repeats an empty cell so columns stay aligned in a spreadsheet. */
export function tableRows(table: HTMLTableElement): string[][] {
  const out: string[][] = []
  for (const tr of Array.from(table.rows)) {
    if ((tr as HTMLElement).hidden) continue
    const row: string[] = []
    for (const cell of Array.from(tr.cells)) {
      row.push(cellText(cell))
      for (let i = 1; i < (cell.colSpan || 1); i++) row.push('')
    }
    if (row.some((x) => x !== '')) out.push(row)
  }
  return out
}

// A cell that starts with = + - @ (or a tab / CR) runs as a formula when a spreadsheet opens the file or takes the
// paste, and cell text includes user-written titles and comments. Plain numbers (-1.5, +3%, 1,200) stay numbers.
const NUMBER = /^[+-]?(\d[\d,]*)?(\.\d+)?([eE][+-]?\d+)?%?$/
export const spreadsheetSafe = (s: string) => (/^[=+\-@\t\r]/.test(s) && !NUMBER.test(s) ? `'${s}` : s)
export const csvCell = (raw: string) => {
  const s = spreadsheetSafe(raw)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export const tsvCell = (s: string) => spreadsheetSafe(s.replace(/[\t\r\n]+/g, ' '))
export function delimited(rows: string[][], kind: 'csv' | 'tsv'): string {
  return rows.map((r) => r.map(kind === 'csv' ? csvCell : tsvCell).join(kind === 'csv' ? ',' : '\t')).join(kind === 'csv' ? '\r\n' : '\n')
}

/** Tables under `root` that are not inside a frozen area. */
export function exportTables(root: Element): HTMLTableElement[] {
  return Array.from(root.querySelectorAll('table')).filter((t) => !t.closest(FROZEN_ROOTS) && t.rows.length > 1)
}

/** Several tables of one card go one after another, separated by an empty line. */
export function tablesText(tables: HTMLTableElement[], kind: 'csv' | 'tsv'): string {
  return tables.map((t) => delimited(tableRows(t), kind)).join(kind === 'csv' ? '\r\n\r\n' : '\n\n')
}

const svgSize = (svg: SVGSVGElement) => {
  const vb = svg.viewBox?.baseVal
  const r = svg.getBoundingClientRect()
  const w = r.width || vb?.width || Number(svg.getAttribute('width')) || 0
  const h = r.height || vb?.height || Number(svg.getAttribute('height')) || 0
  return { w, h }
}

/** Charts under `root`: SVGs of chart size (not icons), outside frozen areas and controls. */
export function exportSvgs(root: Element): SVGSVGElement[] {
  return Array.from(root.querySelectorAll('svg')).filter((s) => !s.closest(FROZEN_ROOTS) && !s.closest('button, a, .hint, .badge, .chip') && !s.parentElement?.closest('svg')
    && svgSize(s).w >= 120 && svgSize(s).h >= 60)
}

// presentation properties that come from CSS classes / tokens and must travel with a standalone file
const SVG_PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-opacity', 'opacity', 'font-size', 'font-family',
  'font-weight', 'text-anchor', 'dominant-baseline', 'visibility', 'display']

/** A standalone SVG document: computed presentation styles inlined (CSS classes and var() do not travel). */
export function svgText(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement
  const src = [svg, ...Array.from(svg.querySelectorAll('*'))]
  const dst = [clone, ...Array.from(clone.querySelectorAll('*'))]
  src.forEach((el, i) => {
    const cs = getComputedStyle(el)
    const style = SVG_PROPS.map((p) => { const v = cs.getPropertyValue(p); return v ? `${p}:${v}` : '' }).filter(Boolean).join(';')
    if (style) dst[i].setAttribute('style', `${style};${dst[i].getAttribute('style') ?? ''}`)
  })
  const { w, h } = svgSize(svg)
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  if (w && h) { clone.setAttribute('width', String(Math.round(w))); clone.setAttribute('height', String(Math.round(h))) }
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`
}

/** PNG of a chart at 2× (white ground, as on the page). */
export function svgPng(svg: SVGSVGElement, scale = 2): Promise<Blob> {
  const { w, h } = svgSize(svg)
  const url = URL.createObjectURL(new Blob([svgText(svg)], { type: 'image/svg+xml;charset=utf-8' }))
  return new Promise<Blob>((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale))
      const g = c.getContext('2d')
      if (!g) { URL.revokeObjectURL(url); reject(new Error('canvas 2d unavailable')); return }
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
      g.drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url)
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png')
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('SVG render failed')) }
    img.src = url
  })
}

export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/** File-name-safe stem from a card title ("① 1 frame 예산" → "1-frame-예산"). */
export const fileStem = (title: string) => title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'export'
