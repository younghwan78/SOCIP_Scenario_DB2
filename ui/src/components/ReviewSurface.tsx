/** Read-only A2UI 1.0 inline surface, ScenarioDB catalog v1. No remote code or links. */
export type Metric = { label: string; unit: string; value: number; start?: number; end?: number; source: string; ref: string }
type Block = { id: string; component: string; title: string; rows: Metric[] }
export type Surface = { version: string; createSurface: {
  surfaceId: string; catalogId: string
  components: [{ id: string; component: string; children: string[] }, ...Block[]]
} }
const fmt = (value: number) => value.toLocaleString('ko-KR', { maximumFractionDigits: 5 })
function Chart({ block }: { block: Block }) {
  const { component, rows } = block
  const time = component === 'Timeline'
  const max = Math.max(0, ...rows.map(r => time ? r.end ?? 0 : r.value)) || 1
  const sources = [...new Set(rows.map(r => r.source))]
  return <figure className="rv-chart">
    <figcaption>{block.title}</figcaption>
    {component === 'Metrics' ? <div className="rv-metrics">{rows.map((r, i) => <div key={i}>
      <small>{r.label} [{sources.indexOf(r.source) + 1}]</small><b>{fmt(r.value)} {r.unit}</b></div>)}</div>
      : component === 'Bars' || time ? <>
        {rows.map((r, i) => <div className="rv-bar" key={i}>
          <span>{r.label} [{sources.indexOf(r.source) + 1}]</span>
          <svg aria-hidden="true" width="100%" height="15">
            <rect rx="3" height="15" x={time ? ((r.start ?? 0) / max * 100) + '%' : 0} width={(r.value / max * 100) + '%'} />
          </svg>
          <strong>{time ? `${fmt(r.start ?? 0)} – ${fmt(r.end ?? 0)}` : fmt(r.value)} {r.unit}</strong>
        </div>)}
        {time && <small>시작 – 종료 · 공통 시간축 0 ~ {fmt(max)} ms</small>}
      </> : <div className="table-x"><table><thead><tr><th>항목</th><th>값</th><th>출처</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}><td>{r.label}</td><td>{fmt(r.value)} {r.unit}</td><td>{sources.indexOf(r.source) + 1}</td></tr>)}</tbody></table></div>}
    {sources.map((s, i) => <small key={s}>[{i + 1}] {s}</small>)}
  </figure>
}

export function ReviewSurface({ surface }: { surface: Surface }) {
  const spec = surface?.createSurface
  if (surface?.version !== '1.0' || spec?.catalogId !== 'urn:scenariodb:review:1' || !Array.isArray(spec.components)) {
    return <p>지원하지 않는 화면 버전입니다. 위 답변 내용을 확인하세요.</p>
  }
  const [root, ...blocks] = spec.components
  if (root?.id !== 'root' || root.component !== 'Column' || !Array.isArray(root.children)) return null
  return <div data-surface={spec.surfaceId}>{root.children.map(id => {
    const block = blocks.find(b => b.id === id)
    return block && Array.isArray(block.rows) && block.rows.every(r => Number.isFinite(r.value))
      ? <Chart key={id} block={block} /> : <p key={id}>근거를 확인할 수 없습니다.</p>
  })}</div>
}
