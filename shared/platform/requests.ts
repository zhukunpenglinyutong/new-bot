import { z } from 'zod'
import { strings } from '../strings'
import { BotId, Shape, PALETTE } from '../bot'
import { ModelChoice } from '../modelServices'
import {
  DELEGATION_ANSWER_MAX,
  DELEGATION_ATTACHMENTS_MAX,
  DELEGATION_INSTRUCTION_MAX,
  DELEGATION_QUESTION_MAX,
  DELEGATION_RESULT_MAX,
  DELEGATION_STATUS_MAX,
  DELEGATION_TITLE_MAX,
} from './delegation'
import { BIO_MAX, ExposureItem } from './exposure'
import { CardCapabilities } from './botCard'
import {
  FLOW_DEPENDENCY_MAX,
  FLOW_NAME_MAX,
  FLOW_NOTE_MAX,
  FLOW_NOTES_MAX,
  FLOW_STEP_MAX,
  FLOW_STEPS_MAX,
  FLOW_WHEN_MAX,
} from './sharedFlow'

/** REST 请求体与关键响应的 schema：桌面端发出前解析一次，服务端进门再解析一次。 */

/** UTC ISO 8601 带毫秒，协议里的时间一律用它。 */
const Iso = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'not an ISO 8601 date')

/** 准入申请的设备码：客户端生成的一次性口令（32B 的 hex），服务端只存其哈希。 */
export const DeviceCode = z.string().regex(/^[0-9a-f]{64}$/)

export const AdmitMode = z.enum(['open', 'approval'])
export type AdmitMode = z.infer<typeof AdmitMode>

export const ApplyInput = z.object({
  platformUsername: z.string().trim().min(1).max(40),
  deviceCode: DeviceCode,
  bots: z.array(ExposureItem).min(1).max(200),
})
export type ApplyInput = z.infer<typeof ApplyInput>

export type ApplyResponse =
  | { kind: 'license'; license: string; userId: string }
  | { kind: 'pending'; applicationId: string }
  | { kind: 'rejected'; reason: string } // only from the poll, after an admin said no

export const ApplyResponseSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('license'), license: z.string(), userId: z.string() }),
  z.object({ kind: z.literal('pending'), applicationId: z.string() }),
  z.object({ kind: z.literal('rejected'), reason: z.string() }),
])

export const ApplyPoll = z.object({
  status: z.enum(['pending', 'approved', 'rejected']),
  license: z.string().optional(),
  userId: z.string().optional(),
  reason: z.string().optional(),
})
export type ApplyPoll = z.infer<typeof ApplyPoll>

/** 清单同步：发布/更新名片都走这里；localBotId 在路径里，凭许可补出 userId 维度。 */
export const CardInput = z.object({
  name: z.string().trim().min(1).max(40),
  shape: Shape,
  color: z.string().refine((value) => PALETTE.some((color) => color.value === value)),
  bio: z.string().trim().max(BIO_MAX),
  isDefaultReceiving: z.boolean(),
  capabilities: CardCapabilities,
  clientVersion: z.string().max(40),
})
export type CardInput = z.infer<typeof CardInput>

export const DelegationInput = z.object({
  toUserId: z.string().min(1),
  toBotId: z.string().optional(), // a platformBotId; absent: the receiver's default receiving card
  title: z.string().trim().min(1).max(DELEGATION_TITLE_MAX),
  instruction: z.string().trim().min(1).max(DELEGATION_INSTRUCTION_MAX),
  attachmentIds: z.array(z.string()).max(DELEGATION_ATTACHMENTS_MAX),
  deadlineAt: Iso.refine((value) => Date.parse(value) > Date.now(), {
    error: () => strings().platform.compose.deadlineFuture,
  }).optional(),
})
export type DelegationInput = z.infer<typeof DelegationInput>

/** 接收方写的状态更新：受理、进度、改派、拒绝、失败（含中止）。终态之外的迁移由服务端拒绝。 */
export const DelegationStatusInput = z.object({
  status: z.enum(['accepted', 'running', 'failed', 'rejected']),
  statusText: z.string().max(DELEGATION_STATUS_MAX).optional(),
  rejectReason: z.string().max(DELEGATION_STATUS_MAX).optional(),
  failureReason: z.string().max(DELEGATION_STATUS_MAX).optional(), // why it failed: the task, a stop, a restart
  executorBotId: z.string().optional(), // the main bot's routing decision, shown as 实际执行 to the sender
})
export type DelegationStatusInput = z.infer<typeof DelegationStatusInput>

export const DelegationResultInput = z.object({
  resultText: z.string().max(DELEGATION_RESULT_MAX),
  resultAttachmentIds: z.array(z.string()).max(DELEGATION_ATTACHMENTS_MAX),
})
export type DelegationResultInput = z.infer<typeof DelegationResultInput>

/** 发起方的裁决：退回必填说明。 */
export const DelegationReworkInput = z.object({
  note: z.string().trim().min(1).max(DELEGATION_STATUS_MAX),
})
export type DelegationReworkInput = z.infer<typeof DelegationReworkInput>

/** 接收方转派：从名录里另选一个人，可不点名到具体 Bot。 */
export const DelegationRelayInput = z.object({
  toUserId: z.string().min(1),
  toBotId: z.string().optional(),
})
export type DelegationRelayInput = z.infer<typeof DelegationRelayInput>

/** 执行中确认：一句问题加 2–4 个可选回答，Bot 建议的排第一。 */
export const DelegationConfirmationInput = z.object({
  question: z.string().trim().min(1).max(DELEGATION_QUESTION_MAX),
  options: z.array(z.string().trim().min(1).max(DELEGATION_ANSWER_MAX)).min(2).max(4),
})
export type DelegationConfirmationInput = z.infer<typeof DelegationConfirmationInput>

export const DelegationConfirmationAnswerInput = z.object({
  answer: z.string().trim().min(1).max(DELEGATION_ANSWER_MAX),
})
export type DelegationConfirmationAnswerInput = z.infer<typeof DelegationConfirmationAnswerInput>

export const SharedFlowInput = z.object({
  name: z.string().trim().min(1).max(FLOW_NAME_MAX),
  when: z.string().trim().min(1).max(FLOW_WHEN_MAX),
  steps: z.array(z.string().trim().min(1).max(FLOW_STEP_MAX)).min(1).max(FLOW_STEPS_MAX),
  notes: z.array(z.string().trim().min(1).max(FLOW_NOTE_MAX)).max(FLOW_NOTES_MAX),
  dependencyNote: z.string().trim().max(FLOW_DEPENDENCY_MAX).optional(),
  model: ModelChoice.optional(),
})
export type SharedFlowInput = z.infer<typeof SharedFlowInput>

export const FlowVersionInput = SharedFlowInput.omit({ name: true, when: true, dependencyNote: true })
export type FlowVersionInput = z.infer<typeof FlowVersionInput>

export const FlowInstallInput = z.object({
  localBotId: BotId,
  version: z.number().int().min(1),
})
export type FlowInstallInput = z.infer<typeof FlowInstallInput>

export const USAGE_ROWS_MAX = 500 // one report's limit; a longer one goes out in several

/** Usage as a member reports it, opt-in (off by default); call-level detail never leaves the computer. A row is a day's running total so far (day by the org's timezone), and reporting the same key again only raises it, so a report sent again counts nothing twice. */
export const UsageInput = z.object({
  rows: z
    .array(
      z.object({
        day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "day is YYYY-MM-DD in the org's timezone"),
        botId: z.string().max(64).optional(),
        model: z.string().max(120), // part of the rollup primary key; unbounded keys are a memory leak
        input: z.number().int().min(0),
        cached: z.number().int().min(0),
        output: z.number().int().min(0),
        runs: z.number().int().min(1),
      }),
    )
    .max(USAGE_ROWS_MAX),
})
export type UsageInput = z.infer<typeof UsageInput>

export const NoticeInput = z.object({
  title: z.string().trim().min(1).max(100),
  text: z.string().trim().min(1).max(2000),
})
export type NoticeInput = z.infer<typeof NoticeInput>
