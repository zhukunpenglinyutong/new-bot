import { z } from 'zod'
import { BotId } from './bot'
import { Flow } from './flow'

export const FollowUpCondition = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('github-release'),
    repository: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9\x2d]{0,38}\/[a-zA-Z0-9_\x2d][a-zA-Z0-9_.\x2d]{0,99}$/),
    tag: z.string().regex(/^[a-zA-Z0-9_\x2d][a-zA-Z0-9_.+\x2d]{0,119}$/),
  }),
  z.object({ kind: z.literal('time'), at: z.number().int().positive().max(8640000000000000) }),
  z.object({ kind: z.literal('task'), taskId: z.string().min(1).max(100) }),
])
export type FollowUpCondition = z.infer<typeof FollowUpCondition>

export const CollaborationSource = z.object({
  sourceSeq: z.number().int().positive(),
  clarificationSeqs: z.array(z.number().int().positive()).optional(),
})

const base = CollaborationSource.extend({
  isSourceDeleted: z.literal(true).optional(),
  id: z.string().min(1).max(100),
  from: BotId,
  to: BotId,
  createdAt: z.number(),
  updatedAt: z.number(),
  problem: z.string().optional(),
  request: z.string().trim().min(1).max(4000),
})

const FlowChange = base.extend({
  kind: z.literal('flow-change'),
  status: z.enum(['pending', 'running', 'applied', 'declined', 'failed']),
  flowName: z.string().trim().min(1).max(80),
  before: Flow.optional(),
  after: Flow.optional(),
  own: z.object({ before: Flow, after: Flow }).optional(),
})
export type FlowChange = z.infer<typeof FlowChange>

const FollowUp = base.extend({
  kind: z.literal('follow-up'),
  status: z.enum(['pending', 'declined', 'waiting', 'running', 'review', 'done', 'cancelled', 'failed']),
  title: z.string().trim().min(1).max(40),
  condition: FollowUpCondition,
  isRestored: z.literal(true).optional(),
  taskId: z.string().optional(),
  nextCheckAt: z.number().optional(),
  result: z.string().optional(),
})
export type FollowUp = z.infer<typeof FollowUp>

export const Collaboration = z.discriminatedUnion('kind', [FlowChange, FollowUp])
export const CollaborationStatus = z.union([FlowChange.shape.status, FollowUp.shape.status])
export type Collaboration = z.infer<typeof Collaboration>
