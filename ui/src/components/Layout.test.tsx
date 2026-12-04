// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import { PageLayout } from './Layout'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const initialHeight = window.innerHeight
const setHeight = (value: number) => Object.defineProperty(window, 'innerHeight', { value, configurable: true })
afterEach(() => { localStorage.clear(); setHeight(initialHeight) })

const tabs = [{ id: 'sel', label: '선택 상세', content: <p>detail</p> }]
/** Whether the bottom panel shows its body on first render. */
async function bottomOpenOnMount(props: { bottomOpenDefault?: boolean } = {}) {
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<PageLayout id="t" main={<div />} bottomTabs={tabs} {...props} />))
  const open = host.querySelector('.pl-bottom-body') !== null
  act(() => root.unmount())
  return open
}

it('starts the bottom panel as its tab row in a short window and open in a tall one', async () => {
  setHeight(768)
  expect(await bottomOpenOnMount()).toBe(false) // V-01: the main area (Pipeline diagrams) gets the height
  setHeight(900)
  expect(await bottomOpenOnMount()).toBe(true)
  expect(await bottomOpenOnMount({ bottomOpenDefault: false })).toBe(false) // a page's own default wins
})

it("keeps the user's choice over the window default", async () => {
  setHeight(768)
  localStorage.setItem('sdb.t.bottom.open', 'true')
  expect(await bottomOpenOnMount()).toBe(true)
  setHeight(1080)
  localStorage.setItem('sdb.t.bottom.open', 'false')
  expect(await bottomOpenOnMount()).toBe(false)
})
