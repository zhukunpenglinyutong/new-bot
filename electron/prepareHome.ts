import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { APP_SLUG } from '../shared/appIdentity'
import { strings } from '../shared/strings'
import { checkDataFile, DATABASE_FILE, LEGACY_DATABASE_FILE, movedDataDir, resolveDataDir } from './dataDir'
import { DATA_LOCK_FILE, LEGACY_LOCK_FILE, lockDataDir, lockHome } from './homeLock'
import { checkPreviousDatabase, migrateHome, migrateDatabase, previousLibrary } from './migrateHome'
import { needsDatabaseUpgrade, hasMarker, exists, isRetiredHome, retireHome } from './upgradeRecord'

interface Homes {
  home: string
  previous: string | null
}

interface Migration {
  choose: (home: string, previous: string) => 'current' | 'previous' | 'cancel'
  onMigration: () => void
}

export function homePaths(): Homes {
  const override = process.env.NEW_BOT_HOME || process.env.NENGYONGBOT_HOME
  if (override) return { home: path.resolve(override), previous: null }
  return { home: path.join(os.homedir(), '.' + APP_SLUG), previous: path.join(os.homedir(), '.nengyongbot') }
}

export async function prepareHome({ home, previous }: Homes, migration: Migration) {
  if (!previous) return openHome(home, migration.onMigration)
  const kept = home + '.before-upgrade'
  const isRetired = isRetiredHome(previous)
  const hasPrevious = !isRetired && hasHome(previous)
  if (!hasPrevious && (exists(home) || !exists(kept))) {
    if (isRetired && !exists(kept) && !exists(databaseIn(home)))
      throw new Error(strings().main.migration.unavailable(home))
    if (!exists(previous) && fs.lstatSync(kept, { throwIfNoEntry: false })?.isDirectory() && exists(databaseIn(home)))
      retireHome(previous)
    return openHome(home, migration.onMigration)
  }
  if (!hasPrevious && !hasMarker(home + '.upgrading')) throw new Error(strings().main.migration.unavailable(kept))
  if (hasHome(home)) {
    const choice = migration.choose(home, previous)
    switch (choice) {
      case 'current':
        return openHome(home, migration.onMigration, previous)
      case 'previous':
        return openHome(previous, migration.onMigration, home)
      case 'cancel':
        return null
      default:
        return choice satisfies never
    }
  }
  const releasePrevious = acquire(hasPrevious ? previous : kept, LEGACY_LOCK_FILE)
  try {
    migration.onMigration()
    await migrateHome(previous, home, kept, releasePrevious)
    return await openHome(home)
  } finally {
    releasePrevious()
  }
}

function databaseIn(home: string) {
  return path.join(movedDataDir(home) ?? path.join(home, 'data'), DATABASE_FILE)
}

async function openHome(home: string, onMigration?: () => void, other?: string) {
  const release = acquire(home)
  const locks = [release]
  const unlock = () => {
    for (const free of locks.toReversed()) free()
  }
  try {
    const moved = movedDataDir(home)
    const data = moved ?? path.join(home, 'data')
    if (other && exists(data)) {
      const otherData = movedDataDir(other) ?? path.join(other, 'data')
      if (exists(otherData) && fs.realpathSync(data) === fs.realpathSync(otherData)) {
        locks.push(acquire(other, LEGACY_LOCK_FILE))
        locks.push(acquire(other))
      }
    }
    const database = path.join(data, DATABASE_FILE)
    const legacy = path.join(data, LEGACY_DATABASE_FILE)
    const hasDatabase = exists(database)
    const hasLegacy = exists(legacy)
    if (!hasLegacy && !hasDatabase) {
      const kept = fs.readdirSync(home).find((name) => name.startsWith('data.before-import-'))
      if (!moved && kept) throw new Error(strings().main.migration.interruptedImport(path.join(home, kept)))
      if (moved || other || hasHome(data) || exists(home + '.before-upgrade'))
        throw new Error(strings().main.migration.unavailable(data))
    }
    if (hasLegacy) locks.push(acquire(home, LEGACY_LOCK_FILE))
    if (hasDatabase) checkDataFile(database)
    else if (hasLegacy) checkDataFile(legacy)
    const releaseData = lockDataDir(resolveDataDir(home, moved))
    if (!releaseData) throw new Error(strings().main.homeInUse.detail(data))
    locks.push(releaseData)
    if (hasDatabase !== exists(database) || hasLegacy !== exists(legacy))
      throw new Error(strings().main.migration.unavailable(data))
    if (hasLegacy) {
      if (needsDatabaseUpgrade(database)) {
        onMigration?.()
        await migrateDatabase(home, data)
      } else await checkPreviousDatabase(data)
    }
    if (hasLegacy || hasDatabase) checkDataFile(database)
    return { home, dataDir: data, previousLibrary: previousLibrary(home), release: unlock }
  } catch (error) {
    unlock()
    throw error
  }
}

function acquire(home: string, name?: string) {
  const release = lockHome(home, name)
  if (!release) throw new Error(strings().main.homeInUse.detail(home))
  return release
}

function hasHome(dir: string) {
  if (!exists(dir)) return false
  return fs
    .readdirSync(dir)
    .some((name) => name !== '.DS_Store' && name !== LEGACY_LOCK_FILE + '.db' && name !== DATA_LOCK_FILE)
}
