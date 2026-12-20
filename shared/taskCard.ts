import { z } from 'zod'
import { type Entry, TaskAmendment } from './bridge'

const confirmation = z.object({
  confirm: z.literal(true),
  taskId: z.string().min(1),
  botId: z.string().min(1),
  title: z.string(),
})

const TaskCard = z.union([
  z.object({
    name: z.literal('start_task'),
    input: z.object({ title: z.string(), botId: z.string().optional() }),
    output: z.object({ taskId: z.string().min(1) }),
  }),
  z.object({ name: z.literal('stop_task'), output: confirmation }),
  z.object({
    name: z.literal('amend_task'),
    output: confirmation.extend({ text: TaskAmendment.shape.text, revision: z.number().int().nonnegative() }),
  }),
])

const cardTools = new Set<string>(TaskCard.options.map((option) => option.shape.name.value))

export function taskCardOf(entry: Entry) {
  if (entry.kind !== 'tool' || !cardTools.has(entry.name)) return
  return TaskCard.safeParse(entry).data
}

export function withTaskCard(entry: Entry): Entry | undefined {
  if (entry.kind !== 'tool' || !cardTools.has(entry.name)) return entry
  const card = taskCardOf(entry)
  return card && { kind: entry.kind, at: entry.at, seq: entry.seq, ...card }
}
