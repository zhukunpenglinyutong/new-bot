// @vitest-environment node
import { vi } from 'vitest'

// platformStore 走 safeStorage（只在 Electron 里有）：测试里换成长度戳 + 明文回读的假加密。
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(`plain:${text}`),
    decryptString: (buffer: Buffer) => String(buffer).replace(/^plain:/, ''),
  },
  app: { getVersion: () => '1.0.0-test' },
}))

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createPlatformLink } from './platformLink'
import { createPlatformStore } from './platformStore'
import type { PlatformDelegateHooks } from './platformEvents'
import type { Delegation } from '../shared/platform/delegation'
import type { HarnessEvent } from '../shared/bridge'

// 对接真实平台服务（默认 http://localhost:8787）的集成测试：服务不可达时整组跳过，
// 带许可的用例另需 PLATFORM_TEST_LICENSE（部署首启的管理员许可，见 docs/platform/部署.md）。

const BASE = process.env.PLATFORM_TEST_URL ?? 'http://localhost:8787'
const reachable = await fetch(`${BASE}/healthz`, { method: 'HEAD' })
  .then((r) => r.ok)
  .catch(() => false)
const licensed = reachable && Boolean(process.env.PLATFORM_TEST_LICENSE)

const workspace = { write: (): string => '' } satisfies Pick<import('../harness/workspace').Workspace, 'write'>

describe('platformLink install', () => {
  it('installs in one step: the only view it pushes is the one it returns, with the butler taking the defaults', () => {
    const home3 = fs.mkdtempSync(path.join(os.tmpdir(), 'platform-link3-'))
    const events: HarnessEvent[] = []
    const link3 = createPlatformLink({
      store: createPlatformStore(home3),
      workspace,
      clientVersion: '1.0.0-test',
      emit: (event) => events.push(event),
      delegate: () => null,
      cardInputOf: () => null,
      usageRows: () => [],
      onDelegationResult: () => undefined,
    })
    const view = link3.install('platform-butler')
    const pushed = events.flatMap((event) => (event.kind === 'platform' ? [event.view] : []))
    expect(pushed).toEqual([view])
    expect(view.exposure).toEqual([
      { localBotId: 'platform-butler', bio: expect.any(String), isDefaultReceiving: true },
    ])
    expect(view).toMatchObject({
      isInstalled: true,
      receivingBotId: 'platform-butler',
      publishingBotId: 'platform-butler',
      routingMode: 'butler',
      autoStart: false,
    })
    fs.rmSync(home3, { recursive: true, force: true })
  })
})

describe.skipIf(!reachable)('platformLink without a license', () => {
  it('does not connect without a license', async () => {
    const home2 = fs.mkdtempSync(path.join(os.tmpdir(), 'platform-link2-'))
    const store2 = createPlatformStore(home2)
    store2.write({
      serverUrl: BASE,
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
    })
    const link2 = createPlatformLink({
      store: store2,
      workspace,
      clientVersion: '1.0.0-test',
      emit: () => undefined,
      delegate: () => null,
      cardInputOf: () => null,
      usageRows: () => [],
      onDelegationResult: () => undefined,
    })
    await link2.connect()
    expect(link2.view().connection.kind).toBe('off') // 没许可：没连
    fs.rmSync(home2, { recursive: true, force: true })
  })
})

describe.skipIf(!licensed)('platformLink against a live platform', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'platform-link-'))
  const store = createPlatformStore(home)
  const adminLicense = process.env.PLATFORM_TEST_LICENSE ?? ''
  let link: ReturnType<typeof createPlatformLink>
  const delegate: PlatformDelegateHooks = {
    receiveAssigned: async (delegation: Delegation) => {
      void delegation
    },
    delegationChanged: async () => undefined,
    receiveReworked: async () => undefined,
    confirmationAnswered: () => undefined,
    relayedAway: () => undefined,
    reconcile: async () => undefined,
    rejectDelegation: async () => undefined,
    abortDelegation: async () => undefined,
  }

  beforeAll(() => {
    store.write({
      serverUrl: BASE,
      license: adminLicense,
      userId: '',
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
    })
    link = createPlatformLink({
      store,
      workspace,
      clientVersion: '1.0.0-test',
      emit: () => undefined,
      delegate: () => delegate,
      cardInputOf: () => null,
      usageRows: () => [],
      onDelegationResult: () => undefined,
    })
  })

  afterAll(() => {
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('reads the session and org settings through the stored license', async () => {
    await link.refreshMe()
    const view = link.view()
    expect(view.isInstalled).toBe(true)
    expect(view.me).not.toBeNull()
    expect(view.org?.admitMode).toBe('approval')
  })

  it('pulls the directory and the board', async () => {
    const directory = await link.getDirectory()
    expect(Array.isArray(directory.users)).toBe(true)
    const board = await link.getBoard()
    expect(Array.isArray(board.sent)).toBe(true)
    expect(Array.isArray(board.received)).toBe(true)
  })

  it('reconciles cards without throwing when offline entries exist', async () => {
    await expect(link.reconcile()).resolves.toBeUndefined()
  })
})
