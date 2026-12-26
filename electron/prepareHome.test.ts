// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createStore } from '../harness/store'
import { DATA_DIR_FILE, DATABASE_FILE, LEGACY_DATABASE_FILE, resolveDataDir } from './dataDir'
import { lockHome } from './homeLock'
import { homePaths, prepareHome } from './prepareHome'

vi.mock('electron', () => ({ safeStorage: { isEncryptionAvailable: () => false } }))

let root: string
let home: string
let previous: string
let data: string
const onMigration = vi.fn()
const choose = vi.fn<() => 'current' | 'previous' | 'cancel'>(() => 'cancel')
const open = () => prepareHome({ home, previous }, { onMigration, choose })

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-')))
  home = path.join(root, '.new-bot')
  previous = path.join(root, '.nengyongbot')
  data = path.join(previous, 'data')
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
  fs.rmSync(root, { recursive: true, force: true })
})

function seed(dir = data) {
  const store = createStore(path.join(dir, LEGACY_DATABASE_FILE))
  store.append('chief', { kind: 'user', text: '原有对话' })
  store.close()
}

function messages(file: string) {
  const store = createStore(file)
  try {
    return store.history('chief')
  } finally {
    store.close()
  }
}

it('keeps an explicit app home isolated even with both overrides present', () => {
  vi.stubEnv('NEW_BOT_HOME', undefined)
  vi.stubEnv('NENGYONGBOT_HOME', undefined)
  vi.spyOn(os, 'homedir').mockReturnValue(root)
  expect(homePaths()).toEqual({ home, previous })
  vi.stubEnv('NENGYONGBOT_HOME', previous)
  expect(homePaths()).toEqual({ home: previous, previous: null })
  vi.stubEnv('NEW_BOT_HOME', home)
  expect(homePaths()).toEqual({ home, previous: null })
})

it('starts a fresh install without creating a legacy home', async () => {
  const ready = await open()
  expect(ready?.home).toBe(home)
  expect(fs.existsSync(previous)).toBe(false)
  expect(lockHome(home)).toBeNull()
  ready?.release()
  expect(onMigration).not.toHaveBeenCalled()
})

it('reopens the existing database and the exact migration marker written by the spaced name release', async () => {
  const marker = 'new-bot-home-v1\nOpen New Bot.\n'
  fs.writeFileSync(previous, marker)
  const moved = path.join(root, 'New Bot Data')
  const database = path.join(moved, DATABASE_FILE)
  const store = createStore(database)
  store.append('chief', { kind: 'user', text: '原有对话' })
  store.close()
  fs.mkdirSync(home)
  fs.writeFileSync(path.join(home, DATA_DIR_FILE), moved)
  const ready = await open()
  expect(ready?.dataDir).toBe(moved)
  ready?.release()
  expect(messages(database)).toMatchObject([{ text: '原有对话' }])
  expect(fs.readFileSync(previous, 'utf8')).toBe(marker)
  expect(onMigration).not.toHaveBeenCalled()
  expect(choose).not.toHaveBeenCalled()
})

it('publishes one verified home, keeps the original offline and never migrates it again', async () => {
  seed()
  fs.writeFileSync(path.join(previous, 'devices.json'), 'devices')
  for (const rel of ['data/library/docs', 'data/skills/bot', 'backups/blobs']) {
    fs.mkdirSync(path.join(previous, rel), { recursive: true })
    fs.writeFileSync(path.join(previous, rel, 'example'), 'example')
  }
  const ready = await open()
  expect(ready?.home).toBe(home)
  expect(fs.readFileSync(path.join(home, 'devices.json'), 'utf8')).toBe('devices')
  for (const rel of ['data/library/docs', 'data/skills/bot', 'backups/blobs'])
    expect(fs.readFileSync(path.join(home, rel, 'example'), 'utf8')).toBe('example')
  expect(fs.readFileSync(previous, 'utf8')).toBe('new-bot-home-v1\nOpen New Bot.\n')
  expect(messages(path.join(home, 'data/app.db'))).toMatchObject([{ text: '原有对话' }])
  expect(messages(path.join(home + '.before-upgrade', 'data', LEGACY_DATABASE_FILE))).toHaveLength(1)
  expect(fs.existsSync(path.join(home, 'data', LEGACY_DATABASE_FILE))).toBe(false)
  expect(lockHome(home)).toBeNull()
  ready?.release()
  const next = await open()
  expect(next?.previousLibrary).toBe(path.join(data, 'library'))
  next?.release()
  expect(onMigration).toHaveBeenCalledTimes(1)
})

it('stops even a pre-bridge app from creating a second empty store from its old Dock icon', async () => {
  seed()
  const ready = await open()
  ready?.release()
  // beta.1 creates data directly. Later versions create the home before taking the lock.
  expect(() => fs.mkdirSync(data, { recursive: true })).toThrow()
  expect(() => lockHome(previous)).toThrow()
  expect(fs.existsSync(path.join(data, LEGACY_DATABASE_FILE))).toBe(false)
  const next = await open()
  expect(next?.home).toBe(home)
  next?.release()
  expect(choose).not.toHaveBeenCalled()
})

it('protects an earlier completed upgrade even when no marker was left at the old path', async () => {
  seed()
  fs.renameSync(previous, home + '.before-upgrade')
  createStore(path.join(home, 'data', DATABASE_FILE)).close()
  const ready = await open()
  ready?.release()
  expect(fs.statSync(previous).isFile()).toBe(true)
  expect(onMigration).not.toHaveBeenCalled()
})

it('never treats a retired home without its target or archive as a fresh install', async () => {
  seed()
  const ready = await open()
  ready?.release()
  fs.renameSync(home, home + '.removed')
  fs.renameSync(home + '.before-upgrade', home + '.saved')
  await expect(open()).rejects.toThrow()
  expect(fs.existsSync(home)).toBe(false)
})

it('does not remove an unrelated file or symlink at the old path', async () => {
  fs.writeFileSync(previous, 'keep')
  await expect(open()).rejects.toThrow()
  expect(fs.readFileSync(previous, 'utf8')).toBe('keep')
  fs.renameSync(previous, previous + '.file')
  fs.symlinkSync(previous + '.file', previous)
  await expect(open()).rejects.toThrow()
  expect(fs.lstatSync(previous).isSymbolicLink()).toBe(true)
})

it('does not create a new home while a legacy process has the old lock', async () => {
  seed()
  fs.writeFileSync(path.join(previous, 'nengyongbot.lock'), String(process.pid))
  await expect(open()).rejects.toThrow(previous)
  expect(fs.existsSync(home)).toBe(false)
})

it('never opens an empty store when the external disk is missing', async () => {
  fs.mkdirSync(previous)
  fs.writeFileSync(path.join(previous, DATA_DIR_FILE), path.join(root, 'offline'))
  await expect(open()).rejects.toThrow('offline')
  expect(fs.existsSync(home)).toBe(false)
})

it('preserves an external data path and its files, including the original database', async () => {
  const external = path.join(root, 'external')
  fs.mkdirSync(previous)
  fs.writeFileSync(path.join(previous, DATA_DIR_FILE), external)
  seed(external)
  const ready = await open()
  expect(resolveDataDir(home)).toBe(external)
  expect(messages(path.join(external, DATABASE_FILE))).toHaveLength(1)
  expect(messages(path.join(external, LEGACY_DATABASE_FILE))).toHaveLength(1)
  ready?.release()
  const next = await open()
  next?.release()
  expect(onMigration).toHaveBeenCalledTimes(1)
})

it('remaps an absolute data folder only when it moved with the home', async () => {
  const inside = path.join(previous, 'moved')
  seed(inside)
  fs.writeFileSync(path.join(previous, DATA_DIR_FILE), inside)
  const ready = await open()
  expect(resolveDataDir(home)).toBe(path.join(home, 'moved'))
  expect(messages(path.join(resolveDataDir(home), DATABASE_FILE))).toHaveLength(1)
  ready?.release()
})

it('upgrades an explicitly selected home in place without losing WAL entries', async () => {
  const source = createStore(path.join(root, 'source.db'))
  source.append('chief', { kind: 'user', text: '尚未写回' })
  fs.mkdirSync(data, { recursive: true })
  for (const suffix of ['', '-shm', '-wal'])
    fs.copyFileSync(path.join(root, 'source.db' + suffix), path.join(data, LEGACY_DATABASE_FILE + suffix))
  source.close()
  const ready = await prepareHome({ home: previous, previous: null }, { onMigration, choose })
  expect(ready?.home).toBe(previous)
  expect(messages(path.join(data, DATABASE_FILE))).toMatchObject([{ text: '尚未写回' }])
  expect(fs.existsSync(path.join(data, LEGACY_DATABASE_FILE))).toBe(true)
  ready?.release()
})

it('rejects unreadable credentials before switching homes', async () => {
  seed()
  fs.writeFileSync(path.join(previous, 'model.bin'), 'ciphertext')
  await expect(open()).rejects.toThrow('model.bin')
  expect(fs.readFileSync(path.join(previous, 'model.bin'), 'utf8')).toBe('ciphertext')
  expect(fs.existsSync(home)).toBe(false)
})

it('refuses to publish a corrupt database', async () => {
  seed()
  fs.writeFileSync(path.join(data, LEGACY_DATABASE_FILE), 'not sqlite')
  await expect(open()).rejects.toThrow()
  expect(fs.existsSync(home)).toBe(false)
  expect(fs.existsSync(previous)).toBe(true)
})

it('never overwrites either independent home when the user cancels', async () => {
  seed()
  createStore(path.join(home, 'data', DATABASE_FILE)).close()
  expect(await open()).toBeNull()
  expect(choose).toHaveBeenCalledOnce()
  expect(messages(path.join(data, LEGACY_DATABASE_FILE))).toHaveLength(1)
  expect(messages(path.join(home, 'data', DATABASE_FILE))).toHaveLength(0)
})

it('does not open an empty database when the old home has only a library', async () => {
  fs.mkdirSync(path.join(data, 'library'), { recursive: true })
  await expect(open()).rejects.toThrow()
  expect(fs.existsSync(home)).toBe(false)
})

it('can retry after a failed copy without leaving a partially initialized new home', async () => {
  seed()
  vi.spyOn(fs.promises, 'cp').mockRejectedValueOnce(new Error('ENOSPC'))
  await expect(open()).rejects.toThrow('ENOSPC')
  expect(fs.existsSync(home)).toBe(false)
  const ready = await open()
  expect(messages(path.join(home, 'data', DATABASE_FILE))).toHaveLength(1)
  ready?.release()
})

it('stops when the old data folder already contains an unrelated app.db', async () => {
  seed()
  createStore(path.join(data, DATABASE_FILE)).close()
  await expect(open()).rejects.toThrow('app.db')
  expect(fs.existsSync(home)).toBe(false)
})

it('does not replay an old external database when the migrated one goes missing', async () => {
  const external = path.join(root, 'drive')
  fs.mkdirSync(previous)
  fs.writeFileSync(path.join(previous, DATA_DIR_FILE), external)
  seed(external)
  const ready = await open()
  ready?.release()
  fs.unlinkSync(path.join(external, DATABASE_FILE))
  await expect(open()).rejects.toThrow(external)
  expect(fs.existsSync(path.join(external, DATABASE_FILE))).toBe(false)
})

it('can initialize a new install interrupted before the first database was created', async () => {
  fs.mkdirSync(path.join(home, 'data'), { recursive: true })
  const ready = await open()
  ready?.release()
  expect(onMigration).not.toHaveBeenCalled()
})

it('recovers a verified copy if the process stopped after archiving the old home', async () => {
  seed()
  const rename = fs.renameSync
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (to === home) throw new Error('interrupted')
    return rename(from, to)
  })
  await expect(open()).rejects.toThrow('interrupted')
  expect(fs.existsSync(home)).toBe(false)
  expect(() => fs.mkdirSync(previous, { recursive: true })).toThrow()
  vi.restoreAllMocks()
  const ready = await open()
  expect(messages(path.join(home, 'data', DATABASE_FILE))).toHaveLength(1)
  expect(fs.statSync(previous).isFile()).toBe(true)
  ready?.release()
})

it('can retry when the disk fills while writing the old version guard', async () => {
  seed()
  const write = fs.writeFileSync
  vi.spyOn(fs, 'writeFileSync').mockImplementation((file, contents, options) => {
    if (String(contents).includes('Open New Bot.')) {
      write(file, '', options)
      throw new Error('ENOSPC')
    }
    write(file, contents, options)
  })
  await expect(open()).rejects.toThrow('ENOSPC')
  vi.restoreAllMocks()
  expect(messages(path.join(data, LEGACY_DATABASE_FILE))).toHaveLength(1)
  const ready = await open()
  expect(messages(path.join(home, 'data', DATABASE_FILE))).toHaveLength(1)
  ready?.release()
})

it('never overwrites something created at the old path during the switch', async () => {
  seed()
  const rename = fs.renameSync
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    rename(from, to)
    if (from === previous) fs.writeFileSync(previous, 'someone else')
  })
  await expect(open()).rejects.toThrow()
  expect(fs.readFileSync(previous, 'utf8')).toBe('someone else')
  expect(messages(path.join(home + '.before-upgrade', 'data', LEGACY_DATABASE_FILE))).toHaveLength(1)
  expect(fs.existsSync(home)).toBe(false)
})

it('protects the old path even on a filesystem without hard links', async () => {
  seed()
  vi.spyOn(fs, 'linkSync').mockImplementationOnce(() => {
    throw Object.assign(new Error('not supported'), { code: 'ENOTSUP' })
  })
  const ready = await open()
  ready?.release()
  expect(fs.statSync(previous).isFile()).toBe(true)
  const next = await open()
  next?.release()
  expect(choose).not.toHaveBeenCalled()
})

it('can open either side of a conflict without mixing their histories', async () => {
  seed()
  createStore(path.join(home, 'data', DATABASE_FILE)).close()
  choose.mockReturnValueOnce('current')
  const first = await open()
  expect(first?.home).toBe(home)
  first?.release()
  choose.mockReturnValueOnce('previous')
  const second = await open()
  expect(second?.home).toBe(previous)
  expect(messages(path.join(data, DATABASE_FILE))).toHaveLength(1)
  expect(messages(path.join(home, 'data', DATABASE_FILE))).toHaveLength(0)
  second?.release()
})

it('will not use an external directory already in use from the previous home', async () => {
  const external = path.join(root, 'external')
  seed(external)
  for (const dir of [home, previous]) {
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, DATA_DIR_FILE), external)
  }
  fs.writeFileSync(path.join(previous, 'nengyongbot.lock'), String(process.pid))
  choose.mockReturnValueOnce('current')
  await expect(open()).rejects.toThrow(previous)
})

it('does not follow a data symlink into a different home while staging', async () => {
  const external = path.join(root, 'external')
  seed(external)
  fs.mkdirSync(previous)
  fs.symlinkSync(external, data, 'junction')
  await expect(open()).rejects.toThrow()
  expect(fs.existsSync(path.join(external, LEGACY_DATABASE_FILE))).toBe(true)
  expect(fs.existsSync(path.join(external, DATABASE_FILE))).toBe(false)
})

it('recovers when the process stops immediately after publishing an external database', async () => {
  seed()
  const rename = fs.renameSync
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    rename(from, to)
    if (to === path.join(data, DATABASE_FILE)) throw new Error('interrupted')
  })
  const launch = () => prepareHome({ home: previous, previous: null }, { onMigration, choose })
  await expect(launch()).rejects.toThrow('interrupted')
  vi.restoreAllMocks()
  const next = await launch()
  expect(messages(path.join(data, DATABASE_FILE))).toHaveLength(1)
  next?.release()
})

it('picks up new messages on retry when the previous version changed the source', async () => {
  seed()
  const rename = fs.renameSync
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (to === path.join(data, DATABASE_FILE)) throw new Error('interrupted')
    rename(from, to)
  })
  const launch = () => prepareHome({ home: previous, previous: null }, { onMigration, choose })
  await expect(launch()).rejects.toThrow('interrupted')
  vi.restoreAllMocks()
  seed()
  const next = await launch()
  expect(messages(path.join(data, DATABASE_FILE))).toHaveLength(2)
  next?.release()
})

it('does not rename an original database through a symlink used as the whole previous home', async () => {
  const external = path.join(root, 'elsewhere')
  seed(path.join(external, 'data'))
  fs.symlinkSync(external, previous, 'junction')
  await expect(open()).rejects.toThrow(previous)
  expect(fs.existsSync(path.join(external, 'data', LEGACY_DATABASE_FILE))).toBe(true)
  expect(fs.existsSync(path.join(external, 'data', DATABASE_FILE))).toBe(false)
})

it('will not delete files through a link in place of the new home', async () => {
  seed()
  const elsewhere = path.join(root, 'elsewhere')
  fs.mkdirSync(elsewhere)
  fs.writeFileSync(path.join(elsewhere, '.DS_Store'), 'keep')
  fs.symlinkSync(elsewhere, home, 'junction')
  await expect(open()).rejects.toThrow(home)
  expect(fs.readFileSync(path.join(elsewhere, '.DS_Store'), 'utf8')).toBe('keep')
})

it('uses the latest app.db if an in-place upgrade is later moved to the default home', async () => {
  seed()
  const initial = await prepareHome({ home: previous, previous: null }, { onMigration, choose })
  const store = createStore(path.join(data, DATABASE_FILE))
  store.append('chief', { kind: 'user', text: '新消息' })
  store.close()
  initial?.release()
  const ready = await open()
  expect(messages(path.join(home, 'data', DATABASE_FILE))).toHaveLength(2)
  ready?.release()
})

it('does not publish a copy if a library file was truncated', async () => {
  seed()
  const file = path.join('data', 'library', 'report.md')
  fs.mkdirSync(path.join(data, 'library'))
  fs.writeFileSync(path.join(previous, file), 'complete')
  const copy = fs.promises.cp
  vi.spyOn(fs.promises, 'cp').mockImplementationOnce(async (from, to, options) => {
    await copy(from, to, options)
    fs.truncateSync(path.join(String(to), file))
  })
  await expect(open()).rejects.toThrow('report.md')
  expect(fs.readFileSync(path.join(previous, file), 'utf8')).toBe('complete')
  expect(fs.existsSync(home)).toBe(false)
})

it('never reinitializes a truncated app.db after the upgrade', async () => {
  seed()
  const initial = await open()
  initial?.release()
  const file = path.join(home, 'data', DATABASE_FILE)
  fs.truncateSync(file)
  await expect(open()).rejects.toThrow(DATABASE_FILE)
  expect(fs.statSync(file).size).toBe(0)
  expect(messages(path.join(home + '.before-upgrade', 'data', LEGACY_DATABASE_FILE))).toHaveLength(1)
})

it('does not adopt a different application database on a reconnected drive', async () => {
  fs.mkdirSync(home)
  const dir = path.join(root, 'drive')
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(home, DATA_DIR_FILE), dir)
  const file = path.join(dir, DATABASE_FILE)
  const foreign = new DatabaseSync(file)
  foreign.exec('create table unrelated (id integer)')
  foreign.close()
  const contents = fs.readFileSync(file)
  await expect(open()).rejects.toThrow(DATABASE_FILE)
  expect(fs.readFileSync(file)).toEqual(contents)
  expect(fs.readdirSync(dir)).toEqual([DATABASE_FILE])
})

it.each(['', '-wal', '-journal', '-shm'])('rejects a linked app.db%s without touching it', async (suffix) => {
  const file = path.join(home, 'data', DATABASE_FILE)
  createStore(file).close()
  const external = path.join(root, 'elsewhere')
  if (suffix) fs.writeFileSync(external, 'keep')
  else fs.renameSync(file, external)
  fs.symlinkSync(external, file + suffix)
  const contents = fs.readFileSync(external)
  await expect(open()).rejects.toThrow(DATABASE_FILE)
  expect(fs.readFileSync(external)).toEqual(contents)
})

it('never creates a blank database if an import stopped after moving the live directory', async () => {
  const dir = path.join(home, 'data')
  createStore(path.join(dir, DATABASE_FILE)).close()
  const saved = dir + '.before-import-2026-12-13 1050'
  fs.renameSync(dir, saved)
  await expect(open()).rejects.toThrow(saved)
  expect(fs.existsSync(dir)).toBe(false)
  expect(fs.existsSync(path.join(saved, DATABASE_FILE))).toBe(true)
})

it('will not create a new store for an incomplete home selected in a conflict', async () => {
  seed()
  fs.mkdirSync(home)
  fs.writeFileSync(path.join(home, 'language.json'), '"zh"')
  choose.mockReturnValueOnce('current')
  await expect(open()).rejects.toThrow(home)
  expect(fs.existsSync(path.join(home, 'data/app.db'))).toBe(false)
})

it('rejects a data directory outside the old home that really points back inside', async () => {
  seed()
  const alias = path.join(root, 'external')
  fs.symlinkSync(data, alias, 'junction')
  fs.writeFileSync(path.join(previous, DATA_DIR_FILE), alias)
  await expect(open()).rejects.toThrow(alias)
  expect(messages(path.join(alias, LEGACY_DATABASE_FILE))).toHaveLength(1)
  expect(fs.existsSync(home + '.before-upgrade')).toBe(false)
})

it('keeps an absolute link inside the old home from breaking after the move', async () => {
  seed()
  const dir = path.join(previous, 'docs')
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'old.txt'), 'history')
  fs.symlinkSync(dir, path.join(data, 'library'), 'junction')
  const ready = await open()
  ready?.release()
  expect(fs.readFileSync(path.join(home, 'data/library/old.txt'), 'utf8')).toBe('history')
  expect(fs.realpathSync(path.join(home, 'data/library'))).toBe(path.join(home, 'docs'))
})

it('does not allow two profiles to run jobs from the same external data folder', async () => {
  const other = path.join(root, 'second-profile')
  const target = path.join(root, 'external')
  createStore(path.join(target, DATABASE_FILE)).close()
  for (const dir of [home, other]) {
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, DATA_DIR_FILE), target)
  }
  const first = await open()
  const launch = () => prepareHome({ home: other, previous: null }, { onMigration, choose })
  try {
    await expect(launch()).rejects.toThrow(target)
  } finally {
    first?.release()
  }
  const second = await launch()
  second?.release()
})

it('detects new messages written to a retired in-place database before opening or archiving it', async () => {
  seed()
  const launch = () => prepareHome({ home: previous, previous: null }, { onMigration, choose })
  const first = await launch()
  first?.release()
  seed()
  await expect(launch()).rejects.toThrow(LEGACY_DATABASE_FILE)
  await expect(open()).rejects.toThrow(LEGACY_DATABASE_FILE)
  expect(messages(path.join(data, LEGACY_DATABASE_FILE))).toHaveLength(2)
  expect(messages(path.join(data, DATABASE_FILE))).toHaveLength(1)
})

it('can continue with the verified new database after the user archives the changed old one', async () => {
  seed()
  const first = await prepareHome({ home: previous, previous: null }, { onMigration, choose })
  first?.release()
  seed()
  await expect(open()).rejects.toThrow(LEGACY_DATABASE_FILE)
  fs.renameSync(path.join(data, LEGACY_DATABASE_FILE), path.join(root, 'archived.db'))
  const ready = await open()
  ready?.release()
  expect(messages(path.join(home, 'data', DATABASE_FILE))).toHaveLength(1)
  expect(messages(path.join(root, 'archived.db'))).toHaveLength(2)
})

it('verifies the staged database again after interruption before publishing it', async () => {
  seed()
  const rename = fs.renameSync
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (to === home) throw new Error('interrupted')
    return rename(from, to)
  })
  await expect(open()).rejects.toThrow('interrupted')
  vi.restoreAllMocks()
  fs.truncateSync(path.join(home + '.upgrading', 'home/data', DATABASE_FILE))
  await expect(open()).rejects.toThrow(DATABASE_FILE)
  expect(fs.existsSync(home)).toBe(false)
  expect(messages(path.join(home + '.before-upgrade', 'data', LEGACY_DATABASE_FILE))).toHaveLength(1)
})

it('moves only local MCP launch paths with the home, preserving secrets and custom fields', async () => {
  seed()
  const config = (dir: string) => ({
    custom: 'keep',
    mcpServers: {
      local: {
        command: path.join(dir, 'tool'),
        cwd: dir,
        args: [path.join(dir, 'script.js'), previous + '-other', 'text ' + previous],
        env: { TOKEN: previous },
      },
      remote: { url: 'https://example.org', headers: { Authorization: previous } },
    },
  })
  fs.writeFileSync(path.join(previous, 'mcp.json'), JSON.stringify(config(previous)))
  const ready = await open()
  ready?.release()
  expect(JSON.parse(fs.readFileSync(path.join(home, 'mcp.json'), 'utf8'))).toEqual(config(home))
  expect(JSON.parse(fs.readFileSync(path.join(home + '.before-upgrade', 'mcp.json'), 'utf8'))).toEqual(config(previous))
})

it('does not authorize a fresh database if the verified one disappears while locking the folder', async () => {
  const file = path.join(home, 'data', DATABASE_FILE)
  createStore(file).close()
  const copy = fs.copyFileSync
  vi.spyOn(fs, 'copyFileSync').mockImplementation((from, to, mode) => {
    copy(from, to, mode)
    if (path.dirname(String(to)) === path.dirname(file)) fs.renameSync(file, path.join(root, 'removed.db'))
  })
  await expect(open()).rejects.toThrow()
  expect(fs.existsSync(file)).toBe(false)
  expect(fs.existsSync(path.join(root, 'removed.db'))).toBe(true)
})
