// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import type { HarnessEvent } from '../shared/bridge'
import { setReview } from './duty'
import { createOkrMode } from './okrMode'
import { createStore, type Store } from './store'

let home: string
let store: Store
let emit: (event: HarnessEvent) => void

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'okr-mode-'))
  store = createStore(path.join(home, 'data', 'app.db'))
  store.syncRoster([
    { id: 'chief', name: 'CEO' },
    { id: 'writer', name: '公众号运营' },
    { id: 'coder', name: '程序员' },
  ])
  emit = vi.fn()
})

const isEnabled = (botId: string) => store.get().bots[botId]?.routines[0]?.isEnabled

it('starts off in a home where no bot has an OKR', () => {
  expect(createOkrMode(home, store, emit).isOn()).toBe(false)
})

it('starts on in a home where a bot already has an OKR, from before the switch', () => {
  const cycle = { start: '2026-10-01', end: '2026-12-31' }
  store.updateBot('writer', { duty: { ...store.get().bots.writer.duty, okr: { cycle, objectives: [] } } })
  expect(createOkrMode(home, store, emit).isOn()).toBe(true)
})

it('pauses the weekly reviews that run when turned off, and resumes only those when back on', () => {
  setReview(store, emit, 'writer', true)
  setReview(store, emit, 'coder', true)
  setReview(store, emit, 'coder', false)
  const mode = createOkrMode(home, store, emit)
  mode.set(true)
  mode.set(false)
  expect([isEnabled('writer'), isEnabled('coder')]).toEqual([false, false])
  mode.set(true)
  expect([isEnabled('writer'), isEnabled('coder')]).toEqual([true, false])
  expect(emit).toHaveBeenCalledWith({ kind: 'okr-mode', isOn: true })
})

it('remembers the switch and the reviews it paused across restarts', () => {
  setReview(store, emit, 'writer', true)
  const mode = createOkrMode(home, store, emit)
  mode.set(true)
  mode.set(false)
  const restarted = createOkrMode(home, store, emit)
  expect(restarted.isOn()).toBe(false)
  restarted.set(true)
  expect(isEnabled('writer')).toBe(true)
})
