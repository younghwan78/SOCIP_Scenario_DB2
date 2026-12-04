// Segmented control (D-3): the .seg button group with the pressed state announced (aria-pressed). Keep option
// labels short; reasons belong in the card note or a Hint next to the group.
import type { ReactNode } from 'react'

export interface SegOption<T> { value: T; label: ReactNode; disabled?: boolean; ariaLabel?: string }

export function Segmented<T extends string | number | boolean>({ label, options, value, onChange, size }: {
  label: string; options: SegOption<T>[]; value: T; onChange: (v: T) => void; size?: 'sm' | 'xs'
}) {
  return <div className={`seg${size ? ` ${size}` : ''}`} role="group" aria-label={label}>
    {options.map((o) => <button key={String(o.value)} type="button" className={o.value === value ? 'on' : ''} aria-pressed={o.value === value}
      aria-label={o.ariaLabel} disabled={o.disabled} onClick={() => { if (o.value !== value) onChange(o.value) }}>{o.label}</button>)}
  </div>
}
