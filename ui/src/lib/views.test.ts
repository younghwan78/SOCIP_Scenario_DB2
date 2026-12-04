// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { setApiCredential, setRecorderId } from './auth'
import { normHash, readViews, rememberPage, removeSaved, saveView, togglePin } from './views'

afterEach(() => { localStorage.clear(); setApiCredential(null); setRecorderId(null) })

describe('normHash', () => {
  it('sorts query keys, drops empty values and adds the #/ prefix', () => {
    expect(normHash('#/timing?variant=v&scenario=s&project=')).toBe('#/timing?scenario=s&variant=v')
    expect(normHash('timing')).toBe('#/timing')
    expect(normHash('#/')).toBe('#/')
    expect(normHash('#/a?b=1&a=2')).toBe(normHash('#/a?a=2&b=1'))
  })
})

describe('views store', () => {
  it('keeps one recent entry per view, newest first, capped at 12', () => {
    for (let i = 0; i < 15; i++) rememberPage(`#/timing?variant=v${i}`, `v${i}`)
    rememberPage('#/timing?variant=v3', 'v3 again')
    const r = readViews('recent')
    expect(r).toHaveLength(12)
    expect(r[0]).toMatchObject({ hash: '#/timing?variant=v3', label: 'v3 again' })
    expect(r.filter((v) => v.hash === '#/timing?variant=v3')).toHaveLength(1)
  })
  it('toggles a pin on the normalised hash', () => {
    expect(togglePin('#/a?y=2&x=1', 'A')).toBe(true)
    expect(readViews('pinned').map((v) => v.hash)).toEqual(['#/a?x=1&y=2'])
    expect(togglePin('#/a?x=1&y=2', 'A')).toBe(false)
    expect(readViews('pinned')).toEqual([])
  })
  it('saves views by name (same name replaces), ignores blank names, removes', () => {
    saveView('#/a', ' first ')
    saveView('#/b', 'first')
    saveView('#/c', '   ')
    expect(readViews('saved').map((v) => [v.label, v.hash])).toEqual([['first', '#/b']])
    removeSaved('first')
    expect(readViews('saved')).toEqual([])
  })
  it('keeps lists apart per identity (recorder ID, API key, local)', () => {
    togglePin('#/local', 'local')
    setRecorderId('alice')
    expect(readViews('pinned')).toEqual([])
    togglePin('#/alice', 'alice')
    setApiCredential({ keyId: 'k1', secret: 's' })
    expect(readViews('pinned')).toEqual([])
    setApiCredential(null)
    expect(readViews('pinned').map((v) => v.label)).toEqual(['alice'])
    setRecorderId(null)
    expect(readViews('pinned').map((v) => v.label)).toEqual(['local'])
    expect(Object.keys(localStorage).filter((k) => k.startsWith('sdb.views.pinned.')).sort()).toEqual(['sdb.views.pinned.local', 'sdb.views.pinned.user:alice'])
  })
  it('survives corrupt storage', () => {
    localStorage.setItem('sdb.views.saved.local', '{not json')
    expect(readViews('saved')).toEqual([])
    localStorage.setItem('sdb.views.saved.local', JSON.stringify([{ hash: 1 }, { hash: '#/a', label: 'ok', at: '' }]))
    expect(readViews('saved').map((v) => v.label)).toEqual(['ok'])
  })
})
