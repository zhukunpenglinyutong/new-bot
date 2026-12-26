// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { dialog } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createStore } from '../harness/store'
import { type BackupTargetInput, LOCAL_BACKUP } from '../shared/backup'
import { strings } from '../shared/strings'
import { createBackups } from './backups'
import { createFolderStore } from './backupStore'
import { DATABASE_FILE, LIBRARY_DIR } from './dataDir'
import { createShutdown } from './shutdown'

// the cloud is a folder per WebDAV folder name; a folder named broken cannot be reached
const cloud = vi.hoisted(() => ({ root: '' }))
vi.mock('./webdavStore', () => ({
  createWebdavStore: (connection: { folder: string }) => {
    const store = createFolderStore(path.join(cloud.root, connection.folder))
    if (connection.folder !== 'broken') return store
    return { ...store, check: () => Promise.reject(new Error('连不上 dav.example.com')) }
  },
}))
vi.mock('./objectStore', () => ({
  createObjectStore: (_provider: string, connection: { folder: string }) =>
    createFolderStore(path.join(cloud.root, connection.folder)),
}))
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(`sealed:${text}`),
    decryptString: (data: Buffer) => data.toString().replace(/^sealed:/, ''),
  },
  dialog: { showErrorBox: vi.fn(), showOpenDialog: vi.fn() },
  Notification: { isSupported: () => false },
  shell: { openPath: vi.fn(async () => '') },
}))

const PASSWORD = 'correct horse battery'
const target = (folder: string) => ({
  id: null,
  provider: 'jianguoyun' as const,
  connection: { kind: 'webdav' as const, url: 'https://dav.jianguoyun.com/dav/', username: 'me@example.com', folder },
  secret: 'app-password',
})

/** One computer: its home, its data with a chat and a note, and the backups made from them. */
function computer(note: string, stopTasks: () => Promise<boolean> | undefined = () => undefined) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'))
  fs.mkdirSync(path.join(home, 'app'))
  const dataDir = path.join(home, 'data')
  fs.mkdirSync(path.join(dataDir, LIBRARY_DIR), { recursive: true })
  const store = createStore(path.join(dataDir, DATABASE_FILE))
  store.append('chief', { kind: 'user', text: note })
  fs.writeFileSync(path.join(dataDir, LIBRARY_DIR, 'note.md'), note)
  const restart = vi.fn()
  const reopen = () =>
    createBackups({
      home,
      dataDir,
      appDir: path.join(home, 'app'),
      store,
      emit: () => {},
      window: () => null,
      changeData: createShutdown({ closeAccess: () => {}, stopTasks, restart }).changeData,
    })
  return { home, dataDir, store, restart, reopen, handlers: reopen().handlers }
}

beforeEach(() => {
  cloud.root = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-'))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

it('backs up to this computer and says when', async () => {
  const { home, handlers } = computer('第一台电脑')
  await handlers.runBackup()
  expect(handlers.getBackup().local.lastAt).not.toBeNull()
  expect(fs.readdirSync(path.join(home, 'backups', 'snapshots'))).toHaveLength(1)
})

it('reports a failed backup and allows retry when the temporary directory cannot be created', async () => {
  const { handlers, store } = computer('第一台电脑')
  vi.spyOn(fs.promises, 'mkdtemp').mockRejectedValueOnce(new Error('ENOSPC'))
  await handlers.runBackup()
  expect(handlers.getBackup().progress).toBeNull()
  expect(handlers.getBackup().local.failure?.message).toContain('ENOSPC')
  await handlers.runBackup()
  expect(handlers.getBackup().local.failure).toBeNull()
  expect(await handlers.backupSnapshots(LOCAL_BACKUP)).toHaveLength(1)
  store.close()
})

it('leaves a completed backup usable even when its temporary directory cannot be removed', async () => {
  const { handlers, store } = computer('第一台电脑')
  const remove = fs.promises.rm
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(fs.promises, 'rm').mockImplementation(async (dir, options) => {
    await remove(dir, options)
    if (path.basename(String(dir)).startsWith('new-bot-backup-')) throw new Error('EBUSY')
  })
  await handlers.runBackup()
  expect(log).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: 'EBUSY' }))
  expect(handlers.getBackup().progress).toBeNull()
  expect(handlers.getBackup().local.failure).toBeNull()
  expect(await handlers.backupSnapshots(LOCAL_BACKUP)).toHaveLength(1)
  store.close()
})

it('asks for a new backup password before the first cloud place, then backs up there sealed', async () => {
  const { handlers } = computer('第一台电脑的周报')
  expect(await handlers.saveBackupTarget(target('NewBot'), null)).toEqual({ kind: 'needs-password', isNew: true })
  expect(await handlers.saveBackupTarget(target('NewBot'), PASSWORD)).toMatchObject({ kind: 'saved' })
  await handlers.runBackup()
  const [placed] = handlers.getBackup().targets
  expect(placed?.status.lastAt).not.toBeNull()
  const stored = fs
    .readdirSync(path.join(cloud.root, 'NewBot'), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => fs.readFileSync(path.join(entry.parentPath, entry.name), 'latin1'))
  expect(stored.join('')).not.toContain('周报')
})

it.each([
  ['jianguoyun', 'new-bot', 'NengyongBot'],
  ['ugreen', 'home/new-bot', 'home/NengyongBot'],
  ['aliyun', 'new-bot', 'nengyongbot'],
] as const)(
  'finds the previous %s default before creating a folder or key on a new computer',
  async (provider, folder, previous) => {
    const input = (name: string): BackupTargetInput =>
      provider === 'aliyun'
        ? {
            ...target(name),
            provider,
            connection: {
              kind: 'object-storage',
              region: 'cn-hangzhou',
              bucket: 'test-bucket',
              accessKeyId: 'test',
              folder: name,
            },
          }
        : { ...target(name), provider }
    const first = computer('旧电脑')
    await first.handlers.saveBackupTarget(input(previous), PASSWORD)
    await first.handlers.runBackup()
    const second = computer('新电脑')
    await expect(second.handlers.saveBackupTarget(input(folder), null)).rejects.toThrow(previous)
    await expect(second.handlers.saveBackupTarget(input(folder), PASSWORD)).rejects.toThrow(previous)
    expect(fs.existsSync(path.join(cloud.root, folder))).toBe(false)
    expect(second.handlers.getBackup().hasPassword).toBe(false)
    expect(await second.handlers.saveBackupTarget(input(previous), null)).toEqual({
      kind: 'needs-password',
      isNew: false,
    })
    await second.handlers.saveBackupTarget(input(previous), PASSWORD)
    await second.handlers.runBackup()
    expect(await second.handlers.backupSnapshots(second.handlers.getBackup().targets[0]?.id ?? '')).toHaveLength(2)
    first.store.close()
    second.store.close()
  },
)

it('allows a new default and never redirects existing or explicitly chosen locations', async () => {
  const current = computer('新版')
  expect(await current.handlers.saveBackupTarget(target('new-bot'), null)).toEqual({
    kind: 'needs-password',
    isNew: true,
  })
  await current.handlers.saveBackupTarget(target('new-bot'), PASSWORD)
  await current.handlers.runBackup()
  const previous = computer('旧版')
  await previous.handlers.saveBackupTarget(target('NengyongBot'), 'different password')
  await previous.handlers.runBackup()
  const [saved] = current.handlers.getBackup().targets
  await expect(current.handlers.saveBackupTarget({ ...target('new-bot'), id: saved.id }, null)).resolves.toMatchObject({
    kind: 'saved',
  })
  await current.handlers.runBackup()
  const fresh = computer('新安装')
  expect(await fresh.handlers.saveBackupTarget(target('new-bot'), null)).toEqual({
    kind: 'needs-password',
    isNew: false,
  })
  expect(await fresh.handlers.saveBackupTarget(target('my-backup'), null)).toEqual({
    kind: 'needs-password',
    isNew: true,
  })
  current.store.close()
  previous.store.close()
  fresh.store.close()
})

it('reports a blocked lookup without writing to either default location', async () => {
  const { handlers, store } = computer('新电脑')
  const read = fs.promises.readFile
  vi.spyOn(fs.promises, 'readFile').mockImplementation(async (file, options) => {
    if (String(file) === path.join(cloud.root, 'NengyongBot', 'key.json')) throw new Error('没有权限')
    return read(file, options)
  })
  await expect(handlers.saveBackupTarget(target('new-bot'), null)).rejects.toThrow(/NengyongBot.*没有权限/)
  expect(fs.readdirSync(cloud.root)).toEqual([])
  store.close()
})

it('keeps cloud storage untouched if local credentials changed after loading', async () => {
  const { handlers, home, store } = computer('新电脑')
  const file = path.join(home, 'backup.bin')
  fs.writeFileSync(file, 'changed elsewhere')
  await expect(handlers.saveBackupTarget(target('new-bot'), PASSWORD)).rejects.toThrow('backup.bin')
  expect(fs.readdirSync(cloud.root)).toEqual([])
  expect(fs.readFileSync(file, 'utf8')).toBe('changed elsewhere')
  store.close()
})

it('does not initialize a new key if the old key is missing but snapshots remain', async () => {
  const { handlers, store } = computer('新电脑')
  const previous = path.join(cloud.root, 'NengyongBot')
  fs.mkdirSync(path.join(previous, 'snapshots'), { recursive: true })
  fs.writeFileSync(path.join(previous, 'snapshots', '2026-12-12_old'), 'snapshot')
  await expect(handlers.saveBackupTarget(target('new-bot'), null)).rejects.toThrow('NengyongBot')
  await expect(handlers.saveBackupTarget(target('NengyongBot'), PASSWORD)).rejects.toThrow('key.json')
  expect(fs.existsSync(path.join(previous, 'key.json'))).toBe(false)
  store.close()
})

it('rejects a different cloud key even if the local keychain copy is gone', async () => {
  const first = computer('第一台')
  const other = computer('第二台')
  await first.handlers.saveBackupTarget(target('First'), PASSWORD)
  await other.handlers.saveBackupTarget(target('Second'), 'another password')
  await Promise.all([first.handlers.runBackup(), other.handlers.runBackup()])
  fs.unlinkSync(path.join(first.home, 'backup.bin'))
  const { handlers } = first.reopen()
  await expect(handlers.saveBackupTarget(target('Second'), 'another password')).rejects.toThrow('另一个备份密码')
  expect(handlers.getBackup().hasPassword).toBe(false)
  first.store.close()
  other.store.close()
})

it('requires the original password before backing up with credentials restored from another computer', async () => {
  const first = computer('第一台')
  const other = computer('第二台')
  await first.handlers.saveBackupTarget(target('First'), PASSWORD)
  await other.handlers.saveBackupTarget(target('Second'), 'another password')
  await Promise.all([first.handlers.runBackup(), other.handlers.runBackup()])
  fs.copyFileSync(path.join(other.home, 'backup.bin'), path.join(first.home, 'backup.bin'))
  const { handlers } = first.reopen()
  expect(handlers.getBackup().hasPassword).toBe(false)
  await handlers.runBackup()
  const [saved] = handlers.getBackup().targets
  expect(saved.status.failure?.message).toContain('没有备份密码')
  await expect(handlers.changeBackupPassword(PASSWORD, 'changed password')).rejects.toThrow('没有备份密码')
  const input = { ...target('First'), id: saved.id }
  expect(await handlers.saveBackupTarget(input, null)).toEqual({ kind: 'needs-password', isNew: false })
  await handlers.saveBackupTarget(input, PASSWORD)
  await handlers.runBackup()
  expect(handlers.getBackup().targets[0]?.status.failure).toBeNull()
  expect(await handlers.backupSnapshots(saved.id)).toHaveLength(1)
  first.store.close()
  other.store.close()
})

it('never replaces a different cloud key during backup or password changes', async () => {
  const first = computer('第一台')
  const other = computer('第二台')
  await first.handlers.saveBackupTarget(target('First'), PASSWORD)
  await other.handlers.saveBackupTarget(target('Second'), 'another password')
  await Promise.all([first.handlers.runBackup(), other.handlers.runBackup()])
  const key = path.join(cloud.root, 'First', 'key.json')
  const replacement = fs.readFileSync(path.join(cloud.root, 'Second', 'key.json'))
  fs.writeFileSync(key, replacement)
  await first.handlers.runBackup()
  expect(first.handlers.getBackup().targets[0]?.status.failure?.message).toContain('另一个备份密码')
  await first.handlers.changeBackupPassword(PASSWORD, 'changed password')
  expect(fs.readFileSync(key)).toEqual(replacement)
  first.store.close()
  other.store.close()
})

it('restores on another computer the backups the first one made, once it has their password', async () => {
  const first = computer('第一台电脑的周报')
  await first.handlers.saveBackupTarget(target('NewBot'), PASSWORD)
  await first.handlers.runBackup()

  const second = computer('第二台电脑')
  expect(await second.handlers.saveBackupTarget(target('NewBot'), null)).toEqual({
    kind: 'needs-password',
    isNew: false,
  })
  await expect(second.handlers.saveBackupTarget(target('NewBot'), 'not the password')).rejects.toThrow('备份密码不对')
  await second.handlers.saveBackupTarget(target('NewBot'), PASSWORD)
  // connecting backs the second computer up there at once: next to the first one's day, not over it
  await second.handlers.runBackup()
  const [placed] = second.handlers.getBackup().targets
  const snapshots = await second.handlers.backupSnapshots(placed?.id ?? '')
  const fromFirst = snapshots.find((snapshot) => snapshot.computer !== null)
  expect(snapshots).toHaveLength(2)
  await second.handlers.restoreBackup(placed?.id ?? '', fromFirst?.id ?? '')
  expect(second.restart).toHaveBeenCalled()
  expect(fs.readFileSync(path.join(second.dataDir, LIBRARY_DIR, 'note.md'), 'utf8')).toBe('第一台电脑的周报')
})

it('restores the day picked from this computer, keeping the current data beside it', async () => {
  const { dataDir, restart, handlers } = computer('备份时的周报')
  await handlers.runBackup()
  fs.writeFileSync(path.join(dataDir, LIBRARY_DIR, 'note.md'), '之后改坏了')
  const [snapshot] = await handlers.backupSnapshots(LOCAL_BACKUP)
  await handlers.restoreBackup(LOCAL_BACKUP, snapshot?.id ?? '')
  expect(restart).toHaveBeenCalled()
  expect(fs.readFileSync(path.join(dataDir, LIBRARY_DIR, 'note.md'), 'utf8')).toBe('备份时的周报')
  expect(fs.readdirSync(path.dirname(dataDir)).some((name) => name.startsWith('data.before-import-'))).toBe(true)
})

it('lets the old command finish saving before replacing the library', async () => {
  const stopped = Promise.withResolvers<boolean>()
  const stopTasks = vi.fn(() => stopped.promise)
  const { dataDir, handlers, restart } = computer('备份时的记录', stopTasks)
  await handlers.runBackup()
  const [snapshot] = await handlers.backupSnapshots(LOCAL_BACKUP)
  const restoring = handlers.restoreBackup(LOCAL_BACKUP, snapshot.id)
  await vi.waitFor(() => expect(stopTasks).toHaveBeenCalledOnce())
  expect(restart).not.toHaveBeenCalled()
  const note = path.join(dataDir, LIBRARY_DIR, 'note.md')
  fs.writeFileSync(note, '旧任务收尾')
  stopped.resolve(true)
  await restoring
  expect(fs.readFileSync(note, 'utf8')).toBe('备份时的记录')
  expect(restart).toHaveBeenCalledOnce()
})

it('leaves the original library in place if a command cannot be confirmed stopped', async () => {
  const { dataDir, handlers, restart } = computer('备份时的记录', async () => false)
  await handlers.runBackup()
  const [snapshot] = await handlers.backupSnapshots(LOCAL_BACKUP)
  const note = path.join(dataDir, LIBRARY_DIR, 'note.md')
  fs.writeFileSync(note, '当前记录')
  await handlers.restoreBackup(LOCAL_BACKUP, snapshot.id)
  expect(fs.readFileSync(note, 'utf8')).toBe('当前记录')
  expect(dialog.showErrorBox).toHaveBeenCalledWith(expect.any(String), strings().harness.tasks.stopFailed)
  expect(restart).toHaveBeenCalledOnce()
})

it.each([false, true])(
  'restarts once if cleanup fails after closing the database (import blocked: %s)',
  async (isBlocked) => {
    const { dataDir, store, restart, handlers } = computer('备份时')
    await handlers.runBackup()
    const [snapshot] = await handlers.backupSnapshots(LOCAL_BACKUP)
    store.append('chief', { kind: 'user', text: '备份之后' })
    if (isBlocked)
      vi.spyOn(fs, 'mkdtempSync').mockImplementationOnce(() => {
        throw new Error('ENOSPC')
      })
    const remove = fs.rmSync
    const cleanup = vi.spyOn(fs, 'rmSync').mockImplementationOnce((dir, options) => {
      remove(dir, options)
      throw new Error('EBUSY')
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await handlers.restoreBackup(LOCAL_BACKUP, snapshot.id)
    expect(cleanup).toHaveBeenCalledOnce()
    expect(restart).toHaveBeenCalledTimes(1)
    if (isBlocked)
      expect(dialog.showErrorBox).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('ENOSPC'))
    else expect(dialog.showErrorBox).not.toHaveBeenCalled()
    const reopened = createStore(path.join(dataDir, DATABASE_FILE))
    expect(reopened.history('chief').at(-1)).toMatchObject({ text: isBlocked ? '备份之后' : '备份时' })
    reopened.close()
  },
)

it('allows a retry if the restore directory cannot be created', async () => {
  const { store, restart, handlers } = computer('备份时')
  await handlers.runBackup()
  const [snapshot] = await handlers.backupSnapshots(LOCAL_BACKUP)
  vi.spyOn(fs.promises, 'mkdtemp').mockRejectedValueOnce(new Error('ENOSPC'))
  await expect(handlers.restoreBackup(LOCAL_BACKUP, snapshot.id)).rejects.toThrow('ENOSPC')
  expect(restart).not.toHaveBeenCalled()
  expect(store.history('chief')).toMatchObject([{ text: '备份时' }])
  await handlers.restoreBackup(LOCAL_BACKUP, snapshot.id)
  expect(restart).toHaveBeenCalledTimes(1)
})

it('keeps the restore error and allows retry when cleaning up a failed download also fails', async () => {
  const { store, restart, handlers } = computer('备份时')
  const remove = fs.promises.rm
  vi.spyOn(fs.promises, 'rm').mockImplementationOnce(async (dir, options) => {
    await remove(dir, options)
    throw new Error('EBUSY')
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await expect(handlers.restoreBackup(LOCAL_BACKUP, '2026-12-02_missing')).rejects.toThrow('还没有备份')
  expect(restart).not.toHaveBeenCalled()
  expect(handlers.getBackup().progress).toBeNull()
  expect(store.history('chief')).toMatchObject([{ text: '备份时' }])
  await handlers.runBackup()
  expect(await handlers.backupSnapshots(LOCAL_BACKUP)).toHaveLength(1)
  store.close()
})

it('says why a cloud place failed, while this computer still backs up', async () => {
  const { handlers } = computer('周报')
  await handlers.saveBackupTarget(target('NewBot'), PASSWORD)
  await expect(handlers.saveBackupTarget(target('broken'), null)).rejects.toThrow('连不上')
  await handlers.runBackup()
  expect(handlers.getBackup().local.failure).toBeNull()
})

it('turns away a cloud folder whose backups were sealed with another password', async () => {
  const first = computer('第一台')
  await first.handlers.saveBackupTarget(target('First'), PASSWORD)
  const second = computer('第二台')
  await second.handlers.saveBackupTarget(target('Second'), 'another password')
  await expect(second.handlers.saveBackupTarget(target('First'), null)).rejects.toThrow('另一个备份密码')
})

it('changes the backup password without making earlier backups unreadable', async () => {
  const first = computer('改密码前的周报')
  await first.handlers.saveBackupTarget(target('NewBot'), PASSWORD)
  await first.handlers.runBackup()
  await expect(first.handlers.changeBackupPassword('wrong password', 'new password 123')).rejects.toThrow(
    '备份密码不对',
  )
  await first.handlers.changeBackupPassword(PASSWORD, 'new password 123')

  const second = computer('第二台')
  await expect(second.handlers.saveBackupTarget(target('NewBot'), PASSWORD)).rejects.toThrow('备份密码不对')
  await second.handlers.saveBackupTarget(target('NewBot'), 'new password 123')
  const [placed] = second.handlers.getBackup().targets
  expect(await second.handlers.backupSnapshots(placed?.id ?? '')).toMatchObject([{ computer: expect.any(String) }])
})

it('keeps the new cloud password when a second computer backs up with its older copy of the same data key', async () => {
  const first = computer('第一台')
  const other = computer('第二台')
  await first.handlers.saveBackupTarget(target('Shared'), PASSWORD)
  await first.handlers.runBackup()
  await other.handlers.saveBackupTarget(target('Shared'), PASSWORD)
  await other.handlers.runBackup()
  await first.handlers.changeBackupPassword(PASSWORD, 'changed password')
  const file = path.join(cloud.root, 'Shared', 'key.json')
  const changed = fs.readFileSync(file)
  await other.handlers.runBackup()
  expect(fs.readFileSync(file)).toEqual(changed)
  expect(other.handlers.getBackup().targets[0]?.status.failure).toBeNull()
  first.store.close()
  other.store.close()
})

it('retries consecutive offline password changes on the next backup after a restart', async () => {
  const first = computer('第一台')
  await first.handlers.saveBackupTarget(target('Remote'), PASSWORD)
  await first.handlers.runBackup()
  const unavailable = vi.spyOn(fs.promises, 'readFile').mockRejectedValue(new Error('offline'))
  await first.handlers.changeBackupPassword(PASSWORD, 'second password')
  await first.handlers.changeBackupPassword('second password', 'third password')
  unavailable.mockRestore()
  await first.reopen().handlers.runBackup()
  const other = computer('第二台')
  await other.handlers.saveBackupTarget(target('Remote'), 'third password')
  await other.handlers.runBackup()
  expect(await other.handlers.backupSnapshots(other.handlers.getBackup().targets[0].id)).toHaveLength(2)
  first.store.close()
  other.store.close()
})

it('uses the latest offline password when reconnecting after the local keychain copy was lost', async () => {
  const first = computer('第一台')
  await first.handlers.saveBackupTarget(target('Remote'), PASSWORD)
  await first.handlers.runBackup()
  const unavailable = vi.spyOn(fs.promises, 'readFile').mockRejectedValue(new Error('offline'))
  await first.handlers.changeBackupPassword(PASSWORD, 'second password')
  unavailable.mockRestore()
  fs.unlinkSync(path.join(first.home, 'backup.bin'))
  const { handlers } = first.reopen()
  const input = { ...target('Remote'), id: handlers.getBackup().targets[0].id }
  await handlers.saveBackupTarget(input, 'second password')
  await handlers.runBackup()
  expect(await handlers.backupSnapshots(input.id)).toHaveLength(1)
  first.store.close()
})

function chooseFolder(parent: string) {
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [parent] })
  return path.join(parent, strings().backup.folderName)
}

it('keeps using an existing backup folder whose name contains the old space', async () => {
  const first = computer('旧版备份')
  await first.handlers.runBackup()
  const previous = path.join(cloud.root, 'New Bot 自动备份')
  fs.renameSync(first.handlers.getBackup().localDir, previous)
  const file = path.join(first.home, 'backup.json')
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...settings, localDir: previous }))
  const { handlers } = first.reopen()
  expect(handlers.getBackup().localDir).toBe(previous)
  expect(await handlers.backupSnapshots(LOCAL_BACKUP)).toHaveLength(1)
  first.store.close()
})

it('moves local snapshots and leaves unrelated files in the old folder', async () => {
  const first = computer('备份')
  const { handlers } = first
  await handlers.runBackup()
  const previous = handlers.getBackup().localDir
  fs.writeFileSync(path.join(previous, 'notes.txt'), 'keep')
  const target = chooseFolder(cloud.root)
  expect(await handlers.moveBackupDir()).toBe(target)
  expect(fs.readdirSync(previous)).toEqual(['notes.txt'])
  expect(fs.readFileSync(path.join(previous, 'notes.txt'), 'utf8')).toBe('keep')
  expect(fs.existsSync(path.join(target, 'notes.txt'))).toBe(false)
  expect(first.reopen().handlers.getBackup().localDir).toBe(target)
  expect(await handlers.backupSnapshots(LOCAL_BACKUP)).toHaveLength(1)
  first.store.close()
})

it('never removes a conflicting destination or starts another operation during a move', async () => {
  const { handlers, store } = computer('备份')
  await handlers.runBackup()
  const previous = handlers.getBackup().localDir
  const target = chooseFolder(cloud.root)
  const copy = fs.promises.cp
  vi.spyOn(fs.promises, 'cp').mockImplementationOnce(async (source, staging, options) => {
    fs.mkdirSync(target, { recursive: true })
    fs.writeFileSync(path.join(target, 'notes.txt'), 'keep')
    await expect(handlers.restoreBackup(LOCAL_BACKUP, '2026-12-02_missing')).rejects.toThrow(
      strings().backup.errors.busy,
    )
    chooseFolder(cloud.root)
    await expect(handlers.moveBackupDir()).rejects.toThrow(strings().backup.errors.busy)
    return copy(source, staging, options)
  })
  await expect(handlers.moveBackupDir()).rejects.toThrow('已有同名的文件夹')
  expect(fs.readdirSync(cloud.root)).toEqual([path.basename(target)])
  expect(fs.readFileSync(path.join(target, 'notes.txt'), 'utf8')).toBe('keep')
  expect(handlers.getBackup().localDir).toBe(previous)
  expect(await handlers.backupSnapshots(LOCAL_BACKUP)).toHaveLength(1)
  store.close()
})

it('does not lose the settings or previous snapshots when saving the new folder fails', async () => {
  const { home, handlers, store } = computer('备份')
  await handlers.runBackup()
  const file = path.join(home, 'backup.json')
  const before = fs.readFileSync(file)
  const previous = handlers.getBackup().localDir
  chooseFolder(cloud.root)
  const write = fs.writeFileSync
  vi.spyOn(fs, 'writeFileSync').mockImplementationOnce((file, _text, options) => {
    write(file, '', options)
    throw new Error('ENOSPC')
  })
  await expect(handlers.moveBackupDir()).rejects.toThrow('ENOSPC')
  expect(handlers.getBackup().localDir).toBe(previous)
  expect(fs.readFileSync(file)).toEqual(before)
  expect(await handlers.backupSnapshots(LOCAL_BACKUP)).toHaveLength(1)
  store.close()
})

it('refuses a link into the data folder and a wrongly configured home as backup source', async () => {
  const first = computer('备份')
  const link = path.join(first.home, 'linked')
  fs.symlinkSync(first.dataDir, link, 'junction')
  chooseFolder(link)
  await expect(first.handlers.moveBackupDir()).rejects.toThrow('数据目录')
  const file = path.join(first.home, 'backup.json')
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...settings, localDir: first.home }))
  chooseFolder(cloud.root)
  await expect(first.reopen().handlers.moveBackupDir()).rejects.toThrow()
  expect(fs.existsSync(path.join(first.dataDir, DATABASE_FILE))).toBe(true)
  expect(fs.readdirSync(cloud.root)).toEqual([])
  first.store.close()
})

it('keeps the new backup location active even when cleanup of the original fails', async () => {
  const first = computer('备份')
  await first.handlers.runBackup()
  const target = chooseFolder(cloud.root)
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(fs.promises, 'unlink').mockRejectedValueOnce(new Error('EBUSY'))
  expect(await first.handlers.moveBackupDir()).toBe(target)
  expect(log).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: 'EBUSY' }))
  expect(first.reopen().handlers.getBackup().localDir).toBe(target)
  expect(await first.handlers.backupSnapshots(LOCAL_BACKUP)).toHaveLength(1)
  first.store.close()
})
