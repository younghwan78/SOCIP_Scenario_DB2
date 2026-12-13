// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { loadAppCss } from './replay'

// jsdom cannot resolve inherited CSS variables. Check the actual parsed CSS rules,
// including the screen-only rules for popovers nested in light diagram islands.
it('pairs floating text and backgrounds with a local theme, including inside Behavior', () => {
  const style = document.createElement('style')
  style.textContent = loadAppCss().css
  document.head.appendChild(style)
  try {
    const rules = [...style.sheet!.cssRules]
    const find = (name: string) => (rules.find(r => r instanceof CSSStyleRule && r.selectorText === name) as CSSStyleRule).style
    for (const name of ['.verdict-pop', '.gtip', '.ctip', '.vp-head']) {
      expect(find(name).getPropertyValue('background')).toBe('var(--surface)')
      expect(find(name).getPropertyValue('color')).toMatch(/var\(--text(-2)?\)/)
    }
    const screen = rules.filter(r => r instanceof CSSMediaRule).flatMap(r => [...(r as CSSMediaRule).cssRules])
    const local = screen.filter(r => r instanceof CSSStyleRule && r.selectorText.split(',').some(s => s.trim() === 'body[data-night] .verdict-pop')) as CSSStyleRule[]
    expect(local.some(r => r.style.getPropertyValue('--surface') && r.style.getPropertyValue('--text-2'))).toBe(true)
  } finally { style.remove() }
})
