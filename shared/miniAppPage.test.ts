import { expect, it } from 'vitest'
import { miniAppPage } from './miniAppPage'

it('defines newbot right after the head tag, before the page’s own scripts', () => {
  const page = miniAppPage('<!doctype html><html><head><title>x</title><script>run()</script></head></html>', { n: 1 })
  expect(page.startsWith('<!doctype html><html><head><script>')).toBe(true)
  expect(page).toContain('window.newbot')
  expect(page.indexOf('window.newbot')).toBeLessThan(page.indexOf('run()'))
  expect(page).toContain('let data = {"n":1}')
})

it('exposes the same API to pages written for either earlier name', () => {
  const page = miniAppPage('<head></head>', { n: 1 })
  const runtime = page.slice(page.indexOf('<script>') + '<script>'.length, page.indexOf('</script>'))
  const fakeWindow: Record<string, unknown> = { addEventListener: () => {}, parent: { postMessage: () => {} } }
  new Function('window', runtime)(fakeWindow)
  expect(fakeWindow.superbot).toBe(fakeWindow.newbot)
  expect(fakeWindow.nengyongbot).toBe(fakeWindow.newbot)
  expect(fakeWindow.superbot).toMatchObject({ data: { n: 1 } })
})

it('runs an unchanged old page that saves data and sends a message to its bot', () => {
  const script = 'window.nengyongbot.save(window.nengyongbot.data + 1); window.nengyongbot.ask("ok")'
  const page = miniAppPage(`<head><script>${script}</script></head>`, 1)
  const messages: unknown[] = []
  const frame = { addEventListener: () => {}, parent: { postMessage: (message: unknown) => messages.push(message) } }
  expect(page).toContain(script)
  for (const match of page.matchAll(/<script>(.*?)<\/script>/gs)) new Function('window', match[1])(frame)
  expect(messages).toEqual([
    { kind: 'save', data: 2 },
    { kind: 'ask', text: 'ok' },
  ])
})

it('keeps a doctype first when the page has no head or html tag', () => {
  expect(miniAppPage('<!DOCTYPE html><p>hi</p>', null).startsWith('<!DOCTYPE html><script>')).toBe(true)
})

it('puts the script first when the page is a bare fragment', () => {
  expect(miniAppPage('<p>hi</p>', null).startsWith('<script>')).toBe(true)
})

it('escapes a closing script tag inside the data so it cannot end the script', () => {
  const page = miniAppPage('<head></head>', { note: '</script><img src=x onerror=alert(1)>' })
  expect(page.match(/<\/script>/g)).toHaveLength(1)
  expect(page).toContain('\\u003c/script>')
})

it('keeps $ sequences in the data as written', () => {
  expect(miniAppPage('<head></head>', { price: "$& $' $1" })).toContain('"price":"$& $\' $1"')
})
