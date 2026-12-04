import { describe, expect, it } from 'vitest'

/** D-7 checklist: every screen file that reads with useAsync shows the four states — loading (Busy / Skeleton /
 * useKept), empty (EmptyState or its own empty text), error (ErrorState or its own error text) and the kept result.
 * This test checks the two that can be read from the source: an error branch and a loading branch per file.
 * A file that leaves one out on purpose is listed below with the reason. */
const EXCEPTIONS: Record<string, { error?: string; loading?: string }> = {
  'components/ModelStatusChip.tsx': { error: 'status chip: on error the chip is not shown (the page shows its own errors)' },
  'components/ClockResidency.tsx': { loading: 'optional card: nothing while loading or empty, no flash for scenarios without clock captures' },
  'components/Recorder.tsx': { loading: 'whoami text: the declared ID is shown at once; the server answer only adds the source' },
}

const files = import.meta.glob('./**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const readers = Object.entries(files).filter(([p, t]) => !p.includes('.test.') && /\buseAsync\(/.test(t)).map(([p, t]) => [p.replace(/^\.\//, ''), t] as const)

describe('async 4-state checklist (D-7)', () => {
  it('finds the reading screens', () => { expect(readers.length).toBeGreaterThan(20) })
  it('each reading screen has an error branch', () => {
    const missing = readers.filter(([p, t]) => !EXCEPTIONS[p]?.error && !/\.error\b|ErrorState/.test(t)).map(([p]) => p)
    expect(missing).toEqual([])
  })
  it('each reading screen has a loading branch', () => {
    const missing = readers.filter(([p, t]) => !EXCEPTIONS[p]?.loading && !/\.loading\b|<Busy\b|<Skeleton\b|useKept\(/.test(t)).map(([p]) => p)
    expect(missing).toEqual([])
  })
  it('lists only exceptions that still need it', () => {
    const stale = Object.entries(EXCEPTIONS).filter(([p, why]) => {
      const t = readers.find(([q]) => q === p)?.[1]
      if (!t) return true
      return (why.error && /\.error\b|ErrorState/.test(t)) || (why.loading && /\.loading\b|<Busy\b|<Skeleton\b|useKept\(/.test(t))
    }).map(([p]) => p)
    expect(stale).toEqual([])
  })
})
