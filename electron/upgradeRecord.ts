import fs from 'node:fs'
import path from 'node:path'
import { strings } from '../shared/strings'

const UPGRADE_MARKER = 'new-bot-home-v1'
// Releases 1.0.0–1.0.3 compare the entire file byte for byte, including the space in the old name.
const RETIRED_HOME = UPGRADE_MARKER + '\nOpen New Bot.\n'

// beta.1–8 create an empty database if the old home disappears. A file blocks their mkdir even after a restart.
export function retireHome(previous: string, archive?: () => void) {
  const work = fs.mkdtempSync(previous + '.retiring-')
  const marker = path.join(work, 'marker')
  try {
    fs.writeFileSync(marker, RETIRED_HOME, { flag: 'wx', mode: 0o600, flush: true })
    archive?.()
    // Publish the complete file without replacing anything created in the meantime.
    try {
      fs.linkSync(marker, previous)
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && ['ENOTSUP', 'EPERM', 'ENOSYS'].includes(String(error.code))))
        throw error
      fs.copyFileSync(marker, previous, fs.constants.COPYFILE_EXCL)
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

export function isRetiredHome(previous: string) {
  const entry = fs.lstatSync(previous, { throwIfNoEntry: false })
  if (!entry || entry.isDirectory()) return false
  if (entry.isFile() && entry.size === RETIRED_HOME.length && fs.readFileSync(previous, 'utf8') === RETIRED_HOME)
    return true
  throw new Error(strings().main.migration.unavailable(previous))
}

export function hasMarker(dir: string) {
  const file = path.join(dir, 'migration')
  return (
    fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() &&
    fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() &&
    fs.readFileSync(file, 'utf8') === UPGRADE_MARKER
  )
}

export function writeMarker(dir: string) {
  fs.writeFileSync(path.join(dir, 'migration'), UPGRADE_MARKER, { flag: 'wx' })
}

export const DATABASE_UPGRADE = '.new-bot-upgrade'

export function needsDatabaseUpgrade(database: string) {
  const data = path.dirname(database)
  const record = path.join(data, DATABASE_UPGRADE)
  if (!exists(record)) {
    if (exists(database)) throw new Error(strings().main.migration.exists(database))
    return true
  }
  if (!hasMarker(record)) throw new Error(strings().main.migration.exists(record))
  const pending = exists(path.join(record, path.basename(database)))
  if (pending === exists(database)) throw new Error(strings().main.migration.unavailable(data))
  return pending
}

export const exists = (file: string) => Boolean(fs.lstatSync(file, { throwIfNoEntry: false }))
