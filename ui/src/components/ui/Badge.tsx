// Badge (D-3): the .badge pill with a meaning (tone) instead of per-screen colour literals; an optional Hint carries
// the reason (keyboard / touch reachable, not title=).
import type { ReactNode } from 'react'
import { Hint } from '../Hint'
import './ui.css'

export type Tone = 'neutral' | 'good' | 'bad' | 'warn' | 'info'
export const TONES: Tone[] = ['neutral', 'good', 'bad', 'warn', 'info']

export function Badge({ tone = 'neutral', children, hint, hintLabel }: { tone?: Tone; children: ReactNode; hint?: ReactNode; hintLabel?: string }) {
  const pill = <span className={`badge tone-${tone}`}>{children}</span>
  return hint ? <Hint text={hint} label={hintLabel ?? (typeof children === 'string' ? `${children}: 설명` : '설명')}>{pill}</Hint> : pill
}
