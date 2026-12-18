import fs from 'node:fs'
import type { Delegation } from '../shared/platform/delegation'
import type { DirectoryView } from '../shared/platform/directory'
import type { ExposureItem } from '../shared/platform/exposure'
import { PendingResult } from '../shared/platform/view'
import type { DelegationDraft } from '../harness/platformTools'
import type { PlatformClient } from './platformClient'
import type { PlatformSaved } from './platformStore'

/** harness 的 PlatformLink 面：委派回传、文件、能力开关、代理 bot 的数据面（platformLink 组装，这里只摆方法）。 */

interface FacadeContext {
  client: PlatformClient
  saved: () => PlatformSaved | null
  org: () => import('../shared/platform/org').OrgSettings | null
  role: () => 'admin' | 'user'
  downloadAttachments: (delegationId: string, attachments: { fileId: string; name: string }[]) => Promise<string[]>
  sendDelegation: (draft: DelegationDraft) => Promise<Delegation>
  persistUnreported: (entries: PendingResult[]) => void
}

export function createFacade(context: FacadeContext) {
  const { client, saved } = context
  return {
    reportStatus: (delegationId: string, patch: Parameters<PlatformClient['status']>[1]) =>
      client.status(delegationId, patch).then(() => undefined),
    reportResult: (delegationId: string, resultText: string, resultFileIds: string[]) =>
      client.result(delegationId, { resultText, resultAttachmentIds: resultFileIds }).then(() => undefined),
    downloadAttachments: context.downloadAttachments,
    uploadFile: (absolutePath: string, name: string) =>
      Promise.resolve(client.upload(name, new Uint8Array(fs.readFileSync(absolutePath)))),
    exposure: (): ExposureItem[] => saved()?.exposure ?? [],
    routingMode: () => saved()?.routingMode ?? 'butler',
    autoStart: () => saved()?.autoStart ?? false,
    commandsAllowed: () => ({
      org: context.org()?.allowTaskCommands ?? false,
      byBot: Object.fromEntries((saved()?.exposure ?? []).map((item) => [item.localBotId, item.allowTaskCommands])),
    }),
    userId: () => saved()?.userId ?? '',
    board: async () => (saved()?.license ? client.board() : { sent: [], received: [] }),
    directory: async (): Promise<DirectoryView> => (saved()?.license ? client.directory() : { users: [] }),
    sendDelegation: context.sendDelegation,
    remindDelegation: (delegationId: string) => client.remind(delegationId).then(() => undefined),
    askConfirmation: (delegationId: string, input: { question: string; options: string[] }) =>
      client.askConfirmation(delegationId, input),
    adminGet: (p: string) => client.adminGet(p),
    adminPost: (p: string, body: Record<string, unknown>) => client.adminPost(p, body),
    role: context.role,
    butlerBotId: () => saved()?.butlerBotId ?? null,
    adminBotId: () => saved()?.adminBotId ?? null,
    persistUnreported: context.persistUnreported,
    unreportedSaved: () => saved()?.unreported ?? [],
  }
}
