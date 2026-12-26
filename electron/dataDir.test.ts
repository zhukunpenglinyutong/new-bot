// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, expect, it, vi } from 'vitest'
import { createFollowUps } from '../harness/followUps'
import { createStore, type Store } from '../harness/store'
import { DATA_LOCK_FILE, lockDataDir } from './homeLock'
import {
  checkBackup,
  DATABASE_FILE,
  exportData,
  importData,
  installationDir,
  isInside,
  LIBRARY_DIR,
  moveData,
  moveOutOfApp,
  moveTarget,
  resolveDataDir,
  SKILLS_DIR,
} from './dataDir'

let home: string
let dataDir: string
let appDir: string
let store: Store
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'))
  appDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'install-')), 'NewBot')
  fs.mkdirSync(appDir)
  dataDir = resolveDataDir(home)
  store = createStore(path.join(dataDir, DATABASE_FILE))
  store.append('chief', { kind: 'user', text: '你好' })
  fs.mkdirSync(path.join(dataDir, LIBRARY_DIR))
  fs.writeFileSync(path.join(dataDir, LIBRARY_DIR, '周报.md'), '# 周报')
})

const entriesIn = (dir: string) => createStore(path.join(dir, DATABASE_FILE)).history('chief')

it('keeps the data in data/ under the app home', () => {
  expect(dataDir).toBe(path.join(home, 'data'))
  expect(fs.existsSync(path.join(dataDir, 'app.db'))).toBe(true)
})

it('exports a dated folder with the database and the library', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'export-'))
  const target = exportData(store, dataDir, parent, appDir, new Date('2026-11-18T23:05:00+08:00'))
  expect(path.basename(target)).toBe('NewBot 备份 2026-11-18 2305')
  expect(entriesIn(target)).toMatchObject([{ text: '你好' }])
  expect(fs.existsSync(path.join(target, LIBRARY_DIR, '周报.md'))).toBe(true)
})

it('exports the skills of the bots with the rest', () => {
  fs.mkdirSync(path.join(dataDir, SKILLS_DIR, 'chief', 'pdf'), { recursive: true })
  fs.writeFileSync(path.join(dataDir, SKILLS_DIR, 'chief', 'pdf', 'SKILL.md'), '# PDF')
  const target = exportData(store, dataDir, fs.mkdtempSync(path.join(os.tmpdir(), 'export-')), appDir)
  expect(fs.readFileSync(path.join(target, SKILLS_DIR, 'chief', 'pdf', 'SKILL.md'), 'utf8')).toBe('# PDF')
})

it('imports a backup in place of the current data and keeps the current data next to it', () => {
  const backup = exportData(store, dataDir, fs.mkdtempSync(path.join(os.tmpdir(), 'export-')), appDir)
  store.append('chief', { kind: 'user', text: '导出之后的消息' })
  checkBackup(backup, dataDir)
  const kept = importData(store, dataDir, backup, new Date('2026-11-18T23:05:00+08:00'))
  expect(entriesIn(dataDir)).toMatchObject([{ text: '你好' }])
  expect(kept).toBe(`${dataDir}.before-import-2026-11-18 2305`)
  expect(entriesIn(kept)).toHaveLength(2)
})

it('refuses to import a folder that holds no NewBot database', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'random-'))
  expect(() => checkBackup(folder, dataDir)).toThrow('没有 NewBot 的数据')
})

it('refuses a backup that links to the live database instead of containing a copy', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'linked-'))
  fs.symlinkSync(path.join(dataDir, DATABASE_FILE), path.join(folder, 'nengyongbot.db'))
  expect(() => checkBackup(folder, dataDir)).toThrow('nengyongbot.db')
})

it('keeps the current data if the database disappears while the import is being confirmed', () => {
  const backup = exportData(store, dataDir, fs.mkdtempSync(path.join(os.tmpdir(), 'export-')), appDir)
  checkBackup(backup, dataDir)
  fs.unlinkSync(path.join(backup, DATABASE_FILE))
  expect(() => importData(store, dataDir, backup)).toThrow('导入失败')
  expect(entriesIn(dataDir)).toMatchObject([{ text: '你好' }])
  expect(fs.readdirSync(home)).toEqual(['data'])
})

it('puts the current data back if the replacement cannot move into place', () => {
  const backup = exportData(store, dataDir, fs.mkdtempSync(path.join(os.tmpdir(), 'export-')), appDir)
  store.append('chief', { kind: 'user', text: '导出之后的消息' })
  const rename = fs.renameSync
  const move = vi
    .spyOn(fs, 'renameSync')
    .mockImplementationOnce(rename)
    .mockImplementationOnce(() => {
      throw new Error('disk busy')
    })
  try {
    expect(() => importData(store, dataDir, backup)).toThrow('disk busy')
  } finally {
    move.mockRestore()
  }
  expect(entriesIn(dataDir)).toMatchObject([{ text: '你好' }, { text: '导出之后的消息' }])
  expect(fs.readdirSync(home)).toEqual(['data'])
})

it('reports where the current data is kept when both replacement and rollback fail', () => {
  const backup = exportData(store, dataDir, fs.mkdtempSync(path.join(os.tmpdir(), 'export-')), appDir)
  store.append('chief', { kind: 'user', text: '导出之后的消息' })
  const now = new Date('2026-11-18T23:05:00+08:00')
  const kept = `${dataDir}.before-import-2026-11-18 2305`
  const rename = fs.renameSync
  const move = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (to === dataDir) throw new Error('disk busy')
    rename(from, to)
  })
  try {
    expect(() => importData(store, dataDir, backup, now)).toThrow(
      new Error(`导入失败，没能把原数据放回原处（disk busy）。原数据保留在 ${kept}。`),
    )
  } finally {
    move.mockRestore()
  }
  expect(entriesIn(kept)).toMatchObject([{ text: '你好' }, { text: '导出之后的消息' }])
  expect(fs.readdirSync(home)).toEqual([path.basename(kept)])
})

it('refuses to import the data dir into itself', () => {
  expect(() => checkBackup(dataDir, dataDir)).toThrow('当前')
})

it('moves the data dir into the chosen folder and opens it there from then on', () => {
  const target = moveTarget(fs.mkdtempSync(path.join(os.tmpdir(), 'move-')), dataDir, appDir)
  moveData(store, home, dataDir, target)
  expect(resolveDataDir(home)).toBe(target)
  expect(entriesIn(target)).toMatchObject([{ text: '你好' }])
  expect(fs.existsSync(path.join(target, LIBRARY_DIR, '周报.md'))).toBe(true)
  expect(fs.existsSync(dataDir)).toBe(false)
})

it('moves a live data folder without copying its lock or dropping similarly named user files', () => {
  const release = lockDataDir(dataDir)
  const target = moveTarget(home, dataDir, appDir)
  fs.writeFileSync(path.join(dataDir, LIBRARY_DIR, DATA_LOCK_FILE), 'keep')
  fs.writeFileSync(path.join(dataDir, DATA_LOCK_FILE + '.notes'), 'keep')
  moveData(store, home, dataDir, target)
  release?.()
  expect(fs.existsSync(path.join(target, DATA_LOCK_FILE))).toBe(false)
  expect(fs.readFileSync(path.join(target, LIBRARY_DIR, DATA_LOCK_FILE), 'utf8')).toBe('keep')
  expect(fs.readFileSync(path.join(target, DATA_LOCK_FILE + '.notes'), 'utf8')).toBe('keep')
})

it('does not import a lock from another data folder', () => {
  const source = exportData(store, dataDir, home, appDir)
  const release = lockDataDir(source)
  fs.writeFileSync(path.join(source, LIBRARY_DIR, DATA_LOCK_FILE), 'keep')
  importData(store, dataDir, source)
  expect(fs.existsSync(path.join(dataDir, DATA_LOCK_FILE))).toBe(false)
  expect(fs.readFileSync(path.join(dataDir, LIBRARY_DIR, DATA_LOCK_FILE), 'utf8')).toBe('keep')
  expect(lockDataDir(source)).toBeNull()
  release?.()
})

it('refuses a conflicting lock name in a backup instead of dropping a user file', () => {
  const source = exportData(store, dataDir, home, appDir)
  fs.writeFileSync(path.join(source, DATA_LOCK_FILE), 'user data')
  expect(() => importData(store, dataDir, source)).toThrow(DATA_LOCK_FILE)
  expect(fs.readFileSync(path.join(source, DATA_LOCK_FILE), 'utf8')).toBe('user data')
  expect(entriesIn(dataDir)).toMatchObject([{ text: '你好' }])
})

it('recognizes child names beginning with two dots without accepting siblings', () => {
  expect(isInside(path.join(home, '..backups'), home)).toBe(true)
  expect(isInside(path.join(home, '..', 'backups'), home)).toBe(false)
})

it('refuses to move the data dir into itself', () => {
  expect(() => moveTarget(path.join(dataDir, LIBRARY_DIR), dataDir, appDir)).toThrow('当前数据目录里面')
})

it('refuses to move the data dir into the app folder, which uninstalling deletes', () => {
  expect(() => moveTarget(appDir, dataDir, appDir)).toThrow('安装目录')
})

it('refuses to export a backup into the app folder', () => {
  expect(() => exportData(store, dataDir, appDir, appDir)).toThrow('安装目录')
})

it('moves a data dir inside the app folder next to it and opens it there from then on', () => {
  const inside = path.join(appDir, 'NewBot 数据')
  moveData(store, home, dataDir, inside)
  const outside = path.join(path.dirname(appDir), 'NewBot 数据')
  expect(moveOutOfApp(home, inside, appDir)).toBe(outside)
  expect(resolveDataDir(home)).toBe(outside)
  expect(entriesIn(outside)).toMatchObject([{ text: '你好' }])
  expect(fs.existsSync(inside)).toBe(false)
})

it('leaves a data dir outside the app folder where it is', () => {
  expect(moveOutOfApp(home, dataDir, appDir)).toBeNull()
  expect(resolveDataDir(home)).toBe(dataDir)
})

it('treats the entire macOS application bundle as the install folder', () => {
  const bundle = path.join(appDir, 'NewBot.app')
  const resources = path.join(bundle, 'Contents', 'Resources')
  fs.mkdirSync(resources, { recursive: true })
  const installation = installationDir(path.join(bundle, 'Contents', 'MacOS', 'NewBot'))
  expect(installation).toBe(bundle)
  expect(() => moveTarget(resources, dataDir, installation)).toThrow('安装目录')
  expect(() => moveOutOfApp(home, path.join(bundle, 'Contents'), installation)).toThrow('安装目录')
  const ordinary = path.join(appDir, 'Contents', 'MacOS')
  expect(installationDir(path.join(ordinary, 'tool'))).toBe(ordinary)
})

it.each(['New Bot', 'Nengyong Bot'])(
  'protects the old Windows install folder when NSIS nested the new app inside %s',
  (name) => {
    const previous = path.join(appDir, name)
    const current = path.join(previous, 'NewBot')
    const exe = path.join(current, 'NewBot.exe')
    fs.mkdirSync(current, { recursive: true })
    expect(installationDir(exe)).toBe(current)
    fs.writeFileSync(path.join(previous, name + '.exe'), '')
    expect(installationDir(exe)).toBe(previous)
    fs.writeFileSync(exe, 'keep')
    expect(() => moveOutOfApp(home, current, previous)).toThrow('安装目录')
    const inside = path.join(previous, 'old user data')
    moveData(store, home, dataDir, inside)
    const outside = moveOutOfApp(home, inside, installationDir(exe))
    expect(outside).toBe(path.join(appDir, 'NewBot 数据'))
    expect(entriesIn(resolveDataDir(home))).toMatchObject([{ text: '你好' }])
  },
)

it('protects both Windows install folders after two successive name changes', () => {
  const legacy = path.join(appDir, 'Nengyong Bot')
  const previous = path.join(legacy, 'New Bot')
  const current = path.join(previous, 'NewBot')
  fs.mkdirSync(current, { recursive: true })
  fs.writeFileSync(path.join(legacy, 'Uninstall Nengyong Bot.exe'), '')
  fs.writeFileSync(path.join(previous, 'Uninstall New Bot.exe'), '')
  expect(installationDir(path.join(current, 'NewBot.exe'))).toBe(legacy)
  expect(installationDir(path.join(previous, 'NewBot.exe'))).toBe(legacy)
  expect(installationDir(path.join(previous, 'New Bot.exe'))).toBe(legacy)
  expect(() => moveOutOfApp(home, previous, legacy)).toThrow('安装目录')
})

it('does not broaden the Windows install folder for unrelated files or symlinks', () => {
  const current = path.join(appDir, 'NewBot')
  const exe = path.join(current, 'NewBot.exe')
  fs.mkdirSync(current)
  fs.writeFileSync(path.join(appDir, 'Nengyong Bot.exe'), '')
  expect(installationDir(exe)).toBe(current)
  const previous = path.join(appDir, 'Nengyong Bot')
  fs.mkdirSync(previous)
  fs.symlinkSync(path.join(appDir, 'Nengyong Bot.exe'), path.join(previous, 'Nengyong Bot.exe'))
  expect(installationDir(path.join(previous, 'NewBot', 'NewBot.exe'))).toBe(path.join(previous, 'NewBot'))
})

it('rescues data reached through an external alias without removing the linked folder', () => {
  const inside = path.join(appDir, 'data')
  moveData(store, home, dataDir, inside)
  const alias = path.join(home, 'alias')
  fs.symlinkSync(inside, alias, 'junction')
  fs.writeFileSync(path.join(home, 'data-dir.txt'), alias)
  const outside = moveOutOfApp(home, alias, appDir)
  expect(outside).toBe(path.join(path.dirname(appDir), 'NewBot 数据'))
  expect(resolveDataDir(home)).toBe(outside)
  expect(entriesIn(resolveDataDir(home))).toMatchObject([{ text: '你好' }])
  expect(entriesIn(alias)).toMatchObject([{ text: '你好' }])
})

it('keeps external data intact when the app folder contains a link to it', () => {
  const inside = path.join(appDir, 'link')
  store.close()
  fs.symlinkSync(dataDir, inside, 'junction')
  fs.writeFileSync(path.join(home, 'data-dir.txt'), inside)
  expect(moveOutOfApp(home, inside, appDir)).toBe(path.join(path.dirname(appDir), 'NewBot 数据'))
  expect(entriesIn(dataDir)).toMatchObject([{ text: '你好' }])
  expect(entriesIn(resolveDataDir(home))).toMatchObject([{ text: '你好' }])
})

it('never moves the installation itself or a parent directory via a link', () => {
  fs.writeFileSync(path.join(appDir, 'NewBot.exe'), 'keep')
  const alias = path.join(appDir, 'link')
  fs.symlinkSync(path.dirname(appDir), alias, 'junction')
  expect(() => moveOutOfApp(home, alias, appDir)).toThrow('安装目录')
  expect(() => moveOutOfApp(home, appDir, appDir)).toThrow('安装目录')
  expect(moveOutOfApp(home, path.dirname(appDir), appDir)).toBeNull()
  expect(fs.readFileSync(path.join(appDir, 'NewBot.exe'), 'utf8')).toBe('keep')
  expect(resolveDataDir(home)).toBe(dataDir)
})

it('refuses to move onto a folder that already exists', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'move-'))
  fs.mkdirSync(moveTarget(parent, dataDir, appDir))
  expect(() => moveTarget(parent, dataDir, appDir)).toThrow('已有同名的文件夹')
})

it('leaves a folder created while the move was being confirmed completely untouched', () => {
  const target = moveTarget(home, dataDir, appDir)
  fs.mkdirSync(target)
  fs.mkdirSync(path.join(target, DATABASE_FILE))
  fs.writeFileSync(path.join(target, 'other.txt'), 'keep')
  expect(() => moveData(store, home, dataDir, target)).toThrow('已有同名的文件夹')
  expect(fs.readFileSync(path.join(target, 'other.txt'), 'utf8')).toBe('keep')
  expect(fs.readdirSync(target).sort()).toEqual([DATABASE_FILE, 'other.txt'])
  expect(entriesIn(dataDir)).toMatchObject([{ text: '你好' }])
})

it('never overwrites a destination that appeared while exporting', () => {
  const now = new Date('2026-11-18T23:05:00+08:00')
  const target = path.join(home, 'NewBot 备份 2026-11-18 2305')
  const backup = store.backupTo
  vi.spyOn(store, 'backupTo').mockImplementationOnce((file) => {
    fs.mkdirSync(target, { recursive: true })
    fs.writeFileSync(path.join(target, DATABASE_FILE), 'keep')
    backup(file)
  })
  expect(() => exportData(store, dataDir, home, appDir, now)).toThrow('已有同名的备份')
  expect(fs.readFileSync(path.join(target, DATABASE_FILE), 'utf8')).toBe('keep')
  expect(fs.readdirSync(home).sort()).toEqual([path.basename(target), 'data'])
})

it('rejects moving or exporting through a link inside the data or install folder', () => {
  const library = path.join(home, 'library-link')
  const application = path.join(home, 'app-link')
  fs.symlinkSync(path.join(dataDir, LIBRARY_DIR), library, 'junction')
  fs.symlinkSync(appDir, application, 'junction')
  expect(() => moveTarget(library, dataDir, appDir)).toThrow('当前数据目录')
  expect(() => moveTarget(application, dataDir, appDir)).toThrow('安装目录')
  expect(() => exportData(store, dataDir, application, appDir)).toThrow('安装目录')
  expect(() => exportData(store, dataDir, library, appDir)).toThrow('当前数据目录')
})

it('rechecks the physical parent when a link changes after confirmation', () => {
  const link = path.join(home, 'destination')
  fs.symlinkSync(path.dirname(appDir), link, 'junction')
  const target = moveTarget(link, dataDir, appDir)
  fs.unlinkSync(link)
  fs.symlinkSync(path.join(dataDir, LIBRARY_DIR), link, 'junction')
  expect(() => moveData(store, home, dataDir, target)).toThrow('当前数据目录')
  expect(resolveDataDir(home)).toBe(dataDir)
  expect(entriesIn(dataDir)).toMatchObject([{ text: '你好' }])
})

it('does not truncate an existing location when a disk fills while saving the new one', () => {
  const target = moveTarget(home, dataDir, appDir)
  const pointer = path.join(home, 'data-dir.txt')
  fs.writeFileSync(pointer, dataDir)
  const write = fs.writeFileSync
  const failure = vi.spyOn(fs, 'writeFileSync').mockImplementationOnce((file, _contents, options) => {
    write(file, '', options)
    throw new Error('ENOSPC')
  })
  try {
    expect(() => moveData(store, home, dataDir, target)).toThrow('ENOSPC')
  } finally {
    failure.mockRestore()
  }
  expect(resolveDataDir(home)).toBe(dataDir)
  expect(entriesIn(dataDir)).toMatchObject([{ text: '你好' }])
  expect(fs.readdirSync(home).sort()).toEqual(['data', 'data-dir.txt'])
})

it('refuses to start on a moved data dir that is gone, instead of creating an empty one', () => {
  const target = moveTarget(fs.mkdtempSync(path.join(os.tmpdir(), 'move-')), dataDir, appDir)
  moveData(store, home, dataDir, target)
  fs.rmSync(target, { recursive: true })
  expect(() => resolveDataDir(home)).toThrow('找不到数据目录')
  expect(fs.existsSync(target)).toBe(false)
})

it('does not fall back to a fresh database if the data directory pointer is a dangling link', () => {
  fs.symlinkSync(path.join(home, 'disconnected'), path.join(home, 'data-dir.txt'))
  expect(() => resolveDataDir(home)).toThrow('data-dir.txt')
})

it.each(['nengyongbot.db', 'superbot.db'])('imports %s with the writes still in its own -wal', (name) => {
  store.append('chief', { kind: 'user', text: '还在 -wal 里' })
  const legacy = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-'))
  for (const suffix of ['', '-wal', '-shm']) {
    fs.copyFileSync(path.join(dataDir, DATABASE_FILE + suffix), path.join(legacy, name + suffix))
  }
  checkBackup(legacy, dataDir)
  importData(store, dataDir, legacy)
  expect(fs.existsSync(path.join(legacy, name))).toBe(true)
  expect(fs.existsSync(path.join(dataDir, name))).toBe(false)
  expect(entriesIn(dataDir)).toMatchObject([{ text: '你好' }, { text: '还在 -wal 里' }])
})

it('leaves an older -wal alone when the imported folder already holds the new database', () => {
  const backup = exportData(store, dataDir, fs.mkdtempSync(path.join(os.tmpdir(), 'export-')), appDir)
  fs.writeFileSync(path.join(backup, 'superbot.db-wal'), 'not this database’s log')
  importData(store, dataDir, backup)
  expect(fs.readFileSync(path.join(dataDir, 'superbot.db-wal'), 'utf8')).toBe('not this database’s log')
  expect(entriesIn(dataDir)).toMatchObject([{ text: '你好' }])
})

it('does not replay an orphaned app.db WAL onto an imported older database', () => {
  const backup = exportData(store, dataDir, fs.mkdtempSync(path.join(os.tmpdir(), 'export-')), appDir)
  fs.renameSync(path.join(backup, DATABASE_FILE), path.join(backup, 'nengyongbot.db'))
  store.append('chief', { kind: 'user', text: 'not part of the export' })
  for (const suffix of ['-wal', '-shm']) {
    fs.copyFileSync(path.join(dataDir, DATABASE_FILE + suffix), path.join(backup, 'app.db' + suffix))
  }
  importData(store, dataDir, backup)
  expect(entriesIn(dataDir)).toMatchObject([{ text: '你好' }])
  expect(fs.existsSync(path.join(backup, 'app.db-wal'))).toBe(true)
})

it('ignores a newer orphaned log when restoring an older Super Bot export', () => {
  const backup = exportData(store, dataDir, fs.mkdtempSync(path.join(os.tmpdir(), 'export-')), appDir)
  fs.renameSync(path.join(backup, DATABASE_FILE), path.join(backup, 'superbot.db'))
  fs.writeFileSync(path.join(backup, 'nengyongbot.db-wal'), 'unrelated log')
  checkBackup(backup, dataDir)
  importData(store, dataDir, backup)
  expect(entriesIn(dataDir)).toMatchObject([{ text: '你好' }])
})

it('refuses an ambiguous pair of live databases before replacing any data', () => {
  const source = exportData(store, dataDir, fs.mkdtempSync(path.join(os.tmpdir(), 'two-databases-')), appDir)
  fs.copyFileSync(path.join(source, DATABASE_FILE), path.join(source, 'nengyongbot.db'))
  expect(() => checkBackup(source, dataDir)).toThrow('app.db')
  expect(store.history('chief')).toHaveLength(1)
})

it('does not replace a reserved import archive even when the folder is empty', () => {
  const now = new Date('2026-11-18T23:05:00+08:00')
  const backup = exportData(store, dataDir, home, appDir, now)
  const kept = dataDir + '.before-import-2026-11-18 2305'
  fs.mkdirSync(kept)
  expect(() => importData(store, dataDir, backup, now)).toThrow(kept)
  expect(fs.readdirSync(kept)).toEqual([])
  expect(entriesIn(dataDir)).toHaveLength(1)
})

it('rechecks a backup replaced with a link to the live data during confirmation', () => {
  const backup = exportData(store, dataDir, home, appDir)
  checkBackup(backup, dataDir)
  fs.renameSync(backup, backup + '.moved')
  fs.symlinkSync(dataDir, backup, 'junction')
  expect(() => importData(store, dataDir, backup)).toThrow('不能导入')
  expect(entriesIn(dataDir)).toHaveLength(1)
})

it('uses the published path even if deleting the old database succeeds but removing its folder fails', () => {
  const inside = path.join(appDir, 'data')
  moveData(store, home, dataDir, inside)
  const remove = fs.rmSync
  vi.spyOn(fs, 'rmSync').mockImplementation((file, options) => {
    if (String(file) === fs.realpathSync.native(inside)) {
      fs.unlinkSync(path.join(inside, DATABASE_FILE))
      throw new Error('EBUSY')
    }
    remove(file, options)
  })
  try {
    const target = moveOutOfApp(home, inside, appDir)
    expect(target).toBe(resolveDataDir(home))
    expect(entriesIn(resolveDataDir(home))).toMatchObject([{ text: '你好' }])
    expect(fs.existsSync(path.join(inside, DATABASE_FILE))).toBe(false)
  } finally {
    vi.restoreAllMocks()
  }
})

function waitingFollowUp() {
  store.syncRoster([{ id: 'chief', name: '总管' }])
  const source = store.append('chief', { kind: 'user', text: '到点核对一次' })
  return {
    id: 'c1',
    kind: 'follow-up',
    status: 'waiting',
    title: '核对',
    request: '到点核对一次',
    condition: { kind: 'time', at: 1 },
    sourceSeq: source.seq,
    from: 'chief',
    to: 'chief',
    createdAt: 1,
    updatedAt: 1,
  } as const
}

it('does not dispatch an already executed follow-up again after restoring an earlier backup', async () => {
  const item = waitingFollowUp()
  store.collaborations.save(item)
  const backup = exportData(store, dataDir, home, appDir)
  const dispatch = vi.fn()
  await createFollowUps(store, vi.fn(), dispatch).checkFollowUps()
  expect(dispatch).toHaveBeenCalledTimes(1)
  store.collaborations.save({ ...item, status: 'done', taskId: 't1', result: '已核对' })
  importData(store, dataDir, backup)
  store = createStore(path.join(dataDir, DATABASE_FILE))
  await createFollowUps(store, vi.fn(), dispatch).checkFollowUps()
  expect(store.collaborations.get(item.id)).toMatchObject({ status: 'pending', isRestored: true })
  store.close()
  expect(dispatch).toHaveBeenCalledTimes(1)
})

it('requires fresh approval only for waiting follow-ups in the imported copy', () => {
  const item = waitingFollowUp()
  const waiting = {
    ...item,
    condition: { kind: 'github-release', repository: 'example/project', tag: 'v1' },
    nextCheckAt: 20,
    problem: 'offline',
  } as const
  const reviewed = { ...item, id: 'c2', status: 'done', taskId: 't1', result: '已核对' } as const
  store.collaborations.save(waiting)
  store.collaborations.save(reviewed)
  const backup = exportData(store, dataDir, home, appDir)
  importData(store, dataDir, backup, new Date(10))
  const imported = createStore(path.join(dataDir, DATABASE_FILE))
  expect(imported.collaborations.get(item.id)).toEqual({
    ...item,
    condition: waiting.condition,
    status: 'pending',
    isRestored: true,
    updatedAt: 10,
  })
  expect(imported.collaborations.get(reviewed.id)).toEqual(reviewed)
  imported.close()
  const original = createStore(path.join(backup, DATABASE_FILE))
  expect(original.collaborations.get(item.id)).toEqual(waiting)
  original.close()
})

it('keeps approved follow-ups waiting when moving the data directory', () => {
  const item = waitingFollowUp()
  store.collaborations.save(item)
  const target = moveTarget(home, dataDir, appDir)
  moveData(store, home, dataDir, target)
  const moved = createStore(path.join(target, DATABASE_FILE))
  expect(moved.collaborations.get(item.id)).toEqual(item)
  moved.close()
})

it('imports a backup from before collaboration records existed', () => {
  const backup = exportData(store, dataDir, home, appDir)
  const previous = new DatabaseSync(path.join(backup, DATABASE_FILE))
  previous.exec('drop table collaborations; pragma user_version = 15')
  previous.close()
  importData(store, dataDir, backup)
  const imported = createStore(path.join(dataDir, DATABASE_FILE))
  expect(imported.history('chief')).toMatchObject([{ text: '你好' }])
  expect(imported.collaborations.list()).toEqual([])
  imported.close()
})
