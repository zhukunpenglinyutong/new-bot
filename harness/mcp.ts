import fs from 'node:fs'
import path from 'node:path'
import { createMCPClient, MCPClientError, UnauthorizedError } from '@ai-sdk/mcp'
import { StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio'
import type { ToolSet } from 'ai'
import { z } from 'zod'
import { APP_SLUG } from '../shared/appIdentity'
import { MAIN_BOT_ID } from '../shared/bot'
import type { McpServerStatus } from '../shared/bridge'
import type { Limits } from '../shared/limits'
import { strings } from '../shared/strings'
import { loginShellPath } from './loginShellEnv'
import type { McpAuth } from './mcpAuth'
import type { BotBrain } from './types'

const FILE_NAME = 'mcp.json'
const CONFIG_MAX_CHARS = 100_000
const OWNER_ONLY = 0o600 // the file holds the tokens pasted into headers and env: no other user may read it
const TOOL_NAME_MAX = 64 // OpenAI-compatible APIs reject longer function names
const ServerName = z.string().min(1).max(200)

const StdioServer = z.object({
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
  cwd: z.string().optional(),
})
const RemoteServer = z.object({
  url: z.string().url(),
  type: z.enum(['http', 'sse']).default('http'),
  headers: z.record(z.string(), z.string()).default({}),
})
type RemoteServer = z.infer<typeof RemoteServer>
const Server = z.union([StdioServer, RemoteServer], {
  error: () => strings().harness.mcp.commandOrUrl,
})
type Server = z.infer<typeof Server>
// Claude Desktop's format, so a config from another app can be pasted as is
const McpConfig = z.object({ mcpServers: z.record(z.string().min(1), Server) })
const RawConfig = z.looseObject({ mcpServers: z.record(z.string(), z.record(z.string(), z.unknown())) })

/** One server of the config: as the user wrote it, and as it connects. */
interface Configured {
  raw: Record<string, unknown>
  server: Server
}

/** The servers that connected, by name, and their tools, each named `server__tool`. */
interface McpToolbox {
  servers: string[]
  tools: ToolSet
}

interface Connection {
  status: McpServerStatus
  tools: ToolSet
  close: () => Promise<void>
}

/** The servers in the config and how connecting to each went; why the config could not be read, if it could not. */
interface McpView {
  problem: string | null
  servers: (McpServerStatus & { config: string })[]
}

/** The MCP servers saved in `dir`, each connected on its own: at start, and whenever it is added or reconnected. Only tasks use their tools. */
export function createMcp(dir: string, limits: () => Limits, auth: McpAuth) {
  const file = path.join(dir, FILE_NAME)
  const { configured: saved, problem } = readConfig(file)
  let configured = saved
  let connections = new Map(Object.entries(configured).map(([name, { server }]) => [name, connectTo(name, server)]))

  function connectTo(name: string, server: Server): Promise<Connection> {
    return connect(name, server, { home: dir, timeoutMs: limits().mcpConnectSeconds * 1000, auth })
  }

  function replace(name: string, next: Promise<Connection> | null) {
    const previous = connections.get(name)
    const rest = [...connections].filter(([key]) => key !== name)
    connections = new Map(next ? [...rest, [name, next]] : rest)
    void previous?.then(closeOne)
  }

  function existing(name: string): Configured {
    const entry = configured[name]
    if (!entry) throw new Error(strings().harness.mcp.unknownServer(name))
    return entry
  }

  async function view(): Promise<McpView> {
    const servers = Object.entries(configured).map(async ([name, entry]) => {
      const connection = await (connections.get(name) ?? connectTo(name, entry.server))
      return { ...connection.status, config: JSON.stringify(withoutSecrets(entry.raw), null, 2) }
    })
    return { problem, servers: await Promise.all(servers) }
  }

  return {
    /** Names of the configured servers, connected or not: the chat tells the model what its tasks can reach. */
    configured: () => Object.keys(configured),
    /** The servers of `servers` that connected, and their tools: what one bot's task gets. */
    async toolbox(servers: string[]): Promise<McpToolbox> {
      const all = await Promise.all(connections.values())
      const ready = all.filter(({ status }) => status.kind === 'ready' && servers.includes(status.name))
      return {
        servers: ready.map(({ status }) => status.name),
        tools: Object.fromEntries(ready.flatMap(({ tools }) => Object.entries(tools))),
      }
    },
    /** Every server and how it is doing; waits until each has connected or failed. */
    view,
    /** Adds the servers of a config in Claude Desktop's format and connects them; a name already taken is refused. */
    async add(input: unknown): Promise<McpView> {
      if (problem) throw new Error(strings().harness.mcp.brokenFile(problem))
      const added = parseConfig(z.string().max(CONFIG_MAX_CHARS, strings().harness.mcp.tooLong).parse(input))
      if (Object.keys(added).length === 0) throw new Error(strings().harness.mcp.noServers)
      const taken = Object.keys(added).find((name) => Object.hasOwn(configured, name))
      if (taken !== undefined) throw new Error(strings().harness.mcp.nameTaken(taken))
      configured = { ...configured, ...added }
      writeConfig(file, configured)
      for (const [name, { server }] of Object.entries(added)) replace(name, connectTo(name, server))
      return view()
    },
    async remove(input: unknown): Promise<McpView> {
      const name = ServerName.parse(input)
      const { server } = existing(name)
      const { [name]: _removed, ...rest } = configured
      configured = rest
      writeConfig(file, configured)
      replace(name, null)
      if (
        'url' in server &&
        !Object.values(rest).some((entry) => 'url' in entry.server && entry.server.url === server.url)
      )
        auth.forget(server.url)
      return view()
    },
    async reconnect(input: unknown): Promise<McpView> {
      const name = ServerName.parse(input)
      replace(name, connectTo(name, existing(name).server))
      return view()
    },
    /** Logs in to a remote server in the browser, then connects it with that login. */
    async login(input: unknown): Promise<McpView> {
      const name = ServerName.parse(input)
      const { server } = existing(name)
      if (!('url' in server)) throw new Error(strings().harness.mcp.notRemote)
      try {
        await auth.login(server.url)
      } catch (error) {
        throw new Error(strings().harness.mcp.loginFailed(messageOf(error)))
      }
      replace(name, connectTo(name, server))
      return view()
    },
    cancelLogin: () => auth.cancelLogin(),
    close: () => Promise.all([...connections.values()].map((connection) => connection.then(closeOne))),
  }
}

export type Mcp = Pick<ReturnType<typeof createMcp>, 'configured' | 'toolbox'>

/**
 * The configured servers a bot's tasks may use: every one for the main bot, which hands out the work and the servers,
 * and for a bot saved before servers were handed out; for any other bot, the ones it was handed that are still configured.
 */
export function serversOf(bot: BotBrain, configured: string[]): string[] {
  const handed = bot.mcpServers
  if (bot.id === MAIN_BOT_ID || !handed) return configured
  return configured.filter((name) => handed.includes(name))
}

function readConfig(file: string): { configured: Record<string, Configured>; problem: string | null } {
  try {
    if (!fs.existsSync(file)) return { configured: {}, problem: null }
    return { configured: parseConfig(fs.readFileSync(file, 'utf8')), problem: null }
  } catch (error) {
    return { configured: {}, problem: messageOf(error) }
  }
}

const SECRET_FIELDS = ['headers', 'env'] // where a server's config keeps tokens and keys

// the config shown in the window: what a header or variable is set to stays in the main process, only the last 4 of a long one
function withoutSecrets(raw: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(raw).map(([key, value]) => {
      const values = z.record(z.string(), z.string()).safeParse(value)
      if (!SECRET_FIELDS.includes(key) || !values.success) return [key, value]
      return [
        key,
        Object.fromEntries(
          Object.entries(values.data).map(([name, text]) => [name, `••••${text.length > 12 ? text.slice(-4) : ''}`]),
        ),
      ]
    }),
  )
}

function writeConfig(file: string, configured: Record<string, Configured>) {
  const mcpServers = Object.fromEntries(Object.entries(configured).map(([name, { raw }]) => [name, raw]))
  fs.writeFileSync(file, `${JSON.stringify({ mcpServers }, null, 2)}\n`)
  fs.chmodSync(file, OWNER_ONLY)
}

/** Update local launch paths in a staged copy only. Never search and replace inside secrets or shell commands. */
export function relocateMcpConfig(staging: string, from: string, to: string) {
  const file = path.join(staging, FILE_NAME)
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return
  const text = fs.readFileSync(file, 'utf8')
  let json: unknown
  try {
    json = parseJson(text)
  } catch {
    return // readConfig will report the original error without changing the file
  }
  const parsed = RawConfig.safeParse(json)
  if (!parsed.success) return
  let changed = false
  function relocate(value: unknown) {
    if (typeof value !== 'string' || !path.isAbsolute(value)) return value
    const relative = path.relative(from, value)
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return value
    changed = true
    return path.join(to, relative)
  }
  for (const server of Object.values(parsed.data.mcpServers)) {
    if (typeof server.command !== 'string') continue
    server.command = relocate(server.command)
    if ('cwd' in server) server.cwd = relocate(server.cwd)
    if (Array.isArray(server.args)) server.args = server.args.map(relocate)
  }
  if (changed) fs.writeFileSync(file, JSON.stringify(parsed.data, null, 2) + '\n')
}

function parseConfig(text: string): Record<string, Configured> {
  const json = parseJson(text)
  const parsed = McpConfig.safeParse(json)
  if (!parsed.success) {
    const [issue] = parsed.error.issues
    const where = issue.path.join('.') || strings().harness.mcp.topLevel
    throw new Error(strings().harness.mcp.invalid(where, issue.message))
  }
  const raw = RawConfig.parse(json).mcpServers
  return Object.fromEntries(
    Object.entries(parsed.data.mcpServers).map(([name, server]) => [name, { raw: raw[name] ?? {}, server }]),
  )
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(strings().harness.mcp.notJson(messageOf(error)))
  }
}

interface ConnectContext {
  home: string // where a local server starts unless its config says otherwise, as the packaged app's own cwd is /, not writable
  timeoutMs: number
  auth: McpAuth
}

async function connect(name: string, server: Server, { home, timeoutMs, auth }: ConnectContext): Promise<Connection> {
  try {
    const transport =
      'command' in server
        ? new StdioMCPTransport({
            ...server,
            cwd: server.cwd ?? home,
            env: { ...withPath(await loginShellPath()), ...server.env },
          })
        : remoteTransport(server, auth)
    const client = await createMCPClient({
      transport,
      clientName: APP_SLUG,
      initializationOptions: { timeout: timeoutMs },
    })
    const tools = await client.tools().catch(async (error: unknown) => {
      await client.close()
      throw error
    })
    const named = Object.entries(tools).map(([tool, definition]) => [toolName(name, tool), definition] as const)
    return {
      status: {
        kind: 'ready',
        name,
        tools: Object.entries(tools).map(([tool, definition]) => ({
          name: tool,
          description: typeof definition.description === 'string' ? definition.description : undefined,
        })),
      },
      tools: Object.fromEntries(named),
      close: () => client.close(),
    }
  } catch (error) {
    if ('url' in server && !hasOwnAuthorization(server) && isUnauthorized(error))
      return { status: { kind: 'needsLogin', name }, tools: {}, close: async () => {} }
    const message = 'command' in server ? await localFailure(server, home, error) : messageOf(error)
    return { status: { kind: 'failed', name, message }, tools: {}, close: async () => {} }
  }
}

// a server given its own token is left to it; any other is logged in to with OAuth when it asks for a login
function remoteTransport(server: RemoteServer, auth: McpAuth) {
  const authProvider = hasOwnAuthorization(server) ? undefined : auth.savedProvider(server.url)
  return authProvider ? { ...server, authProvider } : server
}

const hasOwnAuthorization = (server: RemoteServer) =>
  Object.keys(server.headers).some((header) => header.toLowerCase() === 'authorization')

const isUnauthorized = (error: unknown): boolean =>
  error instanceof UnauthorizedError ||
  (error instanceof MCPClientError && error.statusCode === 401) ||
  (error instanceof Error && error.cause !== undefined && isUnauthorized(error.cause))

const withPath = (shellPath: string | undefined): Record<string, string> => (shellPath ? { PATH: shellPath } : {})

const toolName = (server: string, tool: string) => `${server}__${tool}`.replace(/[^\w-]/g, '_').slice(0, TOOL_NAME_MAX)

async function localFailure(server: z.infer<typeof StdioServer>, home: string, error: unknown): Promise<string> {
  const words = strings().harness.mcp
  const cwd = server.cwd ?? home
  const message = messageOf(error)
  if (process.platform === 'win32' && [server.command, ...server.args].some((part) => /[\r\n]/.test(part)))
    return words.multiline
  const closed = message === 'Attempted to send a request from a closed client' || message === 'Connection closed'
  const missing = error instanceof Error && 'code' in error && error.code === 'ENOENT'
  if (!closed && !missing) return message
  try {
    if (!(await fs.promises.stat(cwd)).isDirectory()) return words.workingDirectory
  } catch {
    return words.workingDirectory
  }
  if (process.platform === 'win32' ? await windowsCommandMissing(server, cwd) : missing) return words.commandNotFound
  return closed ? words.disconnected : message
}

// On Windows cross-spawn can start cmd.exe even for a missing command. A closed connection alone proves nothing.
async function windowsCommandMissing({ command, env }: z.infer<typeof StdioServer>, cwd: string): Promise<boolean> {
  const variable = (key: string) =>
    Object.entries(env).find(([name]) => name.toUpperCase() === key)?.[1] ?? process.env[key]
  const folders = /[\\/]/.test(command) ? [cwd] : [cwd, ...(variable('PATH') ?? '').split(';')]
  const extensions = ['', ...(variable('PATHEXT') ?? '.COM;.EXE;.BAT;.CMD').split(';')]
  for (const folder of folders) {
    const file = path.resolve(cwd, folder.replace(/^"(.*)"$/, '$1'), command)
    for (const extension of extensions) {
      try {
        if ((await fs.promises.stat(file + extension)).isFile()) return false
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')))
          return false
      }
    }
  }
  return true
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

async function closeOne(connection: Connection) {
  await connection
    .close()
    .catch((error: unknown) => console.error(`MCP server ${connection.status.name} did not close:`, error))
}
