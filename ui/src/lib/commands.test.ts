import { describe, expect, it } from 'vitest'
import { matchScore, rankCommands, type Command } from './commands'

const cmd = (id: string, group: Command['group'], label: string, extra: Partial<Command> = {}): Command => ({ id, group, label, run: () => {}, ...extra })

describe('matchScore', () => {
  it('needs every word (AND), anywhere in label, detail or keywords', () => {
    const c = cmd('a', '화면', 'Timing Budget', { keywords: 'timing dvfs clock', detail: '#/timing' })
    expect(matchScore(c, 'timing dvfs')).not.toBeNull()
    expect(matchScore(c, 'timing power')).toBeNull()
    expect(matchScore(c, '')).toBe(0)
  })
  it('ranks exact > label start > word start > inside label > keywords only', () => {
    const exact = matchScore(cmd('1', '화면', 'cpu'), 'cpu')!
    const start = matchScore(cmd('2', '화면', 'cpu what-if'), 'cpu')!
    const word = matchScore(cmd('3', '화면', 'big cpu'), 'cpu')!
    const inside = matchScore(cmd('4', '화면', 'xcpux'), 'cpu')!
    const kw = matchScore(cmd('5', '화면', 'other', { keywords: 'cpu' }), 'cpu')!
    expect([exact, start, word, inside, kw]).toEqual([...[exact, start, word, inside, kw]].sort((a, b) => b - a))
    expect(new Set([exact, start, word, inside, kw]).size).toBe(5)
  })
  it('does not search the detail of actions', () => {
    expect(matchScore(cmd('a', '동작', '지금 보기 고정', { detail: 'Timing Budget' }), 'timing')).toBeNull()
    expect(matchScore(cmd('a', '최근', 'x', { detail: 'Timing Budget' }), 'timing')).not.toBeNull()
  })
  it('is case-insensitive and treats regex characters literally', () => {
    expect(matchScore(cmd('a', 'IP', 'ISP.main'), 'isp.main')).not.toBeNull()
    expect(matchScore(cmd('a', 'IP', 'ISPxmain'), 'isp.main')).toBeNull()
    expect(matchScore(cmd('a', 'IP', 'a (b)'), '(b')).not.toBeNull()
  })
})

describe('rankCommands', () => {
  const all = [
    cmd('v1', 'Variant', 'uhd30-vdis', { when: 'query' }),
    cmd('r1', '최근', 'Timing Budget · uhd30', { when: 'empty' }),
    cmd('p1', '화면', 'Timing Budget'),
    cmd('a1', '동작', '지금 보기 링크 복사'),
  ]
  it('keeps the group order and the empty / query visibility', () => {
    expect(rankCommands(all, '').map((c) => c.id)).toEqual(['a1', 'r1', 'p1'])
    expect(rankCommands(all, 'uhd').map((c) => c.id)).toEqual(['v1'])
    expect(rankCommands(all, 'timing').map((c) => c.id)).toEqual(['p1'])
  })
  it('caps each group and sorts inside it by score', () => {
    const many = Array.from({ length: 12 }, (_, i) => cmd(`s${i}`, 'Scenario', i === 7 ? 'cam' : `x cam ${i}`))
    const out = rankCommands(many, 'cam', 8)
    expect(out).toHaveLength(8)
    expect(out[0].id).toBe('s7')
  })
})
