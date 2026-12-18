import { z } from 'zod'
import { ModelChoice } from '../modelServices'
import { BotId } from '../bot'

/** 共享流程库：内容按版本不可变，更新 = 新版本；显示为「作者/流程名」。 */

export const FLOW_NAME_MAX = 40
export const FLOW_WHEN_MAX = 200
export const FLOW_STEP_MAX = 300
export const FLOW_STEPS_MAX = 20
export const FLOW_NOTE_MAX = 300
export const FLOW_NOTES_MAX = 10
export const FLOW_DEPENDENCY_MAX = 500

export const SharedFlowStatus = z.enum(['draft', 'pending', 'approved', 'rejected', 'retired'])
export type SharedFlowStatus = z.infer<typeof SharedFlowStatus>

export const SharedFlow = z.object({
  id: z.string(),
  authorUserId: z.string(),
  authorName: z.string(),
  name: z.string(),
  when: z.string(),
  dependencyNote: z.string().optional(), // the author declares what the steps need, so installers can degrade gracefully
  latestVersion: z.number().int().min(1), // the newest version visible to users (approved, or latest when review is off)
  latestPublishedAt: z.string(),
  installCount: z.number().int().min(0),
  myVersion: z.number().int().min(1).optional(), // the newest version any of my bots installed; absent: none of them has it
  status: SharedFlowStatus,
})
export type SharedFlow = z.infer<typeof SharedFlow>

export const SharedFlowVersion = z.object({
  flowId: z.string(),
  version: z.number().int().min(1),
  steps: z.array(z.string()),
  notes: z.array(z.string()),
  model: ModelChoice.optional().catch(undefined), // the author's own account; installers' tasks fall back to their main model
  publishedAt: z.string(),
  reviewerName: z.string().optional(), // who approved it, when the org reviews publications
})
export type SharedFlowVersion = z.infer<typeof SharedFlowVersion>

/** 安装登记：复制进本地 bot 并登记版本，从而能收到更新通知；卸载保留本地副本。 */
export const FlowInstall = z.object({
  flowId: z.string(),
  version: z.number().int().min(1),
  localBotId: BotId,
  installedAt: z.string(),
})
export type FlowInstall = z.infer<typeof FlowInstall>

export const SharedFlowDetail = z.object({
  flow: SharedFlow,
  versions: z.array(SharedFlowVersion),
  myInstalls: z.array(FlowInstall), // this user's bots that have it, and at which version
})
export type SharedFlowDetail = z.infer<typeof SharedFlowDetail>
