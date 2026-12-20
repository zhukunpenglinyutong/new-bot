import { afterEach, expect, it } from 'vitest'
import { browserLanguage, saveBrowserLanguage } from './browserLanguage'

afterEach(() => localStorage.clear())

it('reads the language set in the old demo', () => {
  localStorage.setItem('nengyongbot:language', 'zh')
  expect(browserLanguage()).toBe('zh')
})

it('keeps the new browser language even if the old one is still present', () => {
  localStorage.setItem('nengyongbot:language', 'zh')
  saveBrowserLanguage('en')
  expect(localStorage.getItem('app:language')).toBe('en')
  expect(browserLanguage()).toBe('en')
})
