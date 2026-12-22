import { z } from 'zod'
import { BotId } from './bot'
import { TaskStatus } from './bridge'

const Operation = z.string().regex(/^[a-f0-9]{32}$/)
const Sequence = z.int().positive()
const Text = z.string().min(1).max(2000)
const Ref = z.string().min(1).max(100)
export const Permissions = z
  .array(z.enum(['read', 'send', 'stopReply', 'stopTask', 'decide', 'handoff']))
  .refine((values) => new Set(values).size === values.length && (!values.length || values.includes('read')))
export type Permissions = z.infer<typeof Permissions>
export const MobileAction = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('handoff'), botId: BotId, operation: Operation, text: Text }),
  z.strictObject({ kind: z.literal('lookup'), botId: BotId, operation: Operation }),
  z.strictObject({
    kind: z.literal('send'),
    botId: BotId,
    operation: Operation,
    text: Text,
    quote: Sequence.optional(),
  }),
  z.strictObject({ kind: z.literal('stopReply'), botId: BotId, runId: Ref }),
  z.strictObject({ kind: z.literal('stopTask'), botId: BotId, taskId: Ref }),
  z.strictObject({ kind: z.literal('ignore'), botId: BotId, seq: Sequence, at: Sequence }),
  z.strictObject({
    kind: z.literal('answer'),
    botId: BotId,
    operation: Operation,
    seq: Sequence,
    at: Sequence,
    text: Text,
  }),
])
export type MobileAction = z.infer<typeof MobileAction>
export const Accepted = z.strictObject({ kind: z.literal('accepted'), ref: Ref })
const Message = z.strictObject({ seq: Sequence, isUser: z.boolean(), text: Text })
const Progress = z.strictObject({
  id: Ref,
  title: Text,
  status: TaskStatus,
  stopping: z.boolean(),
  step: z.int().nonnegative(),
  result: Text.nullable(),
})
export const Receipt = z.strictObject({ kind: z.literal('receipt'), operation: Operation, task: Progress.nullable() })
export type Submission = Extract<MobileAction, { kind: 'handoff' }>
const Question = z.strictObject({ seq: Sequence, at: Sequence, text: Text, answers: z.array(Text).min(1).max(4) })
export const SharedThread = z.strictObject({
  id: BotId,
  messages: z
    .array(Message)
    .max(16)
    .refine((items) => items.every((item, index) => !index || item.seq > items[index - 1].seq)),
  tasks: z.array(Progress).max(6),
  questions: z.array(Question).max(6),
  reply: z.strictObject({ id: Ref, text: z.string().max(2000) }).nullable(),
})
export type SharedThread = z.infer<typeof SharedThread>
export interface MobileSession {
  thread: (botId: string) => SharedThread
  act: (grant: string, action: MobileAction) => z.infer<typeof Accepted> | z.infer<typeof Receipt>
}
