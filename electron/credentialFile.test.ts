// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { safeStorage } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { strings } from '../shared/strings'
import { credentialFile } from './credentialFile'
import { createMcpLoginStore } from './mcpLogins'

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: vi.fn(() => true),
    encryptString: vi.fn((text: string) => Buffer.from('sealed:' + text)),
    decryptString: vi.fn((data: Buffer) => {
      const text = data.toString()
      if (!text.startsWith('sealed:')) throw new Error('sensitive')
      return text.slice('sealed:'.length)
    }),
  },
}))

const credentials = credentialFile('test.bin', z.object({ value: z.string() }))
const original = 'sealed:{"value":"before"}'
let home: string
let file: string

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'credentials-'))
  file = path.join(home, credentials.name)
  fs.writeFileSync(file, original)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
  fs.rmSync(home, { recursive: true, force: true })
})

it('keeps MCP logins intact even if the keychain becomes available after startup', () => {
  fs.writeFileSync(path.join(home, 'mcp-logins.bin'), 'sealed:{"server":{"verifier":"saved"}}')
  vi.mocked(safeStorage.isEncryptionAvailable).mockReturnValueOnce(false)
  const store = createMcpLoginStore(home)
  expect(() => store.write({ second: { verifier: 'other' } })).toThrow(
    new Error(strings().main.accounts.cannotRead('mcp-logins.bin')),
  )
  expect(createMcpLoginStore(home).read()).toEqual({ server: { verifier: 'saved' } })
})

it('does not follow a symlink when asked to save after an unreadable login', () => {
  const link = path.join(home, 'mcp-logins.bin')
  fs.symlinkSync(file, link)
  const store = createMcpLoginStore(home)
  expect(() => store.write({})).toThrow('mcp-logins.bin')
  expect(fs.readFileSync(file, 'utf8')).toBe(original)
  expect(fs.lstatSync(link).isSymbolicLink()).toBe(true)
})

it('keeps the previous ciphertext intact when a disk error interrupts a write', () => {
  const store = credentials.open(home)
  const write = fs.writeFileSync
  vi.spyOn(fs, 'writeFileSync').mockImplementationOnce((destination, _bytes, options) => {
    write(destination, 'partial', options)
    throw new Error('ENOSPC')
  })
  expect(() => store.write({ value: 'after' })).toThrow(strings().main.accounts.cannotSave(credentials.name))
  expect(fs.readdirSync(home)).toEqual([credentials.name])
  expect(fs.readFileSync(file, 'utf8')).toBe(original)
  store.write({ value: 'after' })
  expect(credentials.read(home)).toEqual({ value: 'after' })
})

it('does not replace a different file installed since the store was opened', () => {
  const store = credentials.open(home)
  expect(store.credentialIssue).toBeUndefined()
  fs.writeFileSync(file, 'replace')
  expect(() => store.write({ value: 'after' })).toThrow(new Error(strings().main.accounts.cannotRead(credentials.name)))
  expect(fs.readFileSync(file, 'utf8')).toBe('replace')
})

it('allows first configuration without a keychain read and never stores plaintext', () => {
  fs.unlinkSync(file)
  const store = credentials.open(home)
  expect(store.value).toBeUndefined()
  expect(store.credentialIssue).toBeUndefined()
  expect(safeStorage.decryptString).not.toHaveBeenCalled()
  store.write({ value: 'first' })
  store.write({ value: 'last' })
  expect(fs.readFileSync(file, 'utf8')).toBe('sealed:{"value":"last"}')
  if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600)
})

it('does not publish a new file when encryption fails', () => {
  fs.unlinkSync(file)
  vi.mocked(safeStorage.encryptString).mockImplementationOnce(() => {
    throw new Error('sensitive')
  })
  expect(() => credentials.open(home).write({ value: 'secret' })).toThrow(
    strings().main.accounts.cannotSave(credentials.name),
  )
  expect(fs.readdirSync(home)).toEqual([])
})

it('does not silently save a fallback when the keychain cannot decrypt', () => {
  fs.writeFileSync(file, 'unreadable')
  const store = credentials.open(home)
  expect(store.value).toBeUndefined()
  expect(store.credentialIssue).toBe('unreadable')
  expect(store.ensureWritable).toThrow(new Error(strings().main.accounts.cannotRead(credentials.name)))
  expect(() => store.write({ value: 'new' })).toThrow(strings().main.accounts.cannotRead(credentials.name))
  expect(fs.readFileSync(file, 'utf8')).toBe('unreadable')
})

it('refuses to read or replace a directory at the credential path', () => {
  fs.unlinkSync(file)
  fs.mkdirSync(file)
  const store = credentials.open(home)
  expect(store.credentialIssue).toBe('unreadable')
  expect(() => store.write({ value: 'new' })).toThrow(strings().main.accounts.cannotRead(credentials.name))
  expect(fs.statSync(file).isDirectory()).toBe(true)
  expect(safeStorage.decryptString).not.toHaveBeenCalled()
})

it.each(['{', '{"value":42}'])('allows deliberate replacement of malformed decrypted data %s', (text) => {
  fs.writeFileSync(file, 'sealed:' + text)
  const store = credentials.open(home)
  expect(store.credentialIssue).toBe('damaged')
  expect(store.value).toBeUndefined()
  expect(store.ensureWritable).not.toThrow()
  expect(fs.readdirSync(home)).toEqual([credentials.name])
  store.write({ value: 'new' })
  expect(store.credentialIssue).toBeUndefined()
  expect(credentials.read(home)).toEqual({ value: 'new' })
})
