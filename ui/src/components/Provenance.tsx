// U1 provenance badge. (The U2 model status is ModelStatusChip in the top bar.)
import { PROV_LABEL, provText, type Prov } from '../lib/provenance'

/** Small source badge; hover = engine · scope · model rev · DVFS · id. */
export function ProvBadge({ prov, compact = false }: { prov: Prov; compact?: boolean }) {
  return (
    <span className={`prov prov-${prov.kind}`} title={provText(prov)} aria-label={provText(prov).replace(/\n/g, ', ')}>
      {PROV_LABEL[prov.kind]}{!compact && prov.engine ? <span className="prov-eng"> · {prov.engine}</span> : null}
    </span>
  )
}

/** Value with its source; the same component on every page so numbers can be traced. */
export function ValueChip({ value, unit, prov }: { value: string; unit?: string; prov: Prov }) {
  return <span className="value-chip"><span className="mono">{value}</span>{unit && <span className="faint"> {unit}</span>} <ProvBadge prov={prov} compact /></span>
}
