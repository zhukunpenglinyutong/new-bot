import fs from 'node:fs'
import path from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { relocateMcpConfig } from '../harness/mcp'
import { strings } from '../shared/strings'
import { fileHash } from './fileHash'
import { relocateBackupSettings } from './backupSettings'
import { checkCredentials } from './checkCredentials'
import {
  DATA_DIR_FILE,
  checkDataFile,
  DATABASE_FILE,
  isInside,
  LEGACY_DATABASE_FILE,
  LIBRARY_DIR,
  movedDataDir,
  renameLegacyDatabase,
} from './dataDir'
import {
  hasMarker,
  writeMarker,
  DATABASE_UPGRADE,
  needsDatabaseUpgrade,
  exists,
  isRetiredHome,
  retireHome,
} from './upgradeRecord'
import { dataCopyFilter, LEGACY_LOCK_FILE, LOCK_FILE, lockDataDir } from './homeLock'

const PREVIOUS_LIBRARY = 'previous-library.txt'
const FINGERPRINT = 'previous.sha256'

export async function migrateHome(previous: string, home: string, kept: string, releasePrevious: () => void) {
  const work = home + '.upgrading'
  const staging = path.join(work, 'home')
  if (exists(kept)) {
    if ((exists(previous) && !isRetiredHome(previous)) || !hasMarker(work) || !fs.lstatSync(staging).isDirectory())
      throw new Error(strings().main.migration.exists(kept))
    checkCredentials(staging)
    const dir = movedDataDir(staging) ?? path.join(home, 'data')
    if (isInside(dir, home)) {
      const data = path.join(staging, path.relative(home, dir))
      if (!isInside(fs.realpathSync.native(data), fs.realpathSync.native(staging)))
        throw new Error(strings().main.migration.unavailable(data))
      verify(path.join(data, DATABASE_FILE))
    } else verify(sourceDatabase(dir))
    if (!exists(previous)) retireHome(previous)
    fs.renameSync(staging, home)
    finish(work)
    return
  }
  if (exists(work)) {
    if (!hasMarker(work)) throw new Error(strings().main.migration.exists(work))
    await fs.promises.rm(staging, { recursive: true, force: true })
  } else {
    fs.mkdirSync(work, { mode: 0o700 })
    writeMarker(work)
  }
  await stageHome(previous, home, staging)
  if (exists(home)) {
    if (!fs.lstatSync(home).isDirectory()) throw new Error(strings().main.migration.exists(home))
    fs.rmSync(path.join(home, '.DS_Store'), { force: true })
    fs.rmdirSync(home)
  }
  retireHome(previous, () => {
    // Windows cannot move a directory while SQLite has its lock open.
    releasePrevious()
    fs.renameSync(previous, kept)
  })
  fs.renameSync(staging, home)
  finish(work)
}

function finish(work: string) {
  fs.unlinkSync(path.join(work, 'migration'))
  fs.rmdirSync(work)
}

async function stageHome(previous: string, home: string, staging: string) {
  if (!fs.lstatSync(previous).isDirectory()) throw new Error(strings().main.migration.unavailable(previous))
  const moved = movedDataDir(previous)
  const data = moved ?? path.join(previous, 'data')
  checkDataFile(sourceDatabase(data))
  const internal = isInside(data, previous)
  if (internal !== isInside(fs.realpathSync.native(data), fs.realpathSync.native(previous)))
    throw new Error(strings().main.migration.unavailable(data))
  const release = lockDataDir(data)
  if (!release) throw new Error(strings().main.homeInUse.detail(data))
  try {
    await copyAndVerify(previous, home, staging, data, internal)
  } finally {
    release()
  }
}

function sourceDatabase(data: string) {
  const target = path.join(data, DATABASE_FILE)
  if (!needsDatabaseUpgrade(target)) return target
  const source = path.join(data, LEGACY_DATABASE_FILE)
  if (!exists(source)) throw new Error(strings().main.migration.unavailable(data))
  return source
}

async function copyAndVerify(previous: string, home: string, staging: string, data: string, isInternal: boolean) {
  const source = sourceDatabase(data)
  if (path.basename(source) === DATABASE_FILE && exists(path.join(data, LEGACY_DATABASE_FILE)))
    await checkPreviousDatabase(data)
  checkCredentials(previous)
  await copyHome(previous, staging, data)
  checkCredentials(staging)
  relocateBackupSettings(staging, previous, home)
  relocateMcpConfig(staging, previous, home)
  if (!isInternal) {
    verify(source)
    return
  }
  const relative = path.relative(previous, data)
  const copy = path.join(staging, relative)
  if (!isInside(fs.realpathSync(copy), fs.realpathSync(staging)))
    throw new Error(strings().main.migration.unavailable(data))
  renameLegacyDatabase(copy)
  verify(path.join(copy, DATABASE_FILE))
  if (movedDataDir(staging)) fs.writeFileSync(path.join(staging, DATA_DIR_FILE), path.join(home, relative))
  fs.writeFileSync(path.join(staging, PREVIOUS_LIBRARY), path.join(fs.realpathSync(data), LIBRARY_DIR), { flag: 'wx' })
}

async function copyHome(from: string, to: string, data: string) {
  const locks = [LEGACY_LOCK_FILE, LOCK_FILE]
  const include = dataCopyFilter(data)
  const files: string[] = []
  const links: string[] = []
  await fs.promises.cp(from, to, {
    recursive: true,
    verbatimSymlinks: true,
    preserveTimestamps: true,
    mode: fs.constants.COPYFILE_FICLONE,
    async filter(file) {
      const rel = path.relative(from, file)
      if (!include(file) || locks.some((lock) => rel === lock || rel.startsWith(lock + '.db'))) return false
      const entry = await fs.promises.lstat(file)
      if (rel === DATA_DIR_FILE && !entry.isFile()) throw new Error(strings().main.migration.unavailable(file))
      if (entry.isFile()) files.push(rel)
      if (entry.isSymbolicLink()) links.push(rel)
      return true
    },
  })
  for (const rel of links) {
    const file = path.join(to, rel)
    const target = fs.readlinkSync(file)
    if (!path.isAbsolute(target) || !isInside(target, from)) continue
    const inside = path.join(to, path.relative(from, target))
    const type = fs.statSync(target, { throwIfNoEntry: false })?.isDirectory() ? 'dir' : 'file'
    fs.unlinkSync(file)
    fs.symlinkSync(path.relative(path.dirname(file), inside) || '.', file, type)
  }
  for (const file of files) {
    const [original, copy] = await Promise.all([fileHash(path.join(from, file)), fileHash(path.join(to, file))])
    if (original !== copy) throw new Error(strings().main.migration.fileChanged(file))
  }
}

export async function migrateDatabase(home: string, data: string) {
  checkCredentials(home)
  const source = path.join(data, LEGACY_DATABASE_FILE)
  const target = path.join(data, DATABASE_FILE)
  checkDataFile(source)
  const staging = fs.mkdtempSync(path.join(data, '.migrating-'))
  try {
    const copy = path.join(staging, DATABASE_FILE)
    const db = new DatabaseSync(source, { readOnly: true })
    try {
      await backup(db, copy)
    } finally {
      db.close()
    }
    verify(copy)
    if (['', '-wal', '-shm', '-journal'].some((suffix) => exists(target + suffix)))
      throw new Error(strings().main.migration.exists(target))
    const record = path.join(data, DATABASE_UPGRADE)
    const pending = path.join(record, DATABASE_FILE)
    fs.writeFileSync(path.join(staging, FINGERPRINT), await databaseHash(source), { flag: 'wx' })
    if (exists(record)) {
      if (!needsDatabaseUpgrade(target)) throw new Error(strings().main.migration.exists(target))
      fs.renameSync(path.join(staging, FINGERPRINT), path.join(record, FINGERPRINT))
      fs.renameSync(copy, pending)
    } else {
      writeMarker(staging)
      fs.renameSync(staging, record)
    }
    fs.renameSync(pending, target)
  } finally {
    fs.rmSync(staging, { recursive: true, force: true })
  }
}

export async function checkPreviousDatabase(data: string) {
  const saved = path.join(data, DATABASE_UPGRADE, FINGERPRINT)
  if (!exists(saved)) return
  const source = path.join(data, LEGACY_DATABASE_FILE)
  checkDataFile(source)
  if (fs.readFileSync(saved, 'utf8') !== (await databaseHash(source)))
    throw new Error(strings().main.migration.previousChanged(source))
}

async function databaseHash(file: string) {
  const wal = file + '-wal'
  const hash = await fileHash(file)
  return fs.statSync(wal, { throwIfNoEntry: false })?.size ? hash + '\n' + (await fileHash(wal)) : hash
}

function verify(file: string) {
  checkDataFile(file)
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    if (db.prepare('pragma integrity_check').get()?.integrity_check !== 'ok')
      throw new Error(strings().main.migration.unavailable(file))
  } finally {
    db.close()
  }
}

export function previousLibrary(home: string) {
  const file = path.join(home, PREVIOUS_LIBRARY)
  if (!exists(file)) return undefined
  const dir = fs.readFileSync(file, 'utf8')
  return path.isAbsolute(dir) && path.basename(dir) === LIBRARY_DIR ? dir : undefined
}
