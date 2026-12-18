// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Delegation } from '../shared/platform/delegation'
import type { DelegationDraft } from '../harness/platformTools'
import { createClient, type PlatformClient } from './platformClient'
import { createFacade } from './platformFacade'
import type { PlatformSaved } from './platformStore'

const UNLICENSED: PlatformSaved = {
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
const LICENSE = 'l'.repeat(64)
const USERS = [{ userId: 'u2', name: '李四', isOnline: true, role: 'user' as const, cards: [] }]

function setup(saved: PlatformSaved) {
  const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => ({
    ok: true,
    status: 200,
    json: async () => ({ users: USERS }),
  }))
  vi.stubGlobal('fetch', fetchMock)
  const client: PlatformClient = createClient({
    serverUrl: () => saved.serverUrl,
    saved: () => saved,
    clientVersion: '1.0.0-test',
  })
  const sent: Delegation = {
    id: 'd1',
    orgId: 'o1',
    fromUserId: 'u1',
    fromUserName: '张三',
    toUserId: 'u2',
    title: '出周报',
    instruction: '整理本周销量',
    attachments: [],
    status: 'pending',
    createdAt: '2026-12-07T02:00:00.000Z',
  }
  const sendDelegation = vi.fn(async (_draft: DelegationDraft) => sent)
  const facade = createFacade({
    client,
    saved: () => saved,
    org: () => null,
    role: () => 'user',
    downloadAttachments: async () => [],
    sendDelegation,
    persistUnreported: () => undefined,
  })
  return { fetchMock, sendDelegation, facade }
}

afterEach(() => vi.unstubAllGlobals())

describe('platform facade', () => {
  it('reads the directory with the license once there is one', async () => {
    const { fetchMock, facade } = setup({ ...UNLICENSED, license: LICENSE })
    expect(await facade.directory()).toEqual({ users: USERS })
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(String(url)).toBe('http://platform.test/v1/directory')
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${LICENSE}`)
  })

  it('answers an empty directory without a license, never asking the platform', async () => {
    const { fetchMock, facade } = setup(UNLICENSED)
    expect(await facade.directory()).toEqual({ users: [] })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('hands a delegation the butler sends to the link, which owns the board update', async () => {
    const { fetchMock, sendDelegation, facade } = setup(UNLICENSED)
    const draft: DelegationDraft = {
      toUserId: 'u2',
      toBotId: null,
      title: '出周报',
      instruction: '整理本周销量',
      deadlineAt: null,
    }
    expect(await facade.sendDelegation(draft)).toMatchObject({ id: 'd1' })
    expect(sendDelegation).toHaveBeenCalledWith(draft)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
