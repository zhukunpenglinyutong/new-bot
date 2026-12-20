// @vitest-environment node
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, expect, it, vi } from 'vitest'
import { DATA_LOCK_FILE, dataCopyFilter, LOCK_FILE, lockDataDir, lockHome } from './homeLock'

let home: string
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-lock-'))
})

it('gives the home to one copy at a time', () => {
  const release = lockHome(home)
  expect(release).not.toBeNull()
  expect(lockHome(home)).toBeNull()
  release?.()
  const next = lockHome(home)
  expect(next).not.toBeNull()
  next?.()
})

it('keeps the new holder safe when the old copy releases the home twice', () => {
  const previous = lockHome(home)
  previous?.()
  const current = lockHome(home)
  expect(current).not.toBeNull()
  previous?.()
  expect(fs.readFileSync(path.join(home, LOCK_FILE), 'utf8')).toBe(String(process.pid))
  expect(lockHome(home)).toBeNull()
  current?.()
})

it('lets only one copy replace a stale lock even if another starts after it reads the old pid', () => {
  const file = path.join(home, LOCK_FILE)
  fs.writeFileSync(file, '')
  const holders: (() => void)[] = []
  const start = () => {
    const release = lockHome(home)
    if (release) holders.push(release)
  }
  const read = fs.readFileSync
  const race = vi.spyOn(fs, 'readFileSync').mockImplementationOnce(() => {
    const old = read(file, 'utf8')
    start()
    return old
  })
  try {
    start()
    expect(race).toHaveBeenCalled()
    expect(holders).toHaveLength(1)
  } finally {
    race.mockRestore()
    for (const release of holders) release()
  }
})

it('respects an older running copy that holds only the pid file', () => {
  const file = path.join(home, LOCK_FILE)
  fs.writeFileSync(file, String(process.pid))
  expect(lockHome(home)).toBeNull()
  fs.rmSync(file)
  const release = lockHome(home)
  expect(release).not.toBeNull()
  release?.()
})

it('takes over a lock left behind by a copy that is gone', () => {
  const { stdout } = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], {
    encoding: 'utf8',
  })
  fs.writeFileSync(path.join(home, LOCK_FILE), stdout)
  const release = lockHome(home)
  expect(release).not.toBeNull()
  release?.()
})

it('keeps a lock per home', () => {
  const first = lockHome(home)
  const second = lockHome(fs.mkdtempSync(path.join(os.tmpdir(), 'home-lock-')))
  expect(first).not.toBeNull()
  expect(second).not.toBeNull()
  first?.()
  second?.()
})

it('locks the actual data directory even through another home or alias', () => {
  const data = path.join(home, 'data')
  const alias = path.join(home, 'alias')
  fs.mkdirSync(data)
  fs.symlinkSync(data, alias, 'junction')
  const release = lockDataDir(data)
  expect(release).not.toBeNull()
  expect(lockDataDir(alias)).toBeNull()
  release?.()
  const next = lockDataDir(alias)
  expect(next).not.toBeNull()
  release?.()
  expect(lockDataDir(data)).toBeNull()
  next?.()
})

it('reclaims the data lock of a process that exited without releasing it', () => {
  const stale = lockDataDir(home)
  const probe = vi.spyOn(process, 'kill').mockImplementationOnce(() => {
    throw Object.assign(new Error('exited'), { code: 'ESRCH' })
  })
  try {
    const next = lockDataDir(home)
    expect(next).not.toBeNull()
    stale?.()
    expect(lockDataDir(home)).toBeNull()
    next?.()
  } finally {
    probe.mockRestore()
  }
})

it('never creates the data directory to acquire a lock or replaces it on release', () => {
  const data = path.join(home, 'offline')
  expect(() => lockDataDir(data)).toThrow()
  expect(fs.existsSync(data)).toBe(false)
  fs.mkdirSync(data)
  const release = lockDataDir(data)
  expect(release).not.toBeNull()
  fs.renameSync(data, data + '.moved')
  release?.()
  expect(fs.existsSync(data)).toBe(false)
})

it('leaves a new owner alone after another directory replaced the old one', () => {
  const data = path.join(home, 'data')
  fs.mkdirSync(data)
  const previous = lockDataDir(data)
  fs.renameSync(data, data + '.moved')
  fs.mkdirSync(data)
  const current = lockDataDir(data)
  previous?.()
  expect(lockDataDir(data)).toBeNull()
  current?.()
})

it.each(['', '-journal', '-wal', '-shm'])(
  'never touches a preexisting user file at the lock name plus %s',
  (suffix) => {
    const file = path.join(home, DATA_LOCK_FILE + suffix)
    fs.writeFileSync(file, 'keep')
    expect(() => lockDataDir(home)).toThrow()
    expect(fs.readFileSync(file, 'utf8')).toBe('keep')
  },
)

it('rejects a different SQLite database with the same name without modifying it', () => {
  const file = path.join(home, DATA_LOCK_FILE)
  const db = new DatabaseSync(file)
  db.exec('create table documents(title text)')
  db.close()
  const original = fs.readFileSync(file)
  expect(() => lockDataDir(home)).toThrow()
  expect(fs.readFileSync(file)).toEqual(original)
})

it('never follows a symbolic link placed at the data lock path', () => {
  const file = path.join(home, DATA_LOCK_FILE)
  const target = path.join(home, 'elsewhere')
  fs.symlinkSync(target, file)
  expect(() => lockDataDir(home)).toThrow()
  expect(fs.existsSync(target)).toBe(false)
  expect(fs.lstatSync(file).isSymbolicLink()).toBe(true)
})

it('leaves a symbolic link that replaced the old lock alone at shutdown', () => {
  const file = path.join(home, DATA_LOCK_FILE)
  const release = lockDataDir(home)
  fs.renameSync(file, file + '.saved')
  fs.symlinkSync(file + '.saved', file)
  expect(release).not.toBeNull()
  release?.()
  expect(fs.lstatSync(file).isSymbolicLink()).toBe(true)
  fs.unlinkSync(file)
  fs.renameSync(file + '.saved', file)
  expect(lockDataDir(home)).toBeNull()
})

it('refuses to drop a file just because some of its bytes match the lock identifier', () => {
  const file = path.join(home, DATA_LOCK_FILE)
  const content = Buffer.alloc(200)
  content.write('NBLK', 68)
  fs.writeFileSync(file, content)
  expect(() => dataCopyFilter(home)(file)).toThrow(DATA_LOCK_FILE)
})

it('does not take over while another process is updating the lock', () => {
  lockDataDir(home)?.()
  const guard = new DatabaseSync(path.join(home, DATA_LOCK_FILE))
  try {
    guard.exec('pragma journal_mode = memory; begin exclusive')
    expect(lockDataDir(home)).toBeNull()
  } finally {
    guard.close()
  }
  const release = lockDataDir(home)
  expect(release).not.toBeNull()
  release?.()
})
