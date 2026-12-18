import { z } from 'zod'

/** 控制台的 SSE 事件（/console/api/events）：审批、用户与名片变动、台账更新。 */

export const ConsoleEvent = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('application.created'),
    id: z.string(),
    username: z.string(),
    bots: z.number().int().min(1),
    sourceIp: z.string(),
    createdAt: z.string(),
  }),
  z.object({ kind: z.literal('application.decided'), id: z.string(), approved: z.boolean() }),
  z.object({ kind: z.literal('flow.pending'), flowId: z.string(), name: z.string(), authorName: z.string() }),
  z.object({ kind: z.literal('flow.decided'), flowId: z.string(), approved: z.boolean() }),
  z.object({ kind: z.literal('user.changed'), userId: z.string(), name: z.string(), isEnabled: z.boolean() }),
  z.object({ kind: z.literal('card.changed'), platformBotId: z.string(), isEnabled: z.boolean() }),
  z.object({ kind: z.literal('delegation.changed'), delegationId: z.string(), status: z.string() }),
])
export type ConsoleEvent = z.infer<typeof ConsoleEvent>
