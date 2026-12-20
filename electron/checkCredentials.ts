import { strings } from '../shared/strings'
import { backupCredentials } from './backupSettings'
import { mcpCredentials } from './mcpLogins'
import { modelCredentials } from './modelServices'

export function checkCredentials(home: string) {
  for (const credentials of [modelCredentials, mcpCredentials, backupCredentials]) {
    try {
      credentials.read(home)
    } catch {
      throw new Error(strings().main.migration.credentials(credentials.name))
    }
  }
}
