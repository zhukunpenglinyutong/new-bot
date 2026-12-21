import { z } from 'zod'

/** What a task has done so far, step by step: its live view in the panel. Kept in the database once it is recorded. */

export const TaskStep = z.discriminatedUnion('kind', [
  // one of its own tool calls, the run of a coding agent among them; target: the file, command or address it was given,
  // for run_coding_agent the agent's id; endedAt: null while it runs; error: why it failed
  z.object({
    kind: z.literal('tool'),
    at: z.number(),
    tool: z.string(),
    toolCallId: z.string().optional(),
    target: z.string().nullable(),
    endedAt: z.number().nullable(),
    error: z.string().nullable(),
  }),
  z.object({ kind: z.literal('action'), at: z.number(), text: z.string() }), // what the coding agent did: "Edit a.ts", a command
  z.object({ kind: z.literal('say'), at: z.number(), text: z.string(), isAgent: z.boolean() }), // a paragraph, clipped
  // the model, or the coding agent, thinking before it writes or acts; tokens: how far, when it says
  z.object({
    kind: z.literal('thinking'),
    at: z.number(),
    endedAt: z.number().nullable(),
    tokens: z.number().nullable(),
    isAgent: z.boolean(),
  }),
])
export type TaskStep = z.infer<typeof TaskStep>

export const TaskProcess = z.object({
  taskId: z.string(),
  steps: z.array(TaskStep),
  dropped: z.number(), // the oldest steps, left out to keep it small
})
export type TaskProcess = z.infer<typeof TaskProcess>

/** The coding agent a task handed work to last: who, on what model, in which session and directory. */
export const TaskAgent = z.object({
  id: z.string(),
  name: z.string(),
  model: z.string().nullable(), // null until it says, and for a CLI that never does
  sessionId: z.string().nullable(),
  dir: z.string(),
})
export type TaskAgent = z.infer<typeof TaskAgent>
