import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { safeStorage } from 'electron'
import type { z } from 'zod'
import { strings } from '../shared/strings'

export function credentialFile<Value>(
  name: string,
  schema: z.ZodType<Value>,
  noKeychain = () => strings().main.accounts.noKeychain,
) {
  function load(file: string) {
    const bytes = encryptedFile(file)
    if (!bytes) return { bytes, value: undefined, isDamaged: false }
    if (!safeStorage.isEncryptionAvailable()) throw new Error(noKeychain())
    const text = safeStorage.decryptString(bytes)
    try {
      return { bytes, value: schema.parse(JSON.parse(text)), isDamaged: false }
    } catch {
      // The keychain opened this file, so a deliberate reconfiguration can keep the malformed original aside.
      return { bytes, value: undefined, isDamaged: true }
    }
  }

  function unreadable(): never {
    throw new Error(strings().main.accounts.cannotRead(name))
  }

  return {
    name,
    read(home: string) {
      const source = load(path.join(home, name))
      if (source.isDamaged) unreadable()
      return source.value
    },
    open(home: string) {
      const file = path.join(home, name)
      let source
      try {
        source = load(file)
      } catch {
        // A later keychain unlock cannot restore the logins missing from this session's in-memory copy.
        return {
          value: undefined,
          credentialIssue: 'unreadable' as const,
          ensureWritable: unreadable,
          write: unreadable,
        }
      }
      let { bytes, isDamaged } = source
      function ensureWritable() {
        if (!safeStorage.isEncryptionAvailable()) throw new Error(noKeychain())
        const current = encryptedFile(file)
        if (current ? !bytes?.equals(current) : bytes !== undefined) unreadable()
      }
      function write(value: Value) {
        ensureWritable()
        try {
          const next = safeStorage.encryptString(JSON.stringify(value))
          replaceEncryptedFile(file, next, isDamaged)
          bytes = next
          isDamaged = false
        } catch {
          throw new Error(strings().main.accounts.cannotSave(name))
        }
      }
      return {
        value: source.value,
        get credentialIssue() {
          return isDamaged ? ('damaged' as const) : undefined
        },
        ensureWritable,
        write,
      }
    },
  }
}

function encryptedFile(file: string): Buffer | undefined {
  try {
    const entry = fs.lstatSync(file, { throwIfNoEntry: false })
    if (!entry) return undefined
    if (entry.isFile()) return fs.readFileSync(file)
  } catch {
    // Report only the name, just like an unreadable symlink or directory.
  }
  throw new Error(strings().main.accounts.cannotRead(path.basename(file)))
}

function replaceEncryptedFile(file: string, next: Buffer, keepOriginal: boolean) {
  const staged = file + '.writing-' + randomUUID()
  try {
    fs.writeFileSync(staged, next, { flag: 'wx', mode: 0o600, flush: true })
    if (keepOriginal) fs.copyFileSync(file, file + '.unreadable-' + randomUUID(), fs.constants.COPYFILE_EXCL)
    fs.renameSync(staged, file)
  } catch (error) {
    fs.rmSync(staged, { force: true })
    throw error
  }
}
