import { useState } from 'react'
import type { CliToolView, CodingAgentView, McpConfigView, AppBridge } from '../../shared/bridge'
import type { ConnectorKind } from '../../shared/connectors'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { useReadOnMount } from '../ui/useReadOnMount'

type Bridge = Pick<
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

/** A connector that is a program on this computer: a coding agent or a cli tool. */
export type ProgramKind = Exclude<ConnectorKind, 'mcp'>

/**
 * The coding agents and cli tools on this computer and the MCP servers, as the 连接器 page and its dialogs see them: null until read,
 * then whatever each change answers. The MCP servers come once every one has connected or failed.
 */
export function useConnectors(bridge: Bridge) {
  const [agents, setAgents] = useState<CodingAgentView[] | null>(null)
  const [tools, setTools] = useState<CliToolView[] | null>(null)
  const [mcp, setMcp] = useState<McpConfigView | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const fail = (error: unknown) => setFailure(ipcErrorMessage(error))
  useReadOnMount(bridge.getCodingAgents, setAgents, fail)
  useReadOnMount(bridge.getCliTools, setTools, fail)
  useReadOnMount(bridge.getMcpConfig, setMcp, fail)

  const keep = async (change: Promise<McpConfigView>) => {
    const view = await change
    setMcp(view)
    return view
  }
  return {
    agents,
    tools,
    mcp,
    failure,
    /** The programs of one kind on this computer, as last looked. */
    programs: (kind: ProgramKind) => (kind === 'cli' ? agents : tools),
    async setProgramAdded(kind: ProgramKind, id: string, isAdded: boolean) {
      if (kind === 'cli') setAgents(await bridge.setCodingAgentAdded(id, isAdded))
      else setTools(await bridge.setCliToolAdded(id, isAdded))
    },
    /** Looks on this computer again for the programs of one kind. */
    async lookFor(kind: ProgramKind) {
      const found = await (kind === 'cli' ? bridge.getCodingAgents() : bridge.getCliTools())
      if (kind === 'cli') setAgents(found)
      else setTools(found)
      return found
    },
    addServers: (config: string) => keep(bridge.addMcpServers(config)),
    removeServer: (name: string) => keep(bridge.removeMcpServer(name)),
    reconnectServer: (name: string) => keep(bridge.reconnectMcpServer(name)),
    logInToServer: (name: string) => keep(bridge.loginMcpServer(name)),
    cancelLogin: () => bridge.cancelMcpLogin(),
  }
}

export type Connectors = ReturnType<typeof useConnectors>
