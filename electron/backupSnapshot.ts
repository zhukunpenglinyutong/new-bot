import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import type { Store } from '../harness/store'
import { BACKUP_KEEP_DAYS, type BackupSnapshotView } from '../shared/backup'
import { strings } from '../shared/strings'
import { TIMEZONE } from '../shared/timezone'
import type { BackupCodec } from './backupCodec'
import { type BackupStore, ifMissing } from './backupStore'
import { fileHash } from './fileHash'
import { DATABASE_FILE, LEGACY_DATABASE_FILE, LIBRARY_DIR, SKILLS_DIR } from './dataDir'

/** Where one backup goes, and how it is stored there. */
export interface BackupPlace {
  store: BackupStore
  codec: BackupCodec
}

// Other computers read the v1 manifest's path even when their local database file has a different name.
interface DataFile {
  path: string
  file: string
  hash: string
  bytes: number
}

/** The hashes of files read before, by absolute path: unchanged files are not read again. */
export type HashCache = Map<string, { fingerprint: string; hash: string }>

const Hash = z.string().regex(/^[0-9a-f]{64}$/)

// the database, or a file under the library or the skills, with nothing that could step out of the folder restored into
const DataPath = z
  .string()
  .max(1000)
  .refine(
    (value) =>
      (value === LEGACY_DATABASE_FILE || value.startsWith(`${LIBRARY_DIR}/`) || value.startsWith(`${SKILLS_DIR}/`)) &&
      !value.includes('\\') &&
      value.split('/').every((part) => part !== '' && part !== '.' && part !== '..'),
  )

/** The computer a series of backups comes from: each keeps its own days, so two never write over each other's. */
interface BackupComputer {
  id: string
  name: string
}

/** One day's backup of one computer: every file of the data, by content hash. */
const Manifest = z.object({
  version: z.literal(1),
  at: z.number(),
  computer: z.object({ id: z.string(), name: z.string() }),
  files: z.array(z.object({ path: DataPath, hash: Hash, bytes: z.number().int().nonnegative() })),
})
type Manifest = z.infer<typeof Manifest>

/** <YYYY-MM-DD>_<computer id>: one backup a day per computer. */
export const SNAPSHOT = /^(\d{4}-\d{2}-\d{2})_([a-z0-9-]+)$/

/** YYYY-MM-DD of `at` in the app's time zone. */
export const dayOf = (at: number) => new Date(at).toLocaleDateString('en-CA', { timeZone: TIMEZONE })

/**
 * The files a backup of `dataDir` holds, like an export: a consistent copy of the database, made in `workDir` while the
 * app keeps writing, then every file of the library and the skills. Symbolic links are left out.
 */
export async function collectFiles(
  store: Store,
  dataDir: string,
  workDir: string,
  hashes: HashCache,
): Promise<DataFile[]> {
  const database = path.join(workDir, DATABASE_FILE)
  store.backupTo(database)
  const described: DataFile[] = [
    {
      path: LEGACY_DATABASE_FILE,
      file: database,
      hash: await fileHash(database),
      bytes: (await fs.promises.stat(database)).size,
    },
  ]
  for (const folder of [LIBRARY_DIR, SKILLS_DIR]) {
    const entries = await fs.promises
      .readdir(path.join(dataDir, folder), { recursive: true, withFileTypes: true })
      .catch(ifMissing([]))
    for (const entry of entries) {
      if (!entry.isFile()) continue
      const file = path.join(entry.parentPath, entry.name)
      const stat = await fs.promises.stat(file)
      const fingerprint = `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`
      const known = hashes.get(file)
      const hash = known?.fingerprint === fingerprint ? known.hash : await fileHash(file)
      hashes.set(file, { fingerprint, hash })
      described.push({ path: path.relative(dataDir, file).split(path.sep).join('/'), file, hash, bytes: stat.size })
    }
  }
  return described
}

/**
 * Stores `files` as `computer`'s backup of the day of `at` in `place`: only contents it does not hold yet go up, the
 * day's list last, so a backup cut off halfway leaves the days before it whole. Then each computer's days past
 * BACKUP_KEEP_DAYS go, and with them the contents no day still lists.
 */
export async function writeSnapshot(
  place: BackupPlace,
  files: DataFile[],
  at: number,
  computer: BackupComputer,
  onProgress: (percent: number) => void,
) {
  const { store, codec } = place
  const manifest = Manifest.parse({ version: 1, at, computer, files })
  const name = snapshotName(manifest)
  await store.check()
  const stored = new Set(await store.list('blobs'))
  const missing = [...new Map(files.map((file) => [codec.blobName(file.hash), file])).entries()].filter(
    ([name]) => !stored.has(name),
  )
  const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'new-bot-blob-'))
  try {
    for (const [index, [name, file]] of missing.entries()) {
      const encoded = path.join(workDir, name)
      const hash = crypto.createHash('sha256')
      const source = fs.createReadStream(file.file)
      source.on('data', (chunk) => hash.update(chunk))
      await codec.encode(source, encoded)
      if (hash.digest('hex') !== file.hash) throw new Error(strings().backup.errors.fileChanged(file.path))
      await store.upload(`blobs/${name}`, encoded)
      await fs.promises.rm(encoded, { force: true })
      onProgress(Math.round(((index + 1) / (missing.length + 1)) * 100))
    }
  } finally {
    await fs.promises.rm(workDir, { recursive: true, force: true })
  }
  await store.write(`snapshots/${name}`, await codec.seal(Buffer.from(JSON.stringify(manifest))))
  await prune(place, manifest)
}

const snapshotName = (manifest: Manifest) => `${dayOf(manifest.at)}_${manifest.computer.id}`

async function prune(place: BackupPlace, written: Manifest) {
  const { store, codec } = place
  const names = [...new Set(await snapshotNames(store))]
  const byComputer = Map.groupBy(names, (name) => SNAPSHOT.exec(name)?.[2] ?? '')
  const old = new Set([...byComputer.values()].flatMap((days) => days.slice(BACKUP_KEEP_DAYS)))
  const current = snapshotName(written)
  if (!old.size || !names.includes(current) || old.has(current)) return
  // An unreferenced blob may be another computer's unfinished upload. Only expired manifests establish ownership.
  const expired = new Set<string>()
  const needed = new Set<string>()
  for (const name of names) {
    const manifest = await readManifest(place, name).catch(() => null)
    if (!manifest || snapshotName(manifest) !== name) return
    if (name === current && !isDeepStrictEqual(manifest, written)) return
    const blobs = old.has(name) ? expired : needed
    for (const file of manifest.files) blobs.add(codec.blobName(file.hash))
  }
  for (const name of old) await store.remove(`snapshots/${name}`)
  for (const name of expired) if (!needed.has(name)) await store.remove(`blobs/${name}`)
}

/** The backups `place` holds, newest first; `computer` is null on the ones from the computer `thisComputer` names. */
export async function snapshotsOf(place: BackupPlace, thisComputer: string): Promise<BackupSnapshotView[]> {
  const views: BackupSnapshotView[] = []
  for (const name of await snapshotNames(place.store)) {
    const manifest = await readManifest(place, name)
    views.push({
      id: name,
      at: manifest.at,
      bytes: manifest.files.reduce((sum, file) => sum + file.bytes, 0),
      computer: manifest.computer.id === thisComputer ? null : manifest.computer.name,
    })
  }
  return views.sort((one, other) => other.at - one.at)
}

/** Newest day first. */
const snapshotNames = async (store: BackupStore) =>
  (await store.list('snapshots'))
    .filter((name) => SNAPSHOT.test(name))
    .sort()
    .reverse()

/** Writes the data of the backup named `id` into `toDir`, each file checked against its hash. */
export async function restoreSnapshot(
  place: BackupPlace,
  id: string,
  toDir: string,
  onProgress: (percent: number) => void,
) {
  const manifest = await readManifest(place, id)
  const total = manifest.files.reduce((sum, file) => sum + file.bytes, 0) || 1
  let done = 0
  const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'new-bot-blob-'))
  try {
    for (const file of manifest.files) {
      const encoded = path.join(workDir, 'blob')
      const decoded = path.join(workDir, 'decoded')
      const target = path.join(toDir, file.path === LEGACY_DATABASE_FILE ? DATABASE_FILE : file.path)
      await place.store.download(`blobs/${place.codec.blobName(file.hash)}`, encoded)
      await place.codec.decode(encoded, decoded)
      if ((await fileHash(decoded)) !== file.hash) throw new Error(strings().backup.errors.damaged(file.path))
      await fs.promises.mkdir(path.dirname(target), { recursive: true })
      await fs.promises.copyFile(decoded, target, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE)
      done += file.bytes
      onProgress(Math.round((done / total) * 100))
    }
  } finally {
    await fs.promises.rm(workDir, { recursive: true, force: true })
  }
}

async function readManifest({ store, codec }: BackupPlace, name: string): Promise<Manifest> {
  const sealed = await store.read(`snapshots/${name}`)
  if (!sealed) throw new Error(strings().backup.errors.noBackups)
  try {
    return Manifest.parse(JSON.parse((await codec.open(sealed)).toString('utf8')))
  } catch (error) {
    throw new Error(strings().backup.errors.unreadable, { cause: error })
  }
}
