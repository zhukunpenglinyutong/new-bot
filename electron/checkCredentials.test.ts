// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { safeStorage } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { strings } from '../shared/strings'
import { checkCredentials } from './checkCredentials'

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: vi.fn(() => true),
    decryptString: vi.fn((data: Buffer) => {
      const text = data.toString()
      if (!text.startsWith('sealed:')) throw new Error(text)
      return text.slice('sealed:'.length)
    }),
  },
}))

let home: string
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'credentials-'))
})
afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true })
  vi.resetAllMocks()
})

it('migrates a home without saved credentials without opening the keychain', () => {
  checkCredentials(home)
  expect(safeStorage.isEncryptionAvailable).not.toHaveBeenCalled()
  expect(fs.readdirSync(home)).toEqual([])
})

it('validates every encrypted file without changing the saved bytes', () => {
  const saved = {
    'model.bin': { accounts: [], chat: null, searchAccountId: null },
    'mcp-logins.bin': { server: { tokens: { access_token: 'saved', token_type: 'Bearer' } } },
    'backup.bin': { dataKey: null, passwords: { target: 'password' } },
  }
  for (const [file, value] of Object.entries(saved))
    fs.writeFileSync(path.join(home, file), `sealed:${JSON.stringify(value)}`)
  checkCredentials(home)
  expect(safeStorage.decryptString).toHaveBeenCalledTimes(3)
  for (const [file, value] of Object.entries(saved))
    expect(fs.readFileSync(path.join(home, file), 'utf8')).toBe(`sealed:${JSON.stringify(value)}`)
})

it('accepts the single account saved before multiple model accounts were available', () => {
  fs.writeFileSync(path.join(home, 'model.bin'), 'sealed:{"apiKey":"saved"}')
  checkCredentials(home)
})

it.each(['model.bin', 'mcp-logins.bin', 'backup.bin'])('refuses invalid data in %s without overwriting it', (file) => {
  fs.writeFileSync(path.join(home, file), 'sealed:{"bad":"sensitive"}')
  expect(() => checkCredentials(home)).toThrow(new Error(strings().main.migration.credentials(file)))
  expect(fs.readFileSync(path.join(home, file), 'utf8')).toBe('sealed:{"bad":"sensitive"}')
})

it.each(['model.bin', 'mcp-logins.bin', 'backup.bin'])(
  'blocks migration of %s without exposing decryption errors or using an environment key',
  (file) => {
    fs.writeFileSync(path.join(home, file), 'sensitive')
    vi.stubEnv('DEEPSEEK_API_KEY', 'fallback')
    try {
      expect(() => checkCredentials(home)).toThrow(new Error(strings().main.migration.credentials(file)))
      expect(fs.readFileSync(path.join(home, file), 'utf8')).toBe('sensitive')
    } finally {
      vi.unstubAllEnvs()
    }
  },
)

it('stops migration while the keychain is unavailable', () => {
  vi.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(false)
  fs.writeFileSync(path.join(home, 'mcp-logins.bin'), 'sealed:{}')
  expect(() => checkCredentials(home)).toThrow(new Error(strings().main.migration.credentials('mcp-logins.bin')))
  expect(safeStorage.decryptString).not.toHaveBeenCalled()
})
