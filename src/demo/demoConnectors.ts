import { z } from 'zod'
import { secretary } from '../../shared/bot'
import type { CliToolView, CodingAgentView, McpServerView, AppBridge } from '../../shared/bridge'
import { strings } from '../../shared/strings'

const LOGIN_MS = 1500
const TOOLS_OF: Record<string, string[]> = {
  playwright: ['browser_navigate', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_take_screenshot'],
  notion: ['search', 'fetch', 'create-pages', 'update-page', 'get-comments'],
}
const SOME_TOOLS = ['search', 'read', 'write']
const Config = z.object({ mcpServers: z.record(z.string(), z.record(z.string(), z.unknown())) })

type ConnectorMethods = Pick<
  AppBridge,
  | 'getCodingAgents'
  | 'setCodingAgentAdded'
  | 'getCliTools'
  | 'setCliToolAdded'
  | 'getMcpConfig'
  | 'addMcpServers'
  | 'removeMcpServer'
  | 'reconnectMcpServer'
  | 'loginMcpServer'
  | 'cancelMcpLogin'
>

/** The 连接器 page of the browser demo: kept in memory; a remote server asks for a login, which goes through after a moment. */
export function demoConnectors(): ConnectorMethods {
  let agents: CodingAgentView[] = [
    installed('claude', 'Claude Code', '2.1.336', true),
    installed('codex', 'Codex', '0.172.0', true),
    installed('opencode', 'OpenCode', '2.2.5', false),
    installed('kimi', 'Kimi Code', '2.5.2', false),
    { kind: 'missing', id: 'gemini', name: 'Gemini CLI' },
  ]
  let tools: CliToolView[] = [
    {
      kind: 'installed',
      id: 'ego-lite',
      name: 'ego lite',
      version: '0.6.4.28',
      path: '~/.local/bin/ego-browser',
      isAdded: false,
    },
  ]
  let servers: McpServerView[] = [
    ready('playwright', { command: 'npx', args: ['-y', '@playwright/mcp@latest'] }),
    { kind: 'needsLogin', name: 'notion', config: show({ url: 'https://mcp.notion.com/mcp' }), bots: mainBot() },
  ]
  let cancelLogin = () => {}
  const view = async () => ({ problem: null, servers })
  const replace = (server: McpServerView) => {
    servers = [...servers.filter((other) => other.name !== server.name), server]
  }

  return {
    getCodingAgents: async () => agents,
    async setCodingAgentAdded(id, isAdded) {
      agents = agents.map((agent) => (agent.id === id && agent.kind === 'installed' ? { ...agent, isAdded } : agent))
      return agents
    },
    getCliTools: async () => tools,
    async setCliToolAdded(id, isAdded) {
      tools = tools.map((tool) => (tool.id === id && tool.kind === 'installed' ? { ...tool, isAdded } : tool))
      return tools
    },
    getMcpConfig: view,
    async addMcpServers(config) {
      for (const [name, server] of Object.entries(Config.parse(JSON.parse(config)).mcpServers))
        replace(
          'url' in server && !('headers' in server)
            ? { kind: 'needsLogin', name, config: show(server), bots: mainBot() }
            : ready(name, server),
        )
      return view()
    },
    async removeMcpServer(name) {
      servers = servers.filter((server) => server.name !== name)
      return view()
    },
    reconnectMcpServer: view,
    async loginMcpServer(name) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, LOGIN_MS)
        cancelLogin = () => {
          clearTimeout(timer)
          reject(new Error(strings().harness.mcp.loginCancelled))
        }
      })
      const server = servers.find((one) => one.name === name)
      if (server) replace(ready(name, JSON.parse(server.config)))
      return view()
    },
    cancelMcpLogin: async () => cancelLogin(),
  }
}

const installed = (id: string, name: string, version: string, isAdded: boolean): CodingAgentView => ({
  kind: 'installed',
  id,
  name,
  version,
  path: `~/.local/bin/${id}`,
  isAdded,
})

const ready = (name: string, config: unknown): McpServerView => ({
  kind: 'ready',
  name,
  tools: (TOOLS_OF[name] ?? SOME_TOOLS).map((tool) => ({ name: tool })),
  config: show(config),
  bots: mainBot(),
})

const show = (config: unknown) => JSON.stringify(config, null, 2)
const mainBot = () => [secretary().name]
