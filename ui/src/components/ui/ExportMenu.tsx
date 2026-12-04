// D-10: "내보내기" menu of a card — table copy (TSV, pastes into a spreadsheet) / CSV, chart SVG / PNG. Shown only
// when the card body holds a table or a chart; reads the DOM as rendered (lib/exporting.ts).
import { useEffect, useRef, useState, type RefObject } from 'react'
import { downloadText } from '../tableTools'
import { copyText } from './CopyButton'
import { FROZEN_ROOTS, downloadBlob, exportSvgs, exportTables, fileStem, svgPng, svgText, tablesText } from '../../lib/exporting'

export interface Exportable { tables: number; charts: number }

/** Counts the exportable tables / charts under `body` and follows later renders (data arriving, tabs switching). */
export function useExportable(body: RefObject<HTMLElement>, enabled: boolean): Exportable {
  const [found, setFound] = useState<Exportable>({ tables: 0, charts: 0 })
  useEffect(() => {
    const el = body.current
    if (!enabled || !el || el.closest(FROZEN_ROOTS)) return // frozen diagram areas keep their DOM as is
    const check = () => {
      const next = { tables: exportTables(el).length, charts: exportSvgs(el).length }
      setFound((p) => (p.tables === next.tables && p.charts === next.charts ? p : next))
    }
    check()
    const mo = new MutationObserver(check)
    mo.observe(el, { childList: true, subtree: true })
    return () => mo.disconnect()
  }, [body, enabled])
  return found
}

export function ExportMenu({ body, name, found }: { body: RefObject<HTMLElement>; name: string; found: Exportable }) {
  const [status, setStatus] = useState('')
  const menu = useRef<HTMLDetailsElement>(null)
  if (!found.tables && !found.charts) return null
  const stem = fileStem(name)
  const done = (text: string) => { setStatus(text); if (menu.current) menu.current.open = false; window.setTimeout(() => setStatus(''), 2000) }
  const tables = () => (body.current ? exportTables(body.current) : [])
  const chart = () => (body.current ? exportSvgs(body.current)[0] : undefined)
  return <><details ref={menu} className="card-export">
    <summary className="btn tb-mini" aria-label={`${name} 내보내기`}>⤓</summary>
    <div className="card-export-menu" role="group" aria-label="내보내기">
      {found.tables > 0 && <>
        <button type="button" className="btn sm" onClick={async () => done((await copyText(tablesText(tables(), 'tsv'))) ? '표를 복사했습니다' : '복사하지 못했습니다')}>
          표 복사{found.tables > 1 ? ` (${found.tables}개)` : ''}</button>
        <button type="button" className="btn sm" onClick={() => { downloadText(`${stem}.csv`, tablesText(tables(), 'csv')); done('CSV를 저장했습니다') }}>CSV 저장</button>
      </>}
      {found.charts > 0 && <>
        <button type="button" className="btn sm" onClick={() => { const s = chart(); if (s) { downloadText(`${stem}.svg`, svgText(s), 'image/svg+xml'); done('SVG를 저장했습니다') } }}>그림 SVG</button>
        <button type="button" className="btn sm" onClick={async () => { const s = chart(); if (!s) return
          try { downloadBlob(`${stem}.png`, await svgPng(s)); done('PNG를 저장했습니다') } catch { done('PNG를 만들지 못했습니다') } }}>그림 PNG</button>
      </>}
    </div>
  </details><span className="sr-only" role="status">{status}</span></>
}
