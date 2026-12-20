import { McpLogins, type McpLoginStore } from '../harness/mcpAuth'
import { strings } from '../shared/strings'
import { credentialFile } from './credentialFile'

export const mcpCredentials = credentialFile('mcp-logins.bin', McpLogins, () => strings().harness.mcp.noKeychain)

/** The logins to remote MCP servers, sealed with the system keychain in the home; read once, then kept in memory. */
export function createMcpLoginStore(home: string): McpLoginStore {
  const credentials = mcpCredentials.open(home)
  let logins = credentials.value ?? {}
  return {
    read: () => logins,
    write: (next) => {
      credentials.write(next)
      logins = next
    },
  }
}
