import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { strings } from '../shared/strings'

export const LOCK_FILE = 'app.lock'
export const LEGACY_LOCK_FILE = 'nengyongbot.lock'
export const DATA_LOCK_FILE = '.new-bot.lock'
const DATA_LOCK_ID = 0x4e424c4b
const SIDECARS = ['-journal', '-wal', '-shm']
const SQLITE_BUSY = 5

// Electron's single-instance lock is per profile. Older builds check only the PID file inside the shared home.
export function lockHome(home: string, name = LOCK_FILE): (() => void) | null {
  fs.mkdirSync(home, { recursive: true })
  const file = path.join(home, name)
  const guard = new DatabaseSync(`${file}.db`)
  try {
    guard.exec('begin exclusive')
    if (fs.existsSync(file)) {
      if (isHeldByRunningCopy(file)) {
        guard.close()
        return null
      }
      fs.rmSync(file, { force: true })
    }
    fs.writeFileSync(file, String(process.pid), { flag: 'wx' })
  } catch (error) {
    guard.close()
    if (error instanceof Error && 'errcode' in error && error.errcode === SQLITE_BUSY) return null
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') return null
    throw error
  }
  return () => {
    if (!guard.isOpen) return
    try {
      fs.rmSync(file, { force: true })
    } finally {
      guard.close()
    }
  }
}

function isHeldByRunningCopy(file: string): boolean {
  let text = ''
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false
    throw error
  }
  return isRunning(Number(text))
}

function isRunning(holder: number) {
  if (!Number.isInteger(holder) || holder <= 0) return false
  try {
    process.kill(holder, 0)
    return true
  } catch (error) {
    // EPERM: the process is there, this one may just not signal it
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 'EPERM'
  }
}

// A data folder may be shared by different homes. Windows needs the SQLite handle closed before the folder can move.
export function lockDataDir(data: string): (() => void) | null {
  const file = path.join(fs.realpathSync.native(data), DATA_LOCK_FILE)
  const token = randomUUID()
  try {
    if (!hasDataLock(file)) initializeLock(file)
    const db = new DatabaseSync(file)
    try {
      db.exec('pragma journal_mode = memory; begin immediate')
      const owner = db.prepare('select pid from owner').get()
      if (owner && isRunning(Number(owner.pid))) return null
      db.exec('delete from owner')
      db.prepare('insert into owner values (?, ?)').run(process.pid, token)
      db.exec('commit')
    } finally {
      db.close()
    }
  } catch (error) {
    if (error instanceof Error && 'errcode' in error && error.errcode === SQLITE_BUSY) return null
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') return null
    throw error
  }
  const original = fs.lstatSync(file, { bigint: true })
  let isReleased = false
  return () => {
    if (isReleased) return
    isReleased = true
    if (!fs.existsSync(file)) return
    const current = fs.lstatSync(file, { bigint: true })
    if (!current.isFile() || current.dev !== original.dev || current.ino !== original.ino) return
    if (!hasDataLock(file)) return
    const db = new DatabaseSync(file, { timeout: 1000 })
    try {
      db.exec('pragma journal_mode = memory')
      db.prepare('delete from owner where token = ?').run(token)
    } finally {
      db.close()
    }
  }
}

function initializeLock(file: string) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'data-lock-'))
  const source = path.join(work, DATA_LOCK_FILE)
  try {
    const db = new DatabaseSync(source)
    try {
      db.exec(`pragma application_id = ${DATA_LOCK_ID}; create table owner(pid integer, token text)`)
    } finally {
      db.close()
    }
    fs.copyFileSync(source, file, fs.constants.COPYFILE_EXCL)
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

function hasDataLock(file: string) {
  for (const suffix of SIDECARS)
    if (fs.lstatSync(file + suffix, { throwIfNoEntry: false }))
      throw new Error(strings().main.migration.exists(file + suffix))
  const entry = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!entry) return false
  if (!entry.isFile() || entry.nlink !== 1 || entry.size < 100 || entry.size > 131072)
    throw new Error(strings().main.migration.exists(file))
  // SQLite's application_id occupies bytes 68–71 of its file header. Never open a user's unrelated file as a lock.
  const header = fs.readFileSync(file)
  if (header.toString('latin1', 0, 16) !== 'SQLite format 3\0' || header.readUInt32BE(68) !== DATA_LOCK_ID)
    throw new Error(strings().main.migration.exists(file))
  return true
}

export function dataCopyFilter(root: string) {
  const file = path.join(root, DATA_LOCK_FILE)
  const hasLock = hasDataLock(file)
  return (source: string) => !hasLock || source !== file
}
