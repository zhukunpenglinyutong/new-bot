import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { generateText } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { DEFAULT_LIMITS } from '../shared/limits'
import { MAIN_BOT_ID } from '../shared/bot'
import { createMcp, serversOf } from './mcp'
import { createMcpAuth, type McpLogins } from './mcpAuth'
import { BotBrain } from './types'

// the smallest MCP server over stdio: one tool, `echo`, that hands back its text
const ECHO_SERVER = `
const reply = (id, body) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...body }) + '\\n')
require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) return
  if (method === 'initialize')
    return reply(id, { result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'echo', version: '1.0.0' } } })
  if (method === 'tools/list')
    return reply(id, { result: { tools: [{ name: 'echo', description: '原样返回', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }] } })
  if (method === 'tools/call') return reply(id, { result: { content: [{ type: 'text', text: params.arguments.text }] } })
  reply(id, { error: { code: -32601, message: 'Method not found' } })
})`

const echoConfig = (name: string) =>
  JSON.stringify({ mcpServers: { [name]: { command: process.execPath, args: [serverFile] } } })

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
}

/** A model that calls one tool with the text 你好 and stops. */
const callsEcho = (toolName: string) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'tool-call', toolCallId: 'c1', toolName, input: JSON.stringify({ text: '你好' }) }],
      finishReason: { unified: 'tool-calls', raw: undefined },
      usage,
      warnings: [],
    }),
  })

let dir: string
let serverFile: string
let opened: ReturnType<typeof createMcp>[]
let servers: http.Server[]
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-'))
  // a file, not `node -e <script>`: the MCP SDK refuses command args with line breaks on Windows
  serverFile = path.join(dir, 'echo-server.cjs')
  fs.writeFileSync(serverFile, ECHO_SERVER)
  opened = []
  servers = []
  vi.stubEnv('SHELL', '/bin/sh') // the login shell is only read for PATH; the user's own one may take seconds to start
})
afterEach(async () => {
  await Promise.all(opened.map((mcp) => mcp.close()))
  for (const server of servers) server.close()
  vi.unstubAllEnvs()
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
})

const memoryLogins = () => {
  let logins: McpLogins = {}
  return {
    read: () => logins,
    write: (next: McpLogins) => {
      logins = next
    },
  }
}

const open = (openUrl: (url: string) => void = () => {}, store = memoryLogins()) => {
  const mcp = createMcp(dir, () => DEFAULT_LIMITS, createMcpAuth({ store, openUrl }))
  opened = [...opened, mcp]
  return mcp
}

const ECHO_TOOLS = [{ name: 'echo', description: '原样返回' }]

it('connects to a local server and hands its tools to tasks, named after the server', async () => {
  const mcp = open()
  const view = await mcp.add(echoConfig('echo box'))
  expect(view.servers).toMatchObject([{ kind: 'ready', name: 'echo box', tools: ECHO_TOOLS }])
  const { servers, tools } = await mcp.toolbox(['echo box'])
  expect(servers).toEqual(['echo box'])
  const { toolResults } = await generateText({ model: callsEcho('echo_box__echo'), tools, prompt: '回声' })
  expect(toolResults).toMatchObject([{ output: { content: [{ type: 'text', text: '你好' }] } }])
})

it('hands a task only the tools of the servers it asks for', async () => {
  const mcp = open()
  const server = { command: process.execPath, args: [serverFile] }
  await mcp.add(JSON.stringify({ mcpServers: { browser: server, files: server } }))
  const { servers, tools } = await mcp.toolbox(['files', 'gone'])
  expect(servers).toEqual(['files'])
  expect(Object.keys(tools)).toEqual(['files__echo'])
})

it('gives the main bot and bots saved before servers were handed out every server, and any other bot the ones it was handed that are still configured', () => {
  const configured = ['browser', 'files']
  expect(serversOf(BotBrain.parse({ id: MAIN_BOT_ID, mcpServers: [] }), configured)).toEqual(configured)
  expect(serversOf(BotBrain.parse({ id: 'writer' }), configured)).toEqual(configured)
  expect(serversOf(BotBrain.parse({ id: 'writer', mcpServers: ['files', 'gone'] }), configured)).toEqual(['files'])
})

it('keeps the servers added before and starts from them next time', async () => {
  const first = open()
  await first.add(echoConfig('one'))
  await first.add(echoConfig('two'))
  const later = open()
  expect(later.configured()).toEqual(['one', 'two'])
  expect((await later.view()).servers).toMatchObject([
    { kind: 'ready', name: 'one', tools: ECHO_TOOLS },
    { kind: 'ready', name: 'two', tools: ECHO_TOOLS },
  ])
})

it('refuses a server under a name already taken, and keeps the one there as it was', async () => {
  const mcp = open()
  await mcp.add(echoConfig('echo'))
  await expect(
    mcp.add(JSON.stringify({ mcpServers: { echo: { command: 'new-bot-no-such-command' } } })),
  ).rejects.toThrow('已经有叫「echo」的 MCP 服务了')
  expect((await mcp.view()).servers).toMatchObject([{ kind: 'ready', name: 'echo' }])
  expect(open().configured()).toEqual(['echo'])
})

it('removes a server from the config, and its tools from tasks', async () => {
  const mcp = open()
  await mcp.add(echoConfig('one'))
  await mcp.add(echoConfig('two'))
  expect((await mcp.remove('one')).servers).toMatchObject([{ name: 'two' }])
  expect((await mcp.toolbox(['one', 'two'])).servers).toEqual(['two'])
  expect(open().configured()).toEqual(['two'])
  await expect(mcp.remove('one')).rejects.toThrow('没有叫「one」的 MCP 服务')
})

it('connects a server again when asked', async () => {
  const mcp = open()
  await mcp.add(echoConfig('echo'))
  expect((await mcp.reconnect('echo')).servers).toMatchObject([{ kind: 'ready', name: 'echo' }])
})

it('shows each server as configured, with what its headers and variables are set to hidden', async () => {
  const config = {
    mcpServers: {
      echo: { command: process.execPath, args: [serverFile], env: { API_KEY: 'sk-1234567890abcd' } },
    },
  }
  const [server] = (await open().add(JSON.stringify(config))).servers
  expect(JSON.parse(server?.config ?? '')).toEqual({ ...config.mcpServers.echo, env: { API_KEY: '••••abcd' } })
  expect(fs.readFileSync(path.join(dir, 'mcp.json'), 'utf8')).toContain('sk-1234567890abcd')
})

it('starts a local server in the app directory unless its config says otherwise', async () => {
  const printsCwd = path.join(dir, 'prints-cwd.cjs')
  fs.writeFileSync(printsCwd, `require('fs').writeFileSync('cwd.txt', process.cwd());${ECHO_SERVER}`)
  await open().add(JSON.stringify({ mcpServers: { echo: { command: process.execPath, args: [printsCwd] } } }))
  expect(fs.realpathSync(fs.readFileSync(path.join(dir, 'cwd.txt'), 'utf8'))).toBe(fs.realpathSync(dir))
})

it('says how to fix a command that is not installed, and still connects the other servers', async () => {
  const config = {
    mcpServers: {
      missing: { command: 'new-bot-no-such-command' },
      echo: { command: process.execPath, args: [serverFile] },
    },
  }
  const { servers } = await open().add(JSON.stringify(config))
  expect(servers).toMatchObject([
    { kind: 'failed', name: 'missing', message: expect.stringContaining('找不到这个命令') },
    { kind: 'ready', name: 'echo', tools: ECHO_TOOLS },
  ])
})

it('rejects text that is not JSON and keeps the saved config', async () => {
  const mcp = open()
  await mcp.add(echoConfig('echo'))
  const saved = fs.readFileSync(path.join(dir, 'mcp.json'), 'utf8')
  await expect(mcp.add('{ "mcpServers": ')).rejects.toThrow('MCP 配置不是合法的 JSON')
  await expect(mcp.add('{ "mcpServers": {} }')).rejects.toThrow('配置里没有 mcpServers')
  expect(fs.readFileSync(path.join(dir, 'mcp.json'), 'utf8')).toBe(saved)
})

it('says why a saved config no longer parses, and adds nothing over it', async () => {
  const broken = '{ "mcpServers": { "echo": '
  fs.writeFileSync(path.join(dir, 'mcp.json'), broken)
  const mcp = open()
  expect(await mcp.view()).toEqual({ problem: expect.stringContaining('JSON'), servers: [] })
  await expect(mcp.add(echoConfig('echo'))).rejects.toThrow('MCP 配置文件读不出来')
  expect(fs.readFileSync(path.join(dir, 'mcp.json'), 'utf8')).toBe(broken)
})

it('rejects a server with neither a command nor a url', async () => {
  await expect(open().add('{ "mcpServers": { "x": {} } }')).rejects.toThrow('要么写 command（本机程序），要么写 url')
})

it('says a remote server wants a login when it turns the app away, unless the config gives its own token', async () => {
  const base = await serve(oauthServer())
  const mcp = open()
  await mcp.add(JSON.stringify({ mcpServers: { notes: { url: `${base}/mcp` } } }))
  const { servers } = await mcp.add(
    JSON.stringify({ mcpServers: { mine: { url: `${base}/mcp`, headers: { Authorization: 'Bearer wrong' } } } }),
  )
  expect(servers).toMatchObject([
    { kind: 'needsLogin', name: 'notes' },
    { kind: 'failed', name: 'mine' },
  ])
})

it('logs in to a remote server in the browser, connects with the login, and keeps it for next time', async () => {
  const base = await serve(oauthServer())
  const store = memoryLogins()
  // the browser: follows the login page's redirect back to the app
  const browse = async (url: string) => {
    const page = await fetch(url, { redirect: 'manual' })
    await fetch(page.headers.get('location') ?? '')
  }
  const mcp = open((url) => void browse(url), store)
  await mcp.add(JSON.stringify({ mcpServers: { notes: { url: `${base}/mcp` } } }))
  expect((await mcp.login('notes')).servers).toMatchObject([{ kind: 'ready', name: 'notes', tools: ECHO_TOOLS }])
  expect((await open(() => {}, store).view()).servers).toMatchObject([{ kind: 'ready', name: 'notes' }])

  await mcp.remove('notes')
  expect(store.read()).toEqual({})
})

it('gives up a login the user cancels', async () => {
  const base = await serve(oauthServer())
  let cancel = () => {}
  const mcp = open(() => cancel()) // the user cancels as soon as the login page opens
  cancel = mcp.cancelLogin
  await mcp.add(JSON.stringify({ mcpServers: { notes: { url: `${base}/mcp` } } }))
  await expect(mcp.login('notes')).rejects.toThrow('登录取消了')
  expect((await mcp.view()).servers).toMatchObject([{ kind: 'needsLogin', name: 'notes' }])
})

it('opens no login page that is not a web page', async () => {
  const base = await serve(oauthServer('file:///Applications/Calculator.app'))
  const openUrl = vi.fn()
  const mcp = open(openUrl)
  await mcp.add(JSON.stringify({ mcpServers: { notes: { url: `${base}/mcp` } } }))
  await expect(mcp.login('notes')).rejects.toThrow('不是网页地址')
  expect(openUrl).not.toHaveBeenCalled()
})

async function serve(handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler)
  servers = [...servers, server]
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  return `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
}

// an MCP server behind OAuth: registers any client, approves any login at once, takes only the token it gave out
function oauthServer(loginPage?: string): http.RequestListener {
  return async (request, response) => {
    const base = `http://${request.headers.host}`
    const url = new URL(request.url ?? '/', base)
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    const body = Buffer.concat(chunks).toString()
    const json = (value: unknown, status = 200) =>
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource'))
      return json({ resource: `${base}/mcp`, authorization_servers: [base] })
    if (url.pathname === '/.well-known/oauth-authorization-server')
      return json({
        issuer: base,
        authorization_endpoint: loginPage ?? `${base}/authorize`,
        token_endpoint: `${base}/token`,
        registration_endpoint: `${base}/register`,
        response_types_supported: ['code'],
        code_challenge_methods_supported: ['S256'],
      })
    if (url.pathname === '/register') return json({ ...JSON.parse(body), client_id: 'client-1' }, 201)
    if (url.pathname === '/authorize') {
      const back = new URL(url.searchParams.get('redirect_uri') ?? '')
      back.searchParams.set('code', 'code-1')
      back.searchParams.set('state', url.searchParams.get('state') ?? '')
      return response.writeHead(302, { Location: back.href }).end()
    }
    if (url.pathname === '/token') {
      const form = new URLSearchParams(body)
      if (form.get('code') !== 'code-1' || !form.get('code_verifier')) return json({ error: 'invalid_grant' }, 400)
      return json({ access_token: 'token-1', token_type: 'Bearer' })
    }
    if (request.headers.authorization !== 'Bearer token-1')
      return response
        .writeHead(401, {
          'WWW-Authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`,
        })
        .end()
    if (request.method !== 'POST') return response.writeHead(405).end() // no stream of its own to open, nothing to end
    const { id, method, params } = JSON.parse(body)
    if (id === undefined) return response.writeHead(202).end()
    if (method === 'initialize')
      return json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'notes', version: '1.0.0' },
        },
      })
    if (method === 'tools/list')
      return json({ jsonrpc: '2.0', id, result: { tools: [{ ...ECHO_TOOLS[0], inputSchema: { type: 'object' } }] } })
    return json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } })
  }
}

it('distinguishes a program that starts and exits from a missing command, including on retry', async () => {
  fs.writeFileSync(serverFile, "require('fs').appendFileSync('started', 'x'); process.exit(7)")
  const mcp = open()
  for (const view of [await mcp.add(echoConfig('crash')), await mcp.reconnect('crash')]) {
    expect(view.servers[0]).toMatchObject({ kind: 'failed', message: expect.not.stringContaining('找不到这个命令') })
  }
  expect(fs.readFileSync(path.join(dir, 'started'), 'utf8')).toBe('xx')
})

it('distinguishes a missing working directory from a missing program', async () => {
  const server = { command: process.execPath, cwd: path.join(dir, 'missing'), args: [serverFile] }
  const view = await open().add(JSON.stringify({ mcpServers: { echo: server } }))
  expect(view.servers[0]).toMatchObject({ kind: 'failed', message: expect.stringContaining('工作目录') })
})

it('preserves a remote server error containing closed client', async () => {
  const message = 'closed client session, retry'
  const url = await serve(async (request, response) => {
    if (request.method !== 'POST') return response.writeHead(405).end()
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const { id, method, params } = JSON.parse(Buffer.concat(chunks).toString())
    if (id === undefined) return response.writeHead(202).end()
    const result = {
      protocolVersion: params?.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: 'test', version: '1' },
    }
    const answer = method === 'initialize' ? { result } : { error: { code: -32603, message } }
    response
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ jsonrpc: '2.0', id, ...answer }))
  })
  const view = await open().add(JSON.stringify({ mcpServers: { remote: { url } } }))
  expect(view.servers[0]).toMatchObject({ kind: 'failed', message })
})
