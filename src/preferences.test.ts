import { expect, it } from 'vitest'
import { Preferences } from './preferences'

it('starts with the default font size, light theme, bot-coloured bubbles, Enter to send and debug mode on', () => {
  expect(Preferences.parse(undefined)).toEqual({
    theme: 'light',
    fontSize: 'default',
    accent: 'bot',
    sendKey: 'enter',
    isDebug: true,
  })
})

it('keeps the valid choices when one stored value is stale', () => {
  expect(Preferences.parse({ theme: 'dark', accent: 'neon', isDebug: false })).toEqual({
    theme: 'dark',
    fontSize: 'default',
    accent: 'bot',
    sendKey: 'enter',
    isDebug: false,
  })
})

it('falls back to the default font size without losing the other preferences', () => {
  expect(Preferences.parse({ fontSize: 'huge', accent: 'black' })).toMatchObject({
    fontSize: 'default',
    accent: 'black',
  })
})
