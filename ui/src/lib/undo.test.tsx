// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { UNDO_LIMIT, record, stepBack, stepForward, useUndoStack } from './undo'
import { UndoBar } from '../components/ui/UndoBar'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

it('stacks: record clears redo, back / forward swap the current value, the history is bounded', () => {
  let s = record<string>({ past: [], future: [] }, 'a')
  s = record(s, 'b')
  const back = stepBack(s, 'c')!
  expect(back.value).toBe('b')
  expect(back.state).toEqual({ past: ['a'], future: ['c'] })
  const fwd = stepForward(back.state, 'b')!
  expect(fwd).toEqual({ value: 'c', state: { past: ['a', 'b'], future: [] } })
  expect(record(back.state, 'b').future).toEqual([])
  expect(stepBack({ past: [], future: [] }, 'x')).toBeNull()
  let big = { past: [] as number[], future: [] as number[] }
  for (let i = 0; i < UNDO_LIMIT + 10; i++) big = record(big, i)
  expect(big.past).toHaveLength(UNDO_LIMIT)
  expect(big.past[0]).toBe(10)
})

it('follows every change of the value, re-applies through the setter, and Ctrl+Z / Ctrl+Shift+Z work outside text fields', () => {
  let api: { set: (v: string[]) => void } = { set: () => {} }
  function Demo() {
    const [v, setV] = useState<string[]>([])
    api = { set: setV }
    const u = useUndoStack(v, setV)
    return <><output>{v.join(',')}</output><input aria-label="text" /><UndoBar {...u} /></>
  }
  const host = document.createElement('div'); document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(<Demo />))
  const out = () => host.querySelector('output')!.textContent
  expect(host.querySelector('[role=group]')).toBeNull() // nothing to undo yet: no bar
  act(() => api.set(['a']))
  act(() => api.set(['a', 'b']))
  const [undo, redo] = host.querySelectorAll('button')
  act(() => undo.click())
  expect(out()).toBe('a')
  act(() => undo.click())
  expect(out()).toBe('')
  expect(undo.disabled).toBe(true)
  act(() => redo.click())
  expect(out()).toBe('a')
  const key = (init: KeyboardEventInit) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, ...init })) })
  key({ key: 'z', shiftKey: true })
  expect(out()).toBe('a,b')
  key({ key: 'z' })
  expect(out()).toBe('a')
  host.querySelector<HTMLInputElement>('input')!.focus()
  key({ key: 'z' }) // a text field keeps its own undo
  expect(out()).toBe('a')
  ;(document.activeElement as HTMLElement).blur()
  act(() => api.set(['x'])) // a new change after an undo drops the redo branch
  expect(host.querySelectorAll('button')[1].hasAttribute('disabled')).toBe(true)
  act(() => root.unmount()); host.remove()
})
