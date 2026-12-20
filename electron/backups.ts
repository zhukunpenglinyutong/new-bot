import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { type BrowserWindow, dialog, Notification, shell } from 'electron'
import { z } from 'zod'
import type { Store } from '../harness/store'
import {
  BackupPassword,
  type BackupProgress,
  BackupTargetInput,
  type BackupView,
  LOCAL_BACKUP,
  previousBackupFolder,
  type SavedBackupTarget,
} from '../shared/backup'
import type { HarnessEvent, AppBridge } from '../shared/bridge'
import { newId } from '../shared/newId'
import { strings } from '../shared/strings'
import { KeyFile, keyFileOf, matchesDataKey, newDataKey, openKeyFile, PLAIN_CODEC, sealedCodec } from './backupCodec'
import {
  afterRun,
  type BackupSecrets,
  type BackupSettings,
  dueIds,
  openBackupSecrets,
  readBackupSettings,
  type SavedTarget,
  statusOf,
  toNotice,
  writeBackupSettings,
} from './backupSettings'
import {
  type BackupPlace,
  collectFiles,
  type HashCache,
  restoreSnapshot,
  SNAPSHOT,
  snapshotsOf,
  writeSnapshot,
} from './backupSnapshot'
import { type BackupStore, createFolderStore } from './backupStore'
import { checkBackup, importData, isInside } from './dataDir'
import type { Handler } from './handlers'
import { createObjectStore } from './objectStore'
import { createWebdavStore } from './webdavStore'

const BACKUPS_DIR = 'backups'
const KEY_FILE = 'key.json'
const FIRST_CHECK_MS = 2 * 60_000 // after launch, once the app has settled
const CHECK_EVERY_MS = 60 * 60_000
const PROGRESS_EVERY_MS = 250

const Source = z.string().min(1).max(100)
const SnapshotId = z.string().regex(SNAPSHOT)

interface Options {
  home: string
  dataDir: string
  appDir: string // the install folder, which the installer empties on uninstall
  store: Store
  emit: (event: HarnessEvent) => void
  window: () => BrowserWindow | null
  restart: () => void
}

/**
 * The automatic backups: once a day to this computer and to each cloud place, the last BACKUP_KEEP_DAYS days kept, and
 * restoring one of them. Cloud backups are sealed here with a data key that only the backup password opens.
 */
export function createBackups({ home, dataDir, appDir, store, emit, window, restart }: Options) {
  let settings = readBackupSettings(home)
  writeBackupSettings(home, settings) // a first start keeps the id it just gave this computer
  const savedSecrets = openBackupSecrets(home)
  let secrets = savedSecrets.value
  if (
    secrets.dataKey !== null &&
    (!settings.keyFile || !matchesDataKey(settings.keyFile, Buffer.from(secrets.dataKey, 'base64')))
  )
    secrets = { ...secrets, dataKey: null }
  let progress: BackupProgress | null = null
  let running: Promise<void> | null = null
  let isMovingOrRestoring = false
  let progressShownAt = 0
  const hashes: HashCache = new Map()

  const localDir = () => settings.localDir ?? path.join(home, BACKUPS_DIR)
  const isPreviousKey = (keyFile: KeyFile) => settings.previousKeySalts?.includes(keyFile.salt) ?? false
  const save = (next: BackupSettings) => {
    writeBackupSettings(home, next)
    settings = next
  }
  const saveSecrets = (next: BackupSecrets) => {
    savedSecrets.write(next)
    secrets = next
  }

  const view = (): BackupView => ({
    localDir: localDir(),
    local: viewOf(statusOf(settings, LOCAL_BACKUP)),
    targets: settings.targets.map((target) => ({ ...target, status: viewOf(statusOf(settings, target.id)) })),
    hasPassword: secrets.dataKey !== null,
    progress,
  })
  const publish = () => emit({ kind: 'backup', backup: view() })
  const showProgress = (next: BackupProgress, isFinal = false) => {
    progress = next
    if (!isFinal && Date.now() - progressShownAt < PROGRESS_EVERY_MS) return
    progressShownAt = Date.now()
    publish()
  }

  const targetOf = (id: string): SavedTarget => {
    const target = settings.targets.find((item) => item.id === id)
    if (!target) throw new Error(strings().backup.errors.unknownTarget)
    return target
  }
  const placeOf = (id: string): BackupPlace => {
    if (id === LOCAL_BACKUP) return { store: createFolderStore(localDir()), codec: PLAIN_CODEC }
    const target = targetOf(id)
    if (secrets.dataKey === null) throw new Error(strings().backup.errors.noDataKey)
    return {
      store: storeOf(target, secrets.passwords[id] ?? ''),
      codec: sealedCodec(Buffer.from(secrets.dataKey, 'base64')),
    }
  }

  async function backUp(ids: string[]) {
    const percents = Object.fromEntries(ids.map((id) => [id, 0]))
    showProgress({ kind: 'backup', percents }, true)
    let workDir: string | undefined
    try {
      workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'new-bot-backup-'))
      const files = await collectFiles(store, dataDir, workDir, hashes).catch((error) => {
        throw new Error(strings().backup.errors.collectFailed(messageOf(error)))
      })
      const at = Date.now()
      for (const id of ids) {
        let failure: string | null = null
        try {
          const place = placeOf(id)
          if (id !== LOCAL_BACKUP && settings.keyFile) await writeKeyFile(place.store, settings.keyFile)
          await writeSnapshot(place, files, at, { id: settings.computerId, name: os.hostname() }, (percent) => {
            percents[id] = Math.min(percent, 99)
            showProgress({ kind: 'backup', percents: { ...percents } })
          })
        } catch (error) {
          failure = messageOf(error)
        }
        percents[id] = 100
        record(id, failure)
        showProgress({ kind: 'backup', percents: { ...percents } }, true)
      }
    } catch (error) {
      for (const id of ids) if (percents[id] !== 100) record(id, messageOf(error))
    } finally {
      if (workDir) await fs.promises.rm(workDir, { recursive: true, force: true }).catch(cleanupFailed)
      progress = null
      publish()
      notice()
    }
  }

  const record = (id: string, failure: string | null) =>
    save({
      ...settings,
      statuses: { ...settings.statuses, [id]: afterRun(statusOf(settings, id), Date.now(), failure) },
    })

  /** Backs up `ids` unless a backup, move or restore is running; a backup already running is waited for instead. */
  function run(ids: string[]): Promise<void> {
    if (running) return running
    if (isMovingOrRestoring || ids.length === 0) return Promise.resolve()
    running = backUp(ids).finally(() => {
      running = null
    })
    return running
  }

  function notice() {
    const now = Date.now()
    const ids = toNotice(settings, now).filter(
      (id) => id === LOCAL_BACKUP || settings.targets.some((target) => target.id === id),
    )
    if (ids.length === 0 || !Notification.isSupported()) return
    const names = ids.map((id) =>
      id === LOCAL_BACKUP ? strings().backup.page.local : strings().backup.providers[targetOf(id).provider].name,
    )
    const shown = new Notification({
      title: strings().backup.notice.title,
      body: strings().backup.notice.body(strings().backup.page.names(names)),
    })
    shown.on('click', () => {
      const current = window()
      if (current?.isMinimized()) current.restore()
      current?.show()
      current?.focus()
      emit({ kind: 'open-settings', page: 'data' })
    })
    shown.show()
    save({
      ...settings,
      statuses: Object.fromEntries(
        Object.entries(settings.statuses).map(([id, status]) => [
          id,
          ids.includes(id) ? { ...status, noticedAt: now } : status,
        ]),
      ),
    })
  }

  async function saveTarget(input: BackupTargetInput, password: string | null): Promise<SavedBackupTarget> {
    const existing = input.id === null ? null : targetOf(input.id)
    const secret = input.secret || (existing ? (secrets.passwords[existing.id] ?? '') : '')
    if (!secret) throw new Error(strings().backup.errors.noSecret)
    savedSecrets.ensureWritable()
    const target: SavedTarget = {
      id: existing?.id ?? newId('backup-'),
      provider: input.provider,
      connection: input.connection,
      isPaused: existing?.isPaused ?? false,
    }
    const store = storeOf(target, secret)
    const theirs = await readKeyFile(store, settings.keyFile)
    if (!existing && !theirs) await checkPreviousFolder(target, secret)
    await store.check()
    let { dataKey } = secrets
    let { keyFile } = settings
    if (dataKey === null || keyFile === null) {
      const known = theirs && keyFile && isPreviousKey(theirs) ? keyFile : (theirs ?? keyFile)
      if (password === null) return { kind: 'needs-password', isNew: known === null }
      const opened = known
        ? { dataKey: await openKeyFile(known, password), keyFile: known }
        : await newDataKey(password)
      dataKey = opened.dataKey.toString('base64')
      keyFile = opened.keyFile
    }
    await writeKeyFile(store, keyFile)
    saveSecrets({ dataKey, passwords: { ...secrets.passwords, [target.id]: secret } })
    const targets = existing
      ? settings.targets.map((item) => (item.id === target.id ? target : item))
      : [...settings.targets, target]
    const statuses = existing
      ? { ...settings.statuses, [target.id]: { ...statusOf(settings, target.id), failure: null } }
      : settings.statuses
    save({ ...settings, keyFile, targets, statuses })
    publish()
    void run([target.id])
    return { kind: 'saved', backup: view() }
  }

  async function moveLocalDir(): Promise<string | null> {
    const words = strings().backup
    const options = {
      title: words.dialogs.movePick,
      buttonLabel: words.dialogs.movePickButton,
      properties: ['openDirectory' as const, 'createDirectory' as const],
    }
    const parent = window()
    const picked = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    const chosen = picked.canceled ? undefined : picked.filePaths[0]
    if (!chosen) return null
    if (running || isMovingOrRestoring) throw new Error(words.errors.busy)
    const previous = localDir()
    const parentDir = fs.realpathSync.native(chosen)
    const source = fs.lstatSync(previous, { throwIfNoEntry: false })
    if (source && !source.isDirectory()) throw new Error(words.errors.unreadable)
    const current = source ? fs.realpathSync.native(previous) : previous
    const inside = (folder: string) => isInside(parentDir, folder) || isInside(folder, current)
    if (inside(fs.realpathSync.native(dataDir))) throw new Error(words.errors.insideData)
    if (inside(fs.realpathSync.native(appDir))) throw new Error(words.errors.insideApp)
    if (isInside(parentDir, current) || isInside(fs.realpathSync.native(home), current))
      throw new Error(words.errors.insideBackups)
    const target = path.join(chosen, words.folderName)
    const destination = path.join(parentDir, words.folderName)
    if (fs.lstatSync(destination, { throwIfNoEntry: false })) throw new Error(words.errors.folderExists(target))
    isMovingOrRestoring = true
    let staging: string | undefined
    try {
      staging = await fs.promises.mkdtemp(path.join(parentDir, '.moving-'))
      const copied = source ? await copyLocalBackups(current, staging) : []
      if (fs.lstatSync(destination, { throwIfNoEntry: false }) || fs.realpathSync.native(chosen) !== parentDir)
        throw new Error(words.errors.folderExists(target))
      fs.renameSync(staging, destination)
      staging = undefined
      save({ ...settings, localDir: target })
      if (copied.length) await removeCopiedBackups(current, copied).catch(cleanupFailed)
    } catch (error) {
      if (staging) await fs.promises.rm(staging, { recursive: true, force: true }).catch(cleanupFailed)
      throw new Error(words.errors.moveFailed(messageOf(error)))
    } finally {
      isMovingOrRestoring = false
    }
    publish()
    return target
  }

  async function writeKeyFile(store: BackupStore, keyFile: KeyFile) {
    const theirs = await readKeyFile(store, keyFile)
    // A different computer may have changed the password. Only replace a version this computer explicitly superseded.
    if (theirs && (theirs.salt === keyFile.salt || !isPreviousKey(theirs))) return
    await store.write(KEY_FILE, Buffer.from(JSON.stringify(keyFile, null, 2)))
  }

  async function changePassword(current: string, next: string) {
    if (!settings.keyFile || secrets.dataKey === null) throw new Error(strings().backup.errors.noDataKey)
    const dataKey = await openKeyFile(settings.keyFile, current)
    const keyFile = await keyFileOf(dataKey, next)
    const previousKeySalts = [...(settings.previousKeySalts ?? []), settings.keyFile.salt]
    save({ ...settings, keyFile, previousKeySalts })
    for (const target of settings.targets) {
      try {
        await writeKeyFile(placeOf(target.id).store, keyFile)
      } catch {
        // a place that cannot be reached now gets the new key file with its next backup
      }
    }
    publish()
  }

  async function restore(source: string, id: string) {
    if (running || isMovingOrRestoring) throw new Error(strings().backup.errors.busy)
    const place = placeOf(source)
    isMovingOrRestoring = true
    let staging: string | undefined
    try {
      staging = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'new-bot-restore-'))
      showProgress({ kind: 'restore', step: 'download', percent: 0 }, true)
      await restoreSnapshot(place, id, staging, (percent) =>
        showProgress({ kind: 'restore', step: 'download', percent }),
      )
      checkBackup(staging, dataDir)
      showProgress({ kind: 'restore', step: 'replace', percent: 100 }, true)
    } catch (error) {
      if (staging) await fs.promises.rm(staging, { recursive: true, force: true }).catch(cleanupFailed)
      isMovingOrRestoring = false
      progress = null
      publish()
      throw error
    }
    try {
      importData(store, dataDir, staging)
    } catch (error) {
      dialog.showErrorBox(strings().backup.dialogs.restoreFailed, messageOf(error))
    } finally {
      try {
        fs.rmSync(staging, { recursive: true, force: true })
      } catch (error) {
        cleanupFailed(error)
      }
      restart() // the store is closed either way; the next start opens whichever data is in place
    }
  }

  const handlers = {
    getBackup: () => view(),
    runBackup: () =>
      run([LOCAL_BACKUP, ...settings.targets.filter((target) => !target.isPaused).map((target) => target.id)]),
    openBackupDir: async () => {
      await fs.promises.mkdir(localDir(), { recursive: true })
      const error = await shell.openPath(localDir())
      if (error) throw new Error(strings().backup.errors.cannotOpen(error))
    },
    moveBackupDir: () => moveLocalDir(),
    saveBackupTarget: (input, password) =>
      saveTarget(BackupTargetInput.parse(input), password === null ? null : BackupPassword.parse(password)),
    removeBackupTarget: (id) => {
      const target = targetOf(Source.parse(id))
      saveSecrets({
        ...secrets,
        passwords: Object.fromEntries(Object.entries(secrets.passwords).filter(([key]) => key !== target.id)),
      })
      save({
        ...settings,
        targets: settings.targets.filter((item) => item.id !== target.id),
        statuses: Object.fromEntries(Object.entries(settings.statuses).filter(([key]) => key !== target.id)),
      })
      publish()
      return view()
    },
    pauseBackupTarget: (id, isPaused) => {
      const target = targetOf(Source.parse(id))
      const paused = z.boolean().parse(isPaused)
      save({
        ...settings,
        targets: settings.targets.map((item) => (item.id === target.id ? { ...item, isPaused: paused } : item)),
      })
      publish()
      return view()
    },
    changeBackupPassword: (current, next) => changePassword(BackupPassword.parse(current), BackupPassword.parse(next)),
    backupSnapshots: (source) => snapshotsOf(placeOf(Source.parse(source)), settings.computerId),
    restoreBackup: (source, id) => restore(Source.parse(source), SnapshotId.parse(id)),
  } satisfies Partial<Record<keyof AppBridge, Handler>>

  return {
    handlers,
    /** Checks a while after launch, then every hour, for places due their backup of the day. */
    start() {
      const check = () => void run(dueIds(settings, Date.now()))
      setTimeout(check, FIRST_CHECK_MS)
      setInterval(check, CHECK_EVERY_MS)
    },
  }
}

const viewOf = ({ lastAt, failure }: ReturnType<typeof statusOf>) => ({ lastAt, failure })

const cleanupFailed = (error: unknown) => console.error('could not remove the temporary backup directory:', error)

// Only move the files this app owns. A backup folder can also contain unrelated documents.
interface CopiedBackup {
  file: string
  stat: fs.BigIntStats
}

async function copyLocalBackups(source: string, staging: string) {
  const copied: CopiedBackup[] = []
  await fs.promises.cp(source, staging, {
    recursive: true,
    async filter(file) {
      if (file === source) return true
      const [folder, name] = path.relative(source, file).split(path.sep)
      if (folder !== 'blobs' && folder !== 'snapshots') return false
      const stat = await fs.promises.lstat(file, { bigint: true })
      if (!name) {
        if (!stat.isDirectory()) throw new Error(strings().backup.errors.unreadable)
        return true
      }
      const pattern = folder === 'blobs' ? /^[0-9a-f]{64}$/ : SNAPSHOT
      if (!pattern.test(name)) return false
      if (!stat.isFile()) throw new Error(strings().backup.errors.unreadable)
      copied.push({ file, stat })
      return true
    },
  })
  return copied
}

async function removeCopiedBackups(source: string, copied: CopiedBackup[]) {
  for (const { file, stat } of copied) {
    const current = await fs.promises.lstat(file, { bigint: true })
    if (current.dev === stat.dev && current.ino === stat.ino && current.ctimeNs === stat.ctimeNs)
      await fs.promises.unlink(file)
  }
  for (const dir of [path.join(source, 'snapshots'), path.join(source, 'blobs'), source]) {
    try {
      await fs.promises.rmdir(dir)
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && (error.code === 'ENOTEMPTY' || error.code === 'ENOENT')))
        throw error
    }
  }
}

function storeOf(target: Pick<SavedTarget, 'provider' | 'connection'>, secret: string): BackupStore {
  const { connection } = target
  switch (connection.kind) {
    case 'webdav':
      return createWebdavStore(connection, secret)
    case 'object-storage':
      return createObjectStore(target.provider, connection, secret)
    default:
      return connection satisfies never
  }
}

const hasSnapshots = async (store: BackupStore) => (await store.list('snapshots')).some((name) => SNAPSHOT.test(name))

// WebDAV check() creates folders. This probe must stay read-only, even when access to the previous folder is denied.
async function checkPreviousFolder(target: SavedTarget, secret: string) {
  const folder = previousBackupFolder(target.provider, target.connection.folder)
  if (!folder) return
  const previous = storeOf({ provider: target.provider, connection: { ...target.connection, folder } }, secret)
  let hasBackups: boolean
  try {
    hasBackups = (await previous.read(KEY_FILE)) !== null || (await hasSnapshots(previous))
  } catch (error) {
    throw new Error(strings().backup.errors.cannotCheckPrevious(folder, messageOf(error)), { cause: error })
  }
  if (hasBackups) throw new Error(strings().backup.errors.previousFolder(folder))
}

async function readKeyFile(store: BackupStore, expected: KeyFile | null): Promise<KeyFile | null> {
  const text = await store.read(KEY_FILE)
  if (!text) {
    if (await hasSnapshots(store)) throw new Error(strings().backup.errors.missingKey)
    return null
  }
  let keyFile: KeyFile
  try {
    keyFile = KeyFile.parse(JSON.parse(text.toString('utf8')))
  } catch (error) {
    throw new Error(strings().backup.errors.unreadable, { cause: error })
  }
  if (expected && keyFile.keyId !== expected.keyId) throw new Error(strings().backup.errors.otherKey)
  return keyFile
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
