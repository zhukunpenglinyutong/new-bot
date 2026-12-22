import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:https'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { createMobileAccess } from './mobileAccess'
import { MobileFrame } from '../shared/mobile'
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(text),
    decryptString: (data: Buffer) => data.toString(),
  },
}))

const host = '127.0.0.1'
const read = { versions: [1], capability: 'botNames' }
const bot = { id: 'chief', name: 'Chief' }
const port = 44318
const code = '418263'
const onMac = it.runIf(process.platform === 'darwin')
const folders: string[] = []
function home() {
  const folder = mkdtempSync(path.join(tmpdir(), 'nb-mobile-'))
  folders.push(folder)
  return folder
}
function desktop(
  directory = home(),
  listenPort = port,
  recipient = () => ({ label: 'example.org', id: 'a'.repeat(64) }),
) {
  const access = createMobileAccess({
    home: directory,
    recipient,
    host: () => host,
    port: listenPort,
    session: {
      thread: (id) => ({ id, messages: [], tasks: [], questions: [], reply: null }),
      act: () => ({ kind: 'accepted', ref: '1' }),
    },
    bots: () => [bot, { id: 'hidden', name: 'Private' }],
    changed: () => {},
  })
  afterEachClose.push(access.close)
  return access
}
const afterEachClose: (() => void)[] = []
afterEach(() => {
  for (const close of afterEachClose.splice(0)) close()
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})
function post(
  url: string,
  body: unknown,
  token?: string,
  extra: Record<string, string> = {},
  target = { port, ca: certificate },
) {
  return new Promise<unknown>((resolve, reject) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...extra }
    if (token) headers.Authorization = 'Bearer ' + token
    const call = request({ host, ...target, path: url, method: 'POST', headers }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (part: string) => {
        text += part
        if (text.includes('\n\n')) {
          resolve(JSON.parse(text.split('\n')[0].slice(6)))
          call.destroy()
        }
      })
      res.on('end', () => resolve(JSON.parse(text)))
    })
    call.on('error', reject)
    call.end(JSON.stringify(body))
  })
}
let certificate = ''
async function start(access: ReturnType<typeof desktop>) {
  await access.setEnabled(true)
  certificate = access.certificate()
  access.invite()
  return access.view().invitation?.split(' ').at(-1)
}
async function pair(access: ReturnType<typeof desktop>, invite: string | undefined, listenPort = port) {
  const reply = post(
    '/pair',
    { ...read, phone: 'iPhone', invite, code },
    undefined,
    {},
    { port: listenPort, ca: access.certificate() },
  )
  await vi.waitFor(() => expect(access.view().pending).not.toBeNull())
  const id = access.view().pending?.id
  access.answer(id, { code, botIds: ['chief'] })
  const result = MobileFrame.parse(await reply)
  if (result.kind !== 'grant') throw new Error('Expected grant')
  return result.token
}
onMac(
  'keeps browser calls and unapproved bots out, rotates the certificate without changing identity and revokes on disk',
  async () => {
    const directory = home()
    const access = desktop(directory)
    expect(access.view().isOn).toBe(false)
    const invite = await start(access)
    const pin = access.view().invitation?.split(' ')[2]
    const token = await pair(access, invite)
    expect(JSON.stringify(access.view())).not.toContain(token)
    expect(await post('/pair', { ...read, phone: 'iPhone', invite, code })).toMatchObject({ error: 'expired' })
    expect(await post('/bots', read, token)).toEqual({ kind: 'bots', protocol: 1, botNames: 1, seq: 0, bots: [bot] })
    expect(await post('/bots', { ...read, versions: [2] }, token)).toMatchObject({ error: 'upgrade' })
    expect(await post('/bots', { ...read, botIds: ['hidden'] }, token)).toMatchObject({ error: 'invalid' })
    expect(await post('/api/call/send', read, token)).toMatchObject({ error: 'invalid' })
    expect(await post('/bots', read, randomBytes(32).toString('base64url'))).toMatchObject({ error: 'revoked' })
    access.close()
    const again = desktop(directory)
    await start(again)
    expect(again.view().invitation?.split(' ')[2]).toBe(pin)
    expect(await post('/bots', read, token)).toMatchObject({ bots: [bot] })
    again.revoke(again.view().phones[0].id)
    expect(await post('/bots', read, token)).toMatchObject({ error: 'revoked' })
  },
)
onMac('consumes an invitation even if the user denies the request or enters the wrong code', async () => {
  const access = desktop()
  const invite = await start(access)
  const body = { ...read, phone: 'Test', code, invite }
  const pending = post('/pair', body)
  await vi.waitFor(() => expect(access.view().pending).not.toBeNull())
  expect(await post('/pair', body)).toMatchObject({ error: 'expired' })
  expect(() => access.answer(access.view().pending?.id, { code: '000000', botIds: ['chief'] })).toThrow()
  expect(await pending).toMatchObject({ error: 'denied' })
  expect(access.view().phones).toEqual([])
  expect(await post('/pair', body)).toMatchObject({ error: 'expired' })
})
onMac('expires on deadline or after five failed attempts, and cancels in-flight approval', async () => {
  const access = desktop()
  const invite = await start(access)
  const body = { ...read, phone: 'Test', code, invite }
  for (let attempt = 0; attempt < 5; attempt++) {
    expect(await post('/pair', { ...body, invite: randomBytes(16).toString('base64url') })).toMatchObject({
      error: 'expired',
    })
  }
  expect(access.view().invitation).toBeNull()
  expect(await post('/pair', body)).toMatchObject({ error: 'expired' })
  const pending = post('/pair', { ...body, invite: await start(access) })
  await vi.waitFor(() => expect(access.view().pending).not.toBeNull())
  const id = access.view().pending?.id
  access.cancel()
  expect(await pending).toMatchObject({ error: 'denied' })
  expect(() => access.answer(id, { code, botIds: ['chief'] })).toThrow()
  const expired = await start(access)
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120001)
  try {
    expect(await post('/pair', { ...body, invite: expired })).toMatchObject({ error: 'expired' })
    expect(access.view().phones).toEqual([])
  } finally {
    now.mockRestore()
  }
})
onMac('only an authenticated phone can forget its grant', async () => {
  const access = desktop()
  const token = await pair(access, await start(access))
  expect(await post('/forget', read)).toMatchObject({ error: 'revoked' })
  expect(access.view().phones).toHaveLength(1)
  expect(await post('/forget', read, token)).toEqual({ kind: 'removed' })
  expect(access.view().phones).toEqual([])
  expect(await post('/bots', read, token)).toMatchObject({ error: 'revoked' })
})
onMac('turning off while opening cannot leave a listener behind', async () => {
  const access = desktop()
  const opening = access.setEnabled(true)
  await access.setEnabled(false)
  await opening
  expect(access.view().isOn).toBe(false)
  await start(access)
  expect(access.view().isOn).toBe(true)
})

onMac('rejects browser-originated requests, a foreign host and cookies even with a phone grant', async () => {
  const access = desktop()
  const token = await pair(access, await start(access))
  for (const header of ['Origin', 'Cookie']) {
    expect(await post('/bots', read, token, { [header]: 'browser.invalid' })).toMatchObject({ error: 'invalid' })
  }
  expect(await post('/bots', read, token, { Host: host + ':4317' })).toMatchObject({ error: 'invalid' })
})

onMac('requires explicit scopes and a current bot for every action and never upgrades an old grant', async () => {
  const access = desktop()
  const invite = await start(access)
  const token = await pair(access, invite)
  const request = { kind: 'send', botId: 'chief', operation: '0123456789abcdef0123456789abcdef', text: 'Hello' }
  expect(await post('/action', request, token)).toMatchObject({ error: 'denied' })
  expect(await post('/action', { ...request, kind: 'run_command' }, token)).toMatchObject({ error: 'invalid' })
  const modern = { ...read, versions: [2, 1] }
  expect(await post('/bots', modern, token)).toMatchObject({ kind: 'session', permissions: [], threads: [] })
  access.invite()
  const result = post('/pair', {
    ...modern,
    phone: 'iPhone',
    invite: access.view().invitation?.split(' ').at(-1),
    code,
  })
  await vi.waitFor(() => expect(access.view().pending).not.toBeNull())
  access.answer(access.view().pending?.id, { code, botIds: ['chief'], permissions: ['read', 'send'] })
  const grant = MobileFrame.parse(await result)
  if (grant.kind !== 'grant') throw new Error('Missing grant')
  expect(await post('/action', { ...request, botId: 'hidden' }, grant.token)).toMatchObject({ error: 'denied' })
  expect(await post('/action', { kind: 'stopTask', botId: 'chief', taskId: 'task' }, grant.token)).toMatchObject({
    error: 'denied',
  })
  expect(await post('/action', { ...request, kind: 'handoff' }, grant.token)).toMatchObject({ error: 'denied' })
  expect(
    await post('/action', { kind: 'lookup', operation: request.operation, botId: 'chief' }, grant.token),
  ).toMatchObject({ error: 'denied' })
  expect(await post('/action', request, grant.token)).toMatchObject({ kind: 'accepted' })
  expect(await post('/bots', read, grant.token)).toEqual({
    kind: 'bots',
    protocol: 1,
    botNames: 1,
    seq: 0,
    bots: [bot],
  })
  access.revoke(access.view().phones[1].id)
  expect(await post('/action', request, grant.token)).toMatchObject({ error: 'revoked' })
})

onMac('isolates two live computers with identical bot names across disconnect and revocation', async () => {
  const left = desktop()
  const right = desktop(home(), port + 1)
  const first = await pair(left, await start(left))
  const second = await pair(right, await start(right), port + 1)
  const list = (token: string) => post('/bots', read, token, {}, { port: port + 1, ca: right.certificate() })
  expect(await list(first)).toMatchObject({ error: 'revoked' })
  await left.setEnabled(false)
  expect(await list(second)).toMatchObject({ bots: [bot] })
  await start(left)
  left.revoke(left.view().phones[0].id)
  expect(await post('/bots', read, first)).toMatchObject({ error: 'revoked' })
  expect(await list(second)).toMatchObject({ bots: [bot] })
})

onMac('negotiates handoff separately and keeps protocol two clients compatible', async () => {
  let id = 'a'.repeat(64)
  const access = desktop(home(), port, () => ({ label: 'example.org', id }))
  const invite = await start(access)
  const latest = { ...read, versions: [3, 2, 1] }
  const pending = post('/pair', { ...latest, invite, code, phone: 'Test' })
  await vi.waitFor(() => expect(access.view().pending?.canHandoff).toBe(true))
  access.answer(access.view().pending?.id, { code, botIds: ['chief'], permissions: ['read', 'handoff'] })
  const grant = MobileFrame.parse(await pending)
  if (grant.kind !== 'grant') throw new Error('Missing grant')
  expect(await post('/bots', { ...read, versions: [2, 1] }, grant.token)).toMatchObject({
    protocol: 2,
    permissions: ['read'],
  })
  expect(await post('/bots', latest, grant.token)).toMatchObject({ protocol: 3, permissions: ['read', 'handoff'] })
  const request = { kind: 'handoff', botId: 'chief', operation: '0123456789abcdef0123456789abcdef', text: 'Hello' }
  expect(await post('/action', request, grant.token)).toMatchObject({ kind: 'accepted' })
  id = 'b'.repeat(64)
  expect(await post('/action', request, grant.token)).toMatchObject({ error: 'denied' })
  expect(await post('/bots', latest, grant.token)).toMatchObject({ recipient: null })
  expect(await post('/action', { ...request, kind: 'send' }, grant.token)).toMatchObject({ error: 'denied' })
})
