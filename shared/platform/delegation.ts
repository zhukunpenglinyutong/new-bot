import { z } from 'zod'

/** 委派：平台上的跨人任务请求。状态机与终态不可变对齐 A2A v1.0。
 * completed 是「已交付、等验收」，不是终态：验收通过 approved、关单 closed 才是终态；
 * 退回与转派都是重新派发，回到 pending 再走一遍送达、路由、开工。 */

export const DELEGATION_TITLE_MAX = 40 // as start_task's
export const DELEGATION_INSTRUCTION_MAX = 4000
export const DELEGATION_STATUS_MAX = 200
export const DELEGATION_RESULT_MAX = 2000 // as taskResultChars' default
export const DELEGATION_ATTACHMENTS_MAX = 10 // as attachmentsPerMessage's default
export const DELEGATION_QUESTION_MAX = 200
export const DELEGATION_ANSWER_MAX = 100

export const DelegationStatus = z.enum([
  'pending', // created (or reworked/relayed): waiting for the receiver to come online
  'accepted', // received; the receiving main bot is routing (or the local task is queued)
  'running', // a local Task is on it
  'completed', // delivered, awaiting the sender's verdict: approve, rework, or close
  'approved', // final: the sender accepted the delivery
  'closed', // final: the sender closed it, or the acceptance window ran out
  'failed', // final
  'rejected', // final: refused by the receiver or the system
  'canceled', // final: the sender withdrew it
  'expired', // final: not accepted within delegationExpiryHours
])
export type DelegationStatus = z.infer<typeof DelegationStatus>

const DELEGATION_FINAL: readonly DelegationStatus[] = [
  'approved',
  'closed',
  'failed',
  'rejected',
  'canceled',
  'expired',
]

export const isDelegationFinal = (status: DelegationStatus) => DELEGATION_FINAL.includes(status)

/** Where a status may go next; everything else the server refuses, and a final status accepts nothing. */
const NEXT: Record<DelegationStatus, readonly DelegationStatus[]> = {
  pending: ['accepted', 'rejected', 'failed', 'canceled', 'expired'], // failed: the receiver was disabled while queued
  accepted: ['running', 'rejected', 'failed', 'canceled'], // the sender withdraws while the main bot is routing
  running: ['completed', 'failed', 'canceled'], // the sender withdraws mid-run; the receiver stops the local task
  completed: ['approved', 'pending', 'closed'], // approve, rework (back to pending for another round), close
  approved: [],
  closed: [],
  failed: [],
  rejected: [],
  canceled: [],
  expired: [],
}

export const canTransitionDelegation = (from: DelegationStatus, to: DelegationStatus) => NEXT[from].includes(to)

/** 同一状态的重写只放行进度：一轮 running 里 set_status 的进度重新上报，执行者随改派更新。结论一律走 /result。 */
const PROGRESS_PATCH_KEYS: readonly string[] = ['statusText', 'executorBotId', 'executorBotName']
export const isProgressPatch = (patch: Record<string, unknown>) => {
  const keys = Object.keys(patch).filter((key) => patch[key] !== undefined)
  return keys.length > 0 && keys.every((key) => PROGRESS_PATCH_KEYS.includes(key))
}

export const DelegationAttachment = z.object({
  fileId: z.string(),
  name: z.string(),
  size: z.number().int().min(0),
  type: z.string(), // extension without the dot, lowercase; '' when the name has none
})
export type DelegationAttachment = z.infer<typeof DelegationAttachment>

/** 一轮交付：每交付一次追加一条，验收裁决与退回说明都留在那一轮上。 */
export const DelegationDelivery = z.object({
  round: z.number().int().min(1),
  resultText: z.string().max(DELEGATION_RESULT_MAX),
  attachments: z.array(DelegationAttachment),
  verdict: z.enum(['awaiting', 'approved', 'reworked', 'closed']),
  reworkNote: z.string().max(DELEGATION_STATUS_MAX).optional(), // why the sender sent it back; required on a rework
  at: z.string(), // ISO
})
export type DelegationDelivery = z.infer<typeof DelegationDelivery>

/** 执行中的一条确认：执行方的 Bot 问发起方一句，答复回到正在跑的任务里。 */
export const DelegationConfirmation = z.object({
  id: z.string(),
  delegationId: z.string(),
  question: z.string().min(1).max(DELEGATION_QUESTION_MAX),
  options: z.array(z.string().min(1).max(DELEGATION_ANSWER_MAX)).min(2).max(4), // the suggested one first
  answer: z.string().max(DELEGATION_ANSWER_MAX).optional(), // absent while waiting
  status: z.enum(['waiting', 'answered', 'expired']),
  createdAt: z.string(),
  deadlineAt: z.string(), // askTimeoutMinutes after createdAt; answering past it is a 409
})
export type DelegationConfirmation = z.infer<typeof DelegationConfirmation>

export const Delegation = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), // it names a folder under uploads/platform/; keep it path-safe
  orgId: z.string(),
  fromUserId: z.string(),
  fromUserName: z.string(),
  fromBotName: z.string().optional(), // the bot the sender spoke as, shown to the receiver
  toUserId: z.string(),
  toBotId: z.string().optional(), // a platformBotId; absent: the receiver's default receiving card
  executorBotId: z.string().optional(), // the actual runner, once the main bot has routed
  executorBotName: z.string().optional(),
  title: z.string(),
  instruction: z.string(),
  attachments: z.array(DelegationAttachment),
  resultAttachments: z.array(DelegationAttachment).optional(), // files the executor shared back, latest round
  deadlineAt: z.string().optional(), // ISO; after it the receiver is reminded, the sender's board shows 已逾期
  status: DelegationStatus,
  statusText: z.string().max(DELEGATION_STATUS_MAX).optional(),
  resultText: z.string().max(DELEGATION_RESULT_MAX).optional(), // the latest round's conclusion
  rejectReason: z.string().optional(), // a rejected delegation says why (the receiver, or the system)
  failureReason: z.string().optional(), // a failed one too (the task, a stop, a restart, a disabling)
  createdAt: z.string(),
  dispatchedAt: z.string().optional(), // this dispatch: refreshed on create, rework, relay; stalePending compares it
  acceptedAt: z.string().optional(),
  completedAt: z.string().optional(), // when it reached a final state
  reworkCount: z.number().int().min(0).optional(), // times the sender sent it back; round = reworkCount + 1
  relayFrom: z.object({ userId: z.string(), userName: z.string() }).optional(), // the receiver it was relayed away from
  deliveries: z.array(DelegationDelivery).optional(), // the delivery timeline, first round first
  confirmations: z.array(DelegationConfirmation).optional(), // the questions asked mid-run and their answers
})
export type Delegation = z.infer<typeof Delegation>

/** The statuses a board's 我收到的 filter offers before its task is over. */
const DELEGATION_OPEN: readonly DelegationStatus[] = ['pending', 'accepted', 'running']
export const isDelegationOpen = (status: DelegationStatus) => DELEGATION_OPEN.includes(status)
