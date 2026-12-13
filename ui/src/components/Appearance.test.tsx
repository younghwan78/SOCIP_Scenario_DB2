// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { AppearanceButton, useAppearance } from './Appearance'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

function Example() {
  const appearance = useAppearance()
  return <div data-diagram={appearance.darkDiagram ? 'dark' : 'light'}>
    <AppearanceButton appearance={appearance} />
  </div>
}

const host = document.createElement('div')
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  localStorage.clear()
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  localStorage.clear()
})

it('uses the saved home palette and keeps the independent diagram and link choices after remount', () => {
  localStorage.setItem('sdb.home.light', 'false')
  const render = () => act(() => root.render(<Example />))
  const diagram = () => host.firstElementChild?.getAttribute('data-diagram')
  const open = () => act(() => host.querySelector('button')!.click())
  const choose = (value: string) => act(() => {
    const button = [...document.querySelectorAll<HTMLButtonElement>('[role=dialog] button')].find(b => b.textContent === value)
    button!.click()
  })
  render()
  expect(diagram()).toBe('dark')
  open()
  choose('항상 밝게')
  expect(diagram()).toBe('light')
  expect(document.body.hasAttribute('data-night')).toBe(true)
  choose('라이트')
  choose('항상 어둡게')
  act(() => document.querySelector<HTMLInputElement>('.theme-links input')!.click())
  act(() => root.unmount())
  root = createRoot(host)
  render()
  expect(document.body.hasAttribute('data-night')).toBe(false)
  expect(diagram()).toBe('dark')
  open()
  expect(document.querySelector<HTMLInputElement>('.theme-links input')!.checked).toBe(true)
  choose('앱 테마 따르기')
  expect(diagram()).toBe('light')
  choose('다크')
  expect(diagram()).toBe('dark')
})
