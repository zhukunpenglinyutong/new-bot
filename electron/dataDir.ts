import fs from 'node:fs'
import path from 'node:path'
import { requireApprovalForImportedFollowUps } from '../harness/collaborationStore'
import { checkDatabase, type Store } from '../harness/store'
import { APP_NAME, PREVIOUS_NAMES } from '../shared/appIdentity'
import { strings } from '../shared/strings'
import { needsDatabaseUpgrade, exists } from './upgradeRecord'
import { dataCopyFilter } from './homeLock'
import { TIMEZONE } from '../shared/timezone'

export const DATABASE_FILE = 'app.db'
export const LEGACY_DATABASE_FILE = 'nengyongbot.db'
export const LIBRARY_DIR = 'library'
export const SKILLS_DIR = 'skills' // one folder per bot, one per skill in it: harness/skills.ts
export const DATA_DIR_FILE = 'data-dir.txt'
const DATABASE_SIDECARS = ['-wal', '-shm', '-journal']
const INSTALL_NAMES = [APP_NAME, ...PREVIOUS_NAMES]

/** The data dir (database + library): `data/` under the home, unless the user moved it elsewhere. */
export function resolveDataDir(home: string, moved = movedDataDir(home)): string {
  if (moved === null) {
    const dataDir = path.join(home, 'data')
    fs.mkdirSync(dataDir, { recursive: true })
    return dataDir
  }
  // never create a moved dir that is gone: an empty start would look like lost data
  if (!fs.existsSync(moved)) {
    const file = path.join(home, DATA_DIR_FILE)
    throw new Error(strings().main.data.missing(moved, file))
  }
  return moved
}

export function movedDataDir(home: string): string | null {
  const file = path.join(home, DATA_DIR_FILE)
  if (!fs.lstatSync(file, { throwIfNoEntry: false })) return null
  const dir = fs.readFileSync(file, 'utf8').trim()
  if (!path.isAbsolute(dir)) throw new Error(strings().main.data.notAbsolute(file))
  return dir
}

/** Throws a readable reason unless the data dir can move into `parent`; returns where it would go. */
export function moveTarget(parent: string, dataDir: string, appDir: string): string {
  const target = path.join(parent, strings().main.data.folderName)
  if (insideFolder(parent, dataDir)) throw new Error(strings().main.data.moveInside)
  if (insideFolder(parent, appDir)) throw new Error(strings().main.data.insideApp)
  if (exists(target)) throw new Error(strings().main.data.folderExists(target))
  return target
}

function insideFolder(folder: string, parent: string) {
  return isInside(folder, parent) || isInside(fs.realpathSync.native(folder), fs.realpathSync.native(parent))
}

/**
 * Moves the data dir to `target` (check it with `moveTarget` first) and has the next start open it there.
 * Closes the store: the app has to restart afterwards, whether this succeeds or throws.
 */
export function moveData(store: Store, home: string, dataDir: string, target: string) {
  store.close()
  relocateData(home, dataDir, target)
  removeAfterMove(dataDir)
}

// Once the new pointer is live, an incomplete cleanup must never send startup back to the old database.
function removeAfterMove(dir: string) {
  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch (error) {
    console.error(error)
  }
}

function relocateData(home: string, dataDir: string, target: string) {
  if (insideFolder(path.dirname(target), dataDir) || insideFolder(home, dataDir))
    throw new Error(strings().main.data.moveInside)
  const work = fs.mkdtempSync(path.join(home, '.moving-'))
  const pointer = path.join(work, DATA_DIR_FILE)
  try {
    fs.writeFileSync(pointer, target, { flag: 'wx', flush: true })
    copyData(target, strings().main.data.folderExists, (staging) => {
      fs.cpSync(dataDir, staging, { recursive: true, verbatimSymlinks: true, filter: dataCopyFilter(dataDir) })
    })
    fs.renameSync(pointer, path.join(home, DATA_DIR_FILE))
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(strings().main.data.moveFailed(reason))
  } finally {
    removeAfterMove(work)
  }
}

/** The whole folder an installer or uninstaller can replace, including the previous NSIS installation on upgrade. */
export function installationDir(exe: string): string {
  const current = path.dirname(exe)
  const parent = path.dirname(current)
  const bundle = path.dirname(parent)
  if (bundle.endsWith('.app') && current === path.join(bundle, 'Contents', 'MacOS')) return bundle
  // NSIS can append the new product name to the registered directory at each rename.
  const folderIndex = INSTALL_NAMES.indexOf(path.basename(current))
  const executableIndex = INSTALL_NAMES.findIndex((name) => path.basename(exe) === name + '.exe')
  if (executableIndex < 0 || executableIndex > folderIndex) return current
  let installation = current
  for (const name of INSTALL_NAMES.slice(folderIndex + 1)) {
    const outer = path.dirname(installation)
    if (path.basename(outer) !== name) continue
    if (
      windowsInstallFiles(name).some((file) =>
        fs.lstatSync(path.join(outer, file), { throwIfNoEntry: false })?.isFile(),
      )
    )
      installation = outer
  }
  return installation
}

const windowsInstallFiles = (name: string) => [name + '.exe', 'Uninstall ' + name + '.exe']

/**
 * Uninstalling deletes the app folder with whatever the user put in it: a data dir in there moves next to the folder.
 * Returns where it went, or null when it is not in there.
 */
export function moveOutOfApp(home: string, dataDir: string, appDir: string): string | null {
  const source = fs.realpathSync.native(dataDir)
  const installation = fs.realpathSync.native(appDir)
  const internal = isInside(dataDir, appDir)
  if (!internal && !isInside(source, installation)) return null
  if (
    isInside(installation, source) ||
    isInside(appDir, dataDir) ||
    (installation.endsWith('.app') && isInside(path.join(installation, 'Contents', 'MacOS'), source)) ||
    INSTALL_NAMES.flatMap(windowsInstallFiles).some((file) => exists(path.join(source, file)))
  )
    throw new Error(strings().main.data.insideApp)
  const target = moveTarget(path.dirname(appDir), source, appDir)
  checkDataFile(path.join(source, DATABASE_FILE))
  relocateData(home, source, target)
  // A link may refer to a folder the user owns elsewhere. Leave the original and the link intact.
  if (internal && source === path.join(installation, path.relative(appDir, dataDir))) removeAfterMove(source)
  return target
}

/** A full copy into a new dated folder under `parent`; returns its path. */
export function exportData(store: Store, from: string, parent: string, appDir: string, now = new Date()): string {
  const target = path.join(parent, strings().main.data.backupName(stamp(now)))
  if (insideFolder(parent, from)) throw new Error(strings().main.data.exportInside)
  if (insideFolder(parent, appDir)) throw new Error(strings().main.data.insideApp)
  try {
    copyData(target, strings().main.data.backupExists, (staging) => {
      store.backupTo(path.join(staging, DATABASE_FILE))
      for (const folder of [LIBRARY_DIR, SKILLS_DIR]) {
        const source = path.join(from, folder)
        if (fs.existsSync(source)) fs.cpSync(source, path.join(staging, folder), { recursive: true })
      }
    })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(strings().main.data.copyFailed(reason))
  }
  return target
}

/** Throws a readable reason unless `source` is a backup that can replace the data in `dataDir`. */
export function checkBackup(source: string, dataDir: string) {
  if (insideFolder(source, dataDir) || insideFolder(dataDir, source)) throw new Error(strings().main.data.importInUse)
  checkDatabase(databaseIn(source))
}

export function checkDataFile(file: string) {
  checkFileType(file)
  checkDatabase(file)
}

function checkFileType(file: string) {
  for (const suffix of ['', ...DATABASE_SIDECARS]) {
    const entry = fs.lstatSync(file + suffix, { throwIfNoEntry: false })
    if (entry && !entry.isFile()) throw new Error(strings().harness.store.notDataFile(path.basename(file) + suffix))
  }
}

function databaseIn(dir: string) {
  if (exists(path.join(dir, LEGACY_DATABASE_FILE))) needsDatabaseUpgrade(path.join(dir, DATABASE_FILE))
  for (const name of [DATABASE_FILE, LEGACY_DATABASE_FILE, 'superbot.db']) {
    const file = path.join(dir, name)
    if (!exists(file)) continue
    checkFileType(file)
    return file
  }
  throw new Error(strings().main.data.noData(DATABASE_FILE))
}

/**
 * Replaces the data dir with a copy of `source` (check it with `checkBackup` first) and returns where the current
 * data was kept. Closes the store: the app has to restart afterwards, whether this succeeds or throws.
 */
export function importData(store: Store, dataDir: string, source: string, now = new Date()): string {
  store.close()
  const kept = `${dataDir}.before-import-${stamp(now)}`
  const staging = fs.mkdtempSync(`${dataDir}.import-`)
  let movedCurrent = false
  try {
    checkBackup(source, dataDir)
    if (exists(kept)) throw new Error(strings().main.data.folderExists(kept))
    fs.cpSync(source, staging, { recursive: true, filter: dataCopyFilter(source) })
    renameLegacyDatabase(staging)
    checkBackup(staging, dataDir)
    requireApprovalForImportedFollowUps(path.join(staging, DATABASE_FILE), now.getTime())
    fs.renameSync(dataDir, kept)
    movedCurrent = true
    fs.renameSync(staging, dataDir)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    let message = strings().main.data.importFailed(reason)
    if (movedCurrent) {
      try {
        fs.renameSync(kept, dataDir)
      } catch (rollbackError) {
        const failure = rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
        message = strings().main.data.importRollbackFailed(kept, failure)
      }
    }
    try {
      fs.rmSync(staging, { recursive: true, force: true })
    } catch (cleanupError) {
      throw new Error(message, { cause: cleanupError })
    }
    throw new Error(message, { cause: error })
  }
  return kept
}

export function renameLegacyDatabase(staging: string) {
  const source = databaseIn(staging)
  const target = path.join(staging, DATABASE_FILE)
  if (source === target) return
  // SQLite would replay a stray log into the renamed database. Only its own sidecars may accompany it.
  for (const suffix of DATABASE_SIDECARS) {
    fs.rmSync(target + suffix, { force: true })
    if (fs.existsSync(source + suffix)) fs.renameSync(source + suffix, target + suffix)
  }
  fs.renameSync(source, target)
}

function copyData(target: string, occupied: (target: string) => string, copy: (staging: string) => void) {
  const parent = fs.realpathSync.native(path.dirname(target))
  const destination = path.join(parent, path.basename(target))
  if (exists(destination)) throw new Error(occupied(target))
  const staging = fs.mkdtempSync(path.join(parent, '.new-bot-copy-'))
  try {
    copy(staging)
    checkDatabase(path.join(staging, DATABASE_FILE))
    if (exists(destination) || fs.realpathSync.native(path.dirname(target)) !== parent)
      throw new Error(occupied(target))
    fs.renameSync(staging, destination)
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true })
    throw error
  }
}

/** Whether `child` is `parent` or anywhere under it. */
export const isInside = (child: string, parent: string) => {
  const relative = path.relative(path.resolve(parent), path.resolve(child))
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

/** App time as `2026-11-18 2305`: sortable, and without the colons Finder cannot show in a name. */
const stamp = (date: Date) => date.toLocaleString('sv-SE', { timeZone: TIMEZONE }).slice(0, 16).replace(':', '')
