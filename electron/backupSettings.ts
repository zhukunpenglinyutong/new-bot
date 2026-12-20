import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { BackupConnection, BackupProviderId, LOCAL_BACKUP } from '../shared/backup'
import { newId } from '../shared/newId'
import { strings } from '../shared/strings'
import { KeyFile } from './backupCodec'
import { dayOf } from './backupSnapshot'
import { credentialFile } from './credentialFile'
import { isInside } from './dataDir'

const SETTINGS_FILE = 'backup.json'
const RETRY_AFTER_MS = 60 * 60_000
const NOTICE_AFTER_MS = 3 * 86_400_000

const Status = z.object({
  lastAt: z.number().nullable(),
  failure: z.object({ since: z.number(), at: z.number(), message: z.string() }).nullable(),
  noticedAt: z.number().nullable(), // when the user was told this place keeps failing
})
type Status = z.infer<typeof Status>

const Target = z.object({
  id: z.string().min(1),
  provider: BackupProviderId,
  connection: BackupConnection,
  isPaused: z.boolean(),
})
export type SavedTarget = z.infer<typeof Target>

/** What backup.json in the home keeps: nothing secret. */
const Settings = z.object({
  computerId: z.string().regex(/^[a-z0-9-]+$/), // names this computer's series of backups in every place
  localDir: z.string().nullable(), // null: `backups` in the home
  targets: z.array(Target),
  keyFile: KeyFile.nullable(), // the data key under the backup password, as every cloud place keeps it too
  previousKeySalts: z.array(z.string()).optional(), // password changes made here that offline targets may have missed
  statuses: z.record(z.string(), Status), // by LOCAL_BACKUP or target id
})
export type BackupSettings = z.infer<typeof Settings>

/** What backup.bin keeps, sealed with the system keychain: the data key and each cloud place's password or secret key. */
const Secrets = z.object({ dataKey: z.string().nullable(), passwords: z.record(z.string(), z.string()) })
export type BackupSecrets = z.infer<typeof Secrets>
export const backupCredentials = credentialFile('backup.bin', Secrets, () => strings().backup.errors.noKeychain)

const NEVER: Status = { lastAt: null, failure: null, noticedAt: null }
const EMPTY_SECRETS: BackupSecrets = { dataKey: null, passwords: {} }

export const statusOf = (settings: BackupSettings, id: string) => settings.statuses[id] ?? NEVER

export function readBackupSettings(home: string): BackupSettings {
  const file = path.join(home, SETTINGS_FILE)
  const empty: BackupSettings = {
    computerId: newId('pc-'),
    localDir: null,
    targets: [],
    keyFile: null,
    statuses: {},
  }
  if (!fs.existsSync(file)) return empty
  try {
    return Settings.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
  } catch {
    // keep what could not be read for a look, instead of writing over the places it named
    fs.renameSync(file, `${file}.unreadable-${Date.now()}`)
    return empty
  }
}

export function writeBackupSettings(home: string, settings: BackupSettings) {
  const file = path.join(home, SETTINGS_FILE)
  const staging = file + '.writing-' + randomUUID()
  try {
    fs.writeFileSync(staging, JSON.stringify(settings, null, 2), { flag: 'wx', mode: 0o600, flush: true })
    fs.renameSync(staging, file)
  } catch (error) {
    fs.rmSync(staging, { force: true })
    throw error
  }
}

export function relocateBackupSettings(home: string, from: string, to: string) {
  const file = path.join(home, SETTINGS_FILE)
  const failure = new Error(strings().main.migration.backupSettings(SETTINGS_FILE))
  try {
    const entry = fs.lstatSync(file, { throwIfNoEntry: false })
    if (!entry) return
    if (!entry.isFile()) throw failure
    const settings = Settings.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
    const { localDir } = settings
    if (localDir === null) return
    if (!path.isAbsolute(localDir)) throw failure
    if (!isInside(localDir, from)) return
    writeBackupSettings(home, { ...settings, localDir: path.join(to, path.relative(from, localDir)) })
  } catch {
    throw failure
  }
}

export function openBackupSecrets(home: string) {
  const store = backupCredentials.open(home)
  return { ...store, value: store.value ?? EMPTY_SECRETS }
}

/** The places due a backup at `now`: not paused, none yet today, and not tried in the last RETRY_AFTER_MS. */
export function dueIds(settings: BackupSettings, now: number): string[] {
  const ids = [LOCAL_BACKUP, ...settings.targets.filter((target) => !target.isPaused).map((target) => target.id)]
  return ids.filter((id) => {
    const { lastAt, failure } = statusOf(settings, id)
    const isDoneToday = lastAt !== null && dayOf(lastAt) === dayOf(now)
    return !isDoneToday && (failure === null || now - failure.at >= RETRY_AFTER_MS)
  })
}

/** How a place stands after a backup there went through (`failure` null) or not. */
export function afterRun(status: Status, now: number, failure: string | null): Status {
  if (failure === null) return { lastAt: now, failure: null, noticedAt: null }
  return { ...status, failure: { since: status.failure?.since ?? now, at: now, message: failure } }
}

/** The places failing for NOTICE_AFTER_MS that the user has not been told about since they started failing. */
export function toNotice(settings: BackupSettings, now: number): string[] {
  return Object.entries(settings.statuses).flatMap(([id, { failure, noticedAt }]) =>
    failure && now - failure.since >= NOTICE_AFTER_MS && (noticedAt === null || noticedAt < failure.since) ? [id] : [],
  )
}
