// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { safeStorage } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { strings } from '../shared/strings'
import {
  afterRun,
  type BackupSettings,
  dueIds,
  openBackupSecrets,
  relocateBackupSettings,
  toNotice,
} from './backupSettings'

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: vi.fn(() => true),
    encryptString: (value: string) => Buffer.from('sealed:' + value),
    decryptString: (data: Buffer) => data.toString().slice('sealed:'.length),
  },
}))

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
const NOW = Date.parse('2026-12-01T15:00:00+08:00')
const NAS = {
  id: 'backup-nas',
  provider: 'synology' as const,
  connection: { kind: 'webdav' as const, url: 'http://192.168.1.10:5005', username: 'me', folder: '' },
  isPaused: false,
}
const settings = (statuses: BackupSettings['statuses'], targets = [NAS]): BackupSettings => ({
  computerId: 'pc-one',
  localDir: null,
  targets,
  keyFile: null,
  statuses,
})
const done = (at: number) => ({ lastAt: at, failure: null, noticedAt: null })

describe('migrating backup settings', () => {
  let staging: string
  let file: string
  let from: string
  let to: string
  beforeEach(() => {
    staging = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-settings-'))
    file = path.join(staging, 'backup.json')
    from = path.join(staging, 'old')
    to = path.join(staging, 'new')
  })
  afterEach(() => fs.rmSync(staging, { recursive: true, force: true }))

  it('blocks edits when the keychain was unavailable at startup and recovers on restart', () => {
    const original = { dataKey: 'saved', passwords: { first: 'one', second: 'two' } }
    openBackupSecrets(staging).write(original)
    vi.mocked(safeStorage.isEncryptionAvailable).mockReturnValueOnce(false)
    const locked = openBackupSecrets(staging)
    expect(() => locked.write({ dataKey: null, passwords: {} })).toThrow(
      new Error(strings().main.accounts.cannotRead('backup.bin')),
    )
    expect(openBackupSecrets(staging).value).toEqual(original)
  })

  it('moves only the local backup path inside the old home while keeping the backup history and targets', () => {
    const saved = { ...settings({ local: done(NOW) }), localDir: path.join(from, 'my', 'copies') }
    fs.writeFileSync(file, JSON.stringify(saved))
    relocateBackupSettings(staging, from, to)
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ ...saved, localDir: path.join(to, 'my', 'copies') })
  })

  it('leaves a sibling backup path starting with the same characters untouched', () => {
    const saved = JSON.stringify({ ...settings({}), localDir: `${from}-external` })
    fs.writeFileSync(file, saved)
    relocateBackupSettings(staging, from, to)
    expect(fs.readFileSync(file, 'utf8')).toBe(saved)
  })

  it('continues to use the default backup location when none was selected', () => {
    const saved = JSON.stringify(settings({}))
    fs.writeFileSync(file, saved)
    relocateBackupSettings(staging, from, to)
    expect(fs.readFileSync(file, 'utf8')).toBe(saved)
  })

  it('stops on damaged backup settings without resetting the computer id or moving the file', () => {
    fs.writeFileSync(file, '{"computerId":"pc-one"}')
    expect(() => relocateBackupSettings(staging, from, to)).toThrow('backup.json')
    expect(fs.readFileSync(file, 'utf8')).toBe('{"computerId":"pc-one"}')
  })
})

it('is due once a day in every place, paused ones left out', () => {
  expect(dueIds(settings({}), NOW)).toEqual(['local', 'backup-nas'])
  expect(dueIds(settings({ local: done(NOW - HOUR_MS) }), NOW)).toEqual(['backup-nas'])
  expect(dueIds(settings({}, [{ ...NAS, isPaused: true }]), NOW)).toEqual(['local'])
})

it('counts the day on the app clock, so a backup at 23:00 the day before is not today', () => {
  const lateYesterday = Date.parse('2026-11-30T23:00:00+08:00')
  expect(dueIds(settings({ local: done(lateYesterday), 'backup-nas': done(NOW) }), NOW)).toEqual(['local'])
})

it('tries a failing place again only after an hour', () => {
  const failing = afterRun(done(NOW - DAY_MS), NOW - 10 * 60_000, '连不上')
  expect(dueIds(settings({ local: done(NOW), 'backup-nas': failing }), NOW)).toEqual([])
  expect(dueIds(settings({ local: done(NOW), 'backup-nas': failing }), NOW + HOUR_MS)).toEqual(['backup-nas'])
})

it('keeps when a place started failing across tries, and forgets it once a backup goes through', () => {
  const first = afterRun(done(NOW - DAY_MS), NOW - 2 * DAY_MS, '连不上')
  const again = afterRun(first, NOW, '还是连不上')
  expect(again.failure).toEqual({ since: NOW - 2 * DAY_MS, at: NOW, message: '还是连不上' })
  expect(afterRun(again, NOW + HOUR_MS, null)).toEqual(done(NOW + HOUR_MS))
})

it('tells about a place failing for three days once, not on every try after', () => {
  const failing = { lastAt: null, failure: { since: NOW - 3 * DAY_MS, at: NOW, message: '连不上' }, noticedAt: null }
  expect(toNotice(settings({ 'backup-nas': failing }), NOW)).toEqual(['backup-nas'])
  expect(toNotice(settings({ 'backup-nas': { ...failing, noticedAt: NOW } }), NOW + HOUR_MS)).toEqual([])
  expect(
    toNotice(settings({ 'backup-nas': { ...failing, failure: { ...failing.failure, since: NOW - DAY_MS } } }), NOW),
  ).toEqual([])
})
