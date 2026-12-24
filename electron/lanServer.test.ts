// @vitest-environment node
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createDevices, type Devices } from './devices'
import { createLanServer, type LanServer } from './lanServer'
import { createPairing, type Pairing } from './pairing'

vi.mock(import('./lanAddresses'), async (original) => ({
  ...(await original()),
  lanAddresses: () => ['127.0.0.1'],
}))

interface Reply {
  status: number
  headers: http.IncomingHttpHeaders
  body: string
}

let port: number
let devices: Devices
let pairing: Pairing
let server: LanServer
const handlers = {
  history: vi.fn(async (botId: unknown) => [{ kind: 'bot', text: `${String(botId)} 的记录` }]),
  send: vi.fn(async (..._args: unknown[]) => {}),
}
const onOnlineChange = vi.fn()

beforeEach(async () => {
  devices = createDevices(fs.mkdtempSync(path.join(os.tmpdir(), 'lan-')))
  pairing = createPairing({ admit: (ask) => devices.add(ask, Date.now()), onChange: () => {} })
  server = createLanServer({
    port: 0,
    devices,
    pairing,
    handlers,
    app: async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }),
    image: async () => new Response(null, { status: 404 }),
    miniApp: () => new Response(null, { status: 404 }),
    libraryFile: async () => new Response(null, { status: 404 }),
    maxBodyBytes: () => 10_000,
    onOnlineChange,
  })
  expect(await server.listen()).toBeNull()
  port = listeningPort()
})
afterEach(() => server.close())

function listeningPort() {
  const address = server.address()
  if (!address) throw new Error('The LAN server is not listening')
  return Number(new URL(address).port)
}

const own = () => `127.0.0.1:${port}`

function request(method: string, url: string, options: { headers?: http.OutgoingHttpHeaders; body?: string } = {}) {
  return new Promise<Reply>((resolve, reject) => {
    const outgoing = http.request(
      { host: '127.0.0.1', port, method, path: url, headers: { host: own(), ...options.headers } },
      (incoming) => {
        let body = ''
        incoming.on('data', (chunk) => (body += chunk))
        incoming.on('end', () => resolve({ status: incoming.statusCode ?? 0, headers: incoming.headers, body }))
      },
    )
    outgoing.on('error', reject)
    outgoing.end(options.body)
  })
}

const post = (url: string, value: unknown, headers: http.OutgoingHttpHeaders = {}) =>
  request('POST', url, { headers: { origin: `http://${own()}`, ...headers }, body: JSON.stringify(value) })

/** Pairs a browser the way a phone does; returns the cookie it gets. */
async function pair(): Promise<string> {
  const { id, code } = JSON.parse((await post('/api/pair', { name: 'iPhone', kind: 'phone' })).body)
  pairing.answer(id, code)
  const answer = await request('GET', `/api/pair/${id}`)
  expect(JSON.parse(answer.body)).toEqual({ status: 'allowed' })
  const [cookie] = answer.headers['set-cookie'] ?? []
  return cookie.split(';')[0]
}

it('serves the app to anyone on the network', async () => {
  const reply = await request('GET', '/')
  expect(reply.status).toBe(200)
  expect(reply.body).toBe('<!doctype html>')
})

it('stays closed when access is turned off before the listener is ready', async () => {
  server.close()
  const opening = server.listen()
  server.close()
  expect(await opening).toBeNull()
  expect(server.address()).toBeNull()
  await expect(request('GET', '/')).rejects.toMatchObject({ code: 'ECONNREFUSED' })
})

it('serves only the latest listener when access is turned on again immediately', async () => {
  server.close()
  const opening = server.listen()
  server.close()
  const reopened = server.listen()
  expect(await Promise.all([opening, reopened])).toEqual([null, null])
  port = listeningPort()
  expect((await request('GET', '/')).status).toBe(200)
})

it('shares a pending start between concurrent requests to turn access on', async () => {
  server.close()
  expect(await Promise.all([server.listen(), server.listen()])).toEqual([null, null])
  port = listeningPort()
  expect((await request('GET', '/')).status).toBe(200)
})

it("keeps the app out of other sites' frames", async () => {
  expect((await request('GET', '/')).headers['x-frame-options']).toBe('DENY')
})

it('turns away a request addressed to another name, as a DNS rebinding page sends', async () => {
  const reply = await request('GET', '/api/session', { headers: { host: `evil.example:${port}` } })
  expect(reply.status).toBe(421)
})

it('tells a browser that has not paired to pair', async () => {
  expect(JSON.parse((await request('GET', '/api/session')).body)).toEqual({ kind: 'unpaired' })
})

it('refuses bridge calls from a browser that has not paired', async () => {
  const reply = await post('/api/call/history', ['chief'])
  expect(reply.status).toBe(401)
  expect(handlers.history).not.toHaveBeenCalled()
})

it('answers the calls of a browser the user let in', async () => {
  const cookie = await pair()
  expect(JSON.parse((await request('GET', '/api/session', { headers: { cookie } })).body)).toEqual({ kind: 'paired' })
  const reply = await post('/api/call/history', ['chief'], { cookie })
  expect(JSON.parse(reply.body)).toEqual([{ kind: 'bot', text: 'chief 的记录' }])
})

it('keeps the cookie away from scripts and other sites', async () => {
  const { id, code } = JSON.parse((await post('/api/pair', { name: 'iPhone', kind: 'phone' })).body)
  pairing.answer(id, code)
  const [cookie] = (await request('GET', `/api/pair/${id}`)).headers['set-cookie'] ?? []
  expect(cookie).toContain('HttpOnly')
  expect(cookie).toContain('SameSite=Strict')
})

it('refuses a call another page posts with the device cookie', async () => {
  const cookie = await pair()
  const reply = await post('/api/call/history', ['chief'], { cookie, origin: 'http://evil.example' })
  expect(reply.status).toBe(403)
})

it('refuses the methods a device may not call', async () => {
  const cookie = await pair()
  expect((await post('/api/call/collaborations', ['chief'], { cookie })).status).toBe(404)
  expect((await post('/api/call/answerCollaboration', ['chief', 'c1', true, 'pending'], { cookie })).status).toBe(404)
  const reply = await post('/api/call/addMcpServers', ['{}'], { cookie })
  expect(reply.status).toBe(404)
  expect(JSON.parse(reply.body).message).toBe('这件事只能在电脑上做')
})

it('refuses names every object has, which are no bridge methods', async () => {
  const cookie = await pair()
  expect((await post('/api/call/constructor', [], { cookie })).status).toBe(404)
})

it('turns the bytes of an attachment back into bytes', async () => {
  const cookie = await pair()
  await post('/api/call/send', ['chief', '', [{ name: 'a.txt', data: { $bytes: btoa('hi') } }], null, null], { cookie })
  expect(handlers.send.mock.lastCall?.[2]).toEqual([{ name: 'a.txt', data: Buffer.from('hi') }])
})

it('refuses a call larger than the attachments allow', async () => {
  const cookie = await pair()
  const reply = await post('/api/call/send', ['chief', 'x'.repeat(20_000), [], null, null], { cookie })
  expect(reply.status).toBe(413)
})

it('passes the reason a handler gives on to the device', async () => {
  const cookie = await pair()
  handlers.history.mockRejectedValueOnce(new Error('没有这个 Bot'))
  const reply = await post('/api/call/history', ['nobody'], { cookie })
  expect(reply.status).toBe(400)
  expect(JSON.parse(reply.body).message).toBe('没有这个 Bot')
})

it('streams a device only the events meant for devices', async () => {
  const cookie = await pair()
  const received = await new Promise<string>((resolve) => {
    http.get({ host: '127.0.0.1', port, path: '/api/events', headers: { host: own(), cookie } }, (incoming) => {
      let text = ''
      incoming.on('data', (chunk) => {
        text += chunk
        if (text.includes('"entry"')) {
          incoming.destroy()
          resolve(text)
        }
      })
      server.broadcast({ kind: 'open-settings' })
      server.broadcast({ kind: 'collaborations', botId: 'chief' })
      server.broadcast({ kind: 'pairing', request: null })
      server.broadcast({ kind: 'deleted', botId: 'chief', seqs: [2], count: 1, preview: { reply: '好', lastAt: 0 } })
      server.broadcast({ kind: 'entry', botId: 'chief', entry: { kind: 'bot', seq: 1, at: 0, text: '好' } })
    })
  })
  const kinds = [...received.matchAll(/^data: (.+)$/gm)].map((match) => JSON.parse(match[1]).kind)
  expect(kinds).toEqual(['deleted', 'entry'])
})

it('shows a device as online while its stream is open', async () => {
  const cookie = await pair()
  await new Promise<void>((resolve) => {
    http.get({ host: '127.0.0.1', port, path: '/api/events', headers: { host: own(), cookie } }, (incoming) => {
      incoming.once('data', () => {
        expect(server.onlineIds().size).toBe(1)
        incoming.destroy()
        resolve()
      })
    })
  })
  expect(onOnlineChange).toHaveBeenCalled()
})

it('turns a removed device away', async () => {
  const cookie = await pair()
  const [device] = devices.views(new Set())
  devices.remove(device.id)
  server.drop(device.id)
  expect((await post('/api/call/history', ['chief'], { cookie })).status).toBe(401)
})

it('reports a busy port and retries when it becomes available', async () => {
  const second = createLanServer({
    port,
    devices,
    pairing,
    handlers,
    app: async () => new Response(null),
    image: async () => new Response(null),
    miniApp: () => new Response(null),
    libraryFile: async () => new Response(null),
    maxBodyBytes: () => 0,
    onOnlineChange,
  })
  try {
    const busy = `端口 ${port} 被别的程序占用了`
    expect(await Promise.all([second.listen(), second.listen()])).toEqual([busy, busy])
    const canceled = second.listen()
    second.close()
    server.close()
    const reopened = second.listen()
    expect(await Promise.all([canceled, reopened])).toEqual([null, null])
    expect((await request('GET', '/')).status).toBe(200)
  } finally {
    second.close()
  }
})

it('keeps previously paired browsers connected across the rename', async () => {
  const token = devices.add({ name: 'iPhone', kind: 'phone' }, Date.now())
  const session = await request('GET', '/api/session', { headers: { cookie: 'nengyongbot_device=' + token } })
  expect(JSON.parse(session.body)).toEqual({ kind: 'paired' })
})
