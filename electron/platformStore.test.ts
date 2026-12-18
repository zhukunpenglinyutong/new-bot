// @vitest-environment node
import { vi } from 'vitest'

// platformStore 走 safeStorage（只在 Electron 里有）：测试里换成长度戳 + 明文回读的假加密
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(`plain:${text}`),
    decryptString: (buffer: Buffer) => String(buffer).replace(/^plain:/, ''),
  },
}))

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createPlatformStore, type PlatformSaved } from './platformStore'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const SAVED: PlatformSaved = {
  serverUrl: 'http://platform.test',
  exposure: [],
  receivingBotId: null,
  publishingBotId: null,
  routingMode: 'butler',
  autoStart: false,
  adminBotId: null,
  butlerBotId: null,
  butlerDefaultsVersion: 0,
  usageReport: false,
  delivered: [],
  unreported: [],
  cursor: 0,
  admission: { kind: 'none' },
}

/** A home holding platform.bin with the given contents, as the fake encryption writes it. */
function homeWith(contents: Record<string, unknown>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'platform-store-'))
  dirs.push(dir)
  fs.writeFileSync(path.join(dir, 'platform.bin'), `plain:${JSON.stringify(contents)}`)
  return dir
}

const savedContents = (dir: string) =>
  JSON.parse(fs.readFileSync(path.join(dir, 'platform.bin'), 'utf8').slice('plain:'.length))

describe('platformStore', () => {
  it('reads a routing mode of main, saved before the butler took the arrivals, as butler, and saves it as butler', () => {
    const dir = homeWith({ ...SAVED, routingMode: 'main' })
    const store = createPlatformStore(dir)
    expect(store.view()?.routingMode).toBe('butler')
    store.write({ ...SAVED, serverUrl: 'http://platform.test/2' })
    expect(savedContents(dir).routingMode).toBe('butler')
  })

  it('defaults the routing mode to the butler on a file saved before the setting existed', () => {
    const { routingMode: _routingMode, ...older } = SAVED
    void _routingMode
    expect(createPlatformStore(homeWith(older)).view()?.routingMode).toBe('butler')
  })

  it('keeps a routing mode that is still current', () => {
    expect(createPlatformStore(homeWith({ ...SAVED, routingMode: 'direct' })).view()?.routingMode).toBe('direct')
  })
})
