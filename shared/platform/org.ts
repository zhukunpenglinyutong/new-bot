import { z } from 'zod'
import { BotCard } from './botCard'
import { AdmitMode } from './requests'

/** 组织设置与我在平台的身份。org 是数据层租户概念，不对用户呈现；单部署单 org。 */

const EXPIRY_HOURS_DEFAULT = 24
const FILE_MEGABYTES_DEFAULT = 20 // as attachmentMegabytes' default
const FILES_PER_DELEGATION_DEFAULT = 10 // as attachmentsPerMessage's default
const QUOTA_GIGABYTES_DEFAULT = 50
const ACCEPTANCE_DAYS_DEFAULT = 7 // delivered work waits this long for a verdict, then closes itself
const MAX_REWORKS_DEFAULT = 3
const ASK_TIMEOUT_MINUTES_DEFAULT = 30 // how long confirm_with_sender waits for the sender
const ASKS_PER_DELEGATION_DEFAULT = 5

/** 服务端与控制台读写的一份设置；客户端经 /v1/me 读到它，用于平台任务的工具裁剪等。 */
export const OrgSettings = z.object({
  admitMode: AdmitMode,
  delegationExpiryHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30),
  flowReview: z.boolean(),
  minClientVersion: z.string(), // '' = none; a lower client gets 426 with a readable message
  allowTaskCommands: z.boolean(), // org-wide default for platform tasks' run_command / fetch_url; per-bot overrides it
  fileMegabytes: z.number().int().min(1).max(200),
  filesPerDelegation: z.number().int().min(1).max(50),
  quotaGigabytes: z.number().int().min(1).max(1000),
  acceptanceDays: z.number().int().min(1).max(90), // a delivery un-verdicted this long auto-closes
  maxReworks: z.number().int().min(0).max(20),
  askTimeoutMinutes: z
    .number()
    .int()
    .min(1)
    .max(24 * 60),
  asksPerDelegation: z.number().int().min(0).max(20),
})
export type OrgSettings = z.infer<typeof OrgSettings>

export const ORG_SETTINGS_DEFAULTS: OrgSettings = {
  admitMode: 'approval',
  delegationExpiryHours: EXPIRY_HOURS_DEFAULT,
  flowReview: false,
  minClientVersion: '',
  allowTaskCommands: false,
  fileMegabytes: FILE_MEGABYTES_DEFAULT,
  filesPerDelegation: FILES_PER_DELEGATION_DEFAULT,
  quotaGigabytes: QUOTA_GIGABYTES_DEFAULT,
  acceptanceDays: ACCEPTANCE_DAYS_DEFAULT,
  maxReworks: MAX_REWORKS_DEFAULT,
  askTimeoutMinutes: ASK_TIMEOUT_MINUTES_DEFAULT,
  asksPerDelegation: ASKS_PER_DELEGATION_DEFAULT,
}

export const MeView = z.object({
  userId: z.string(),
  name: z.string(),
  role: z.enum(['admin', 'user']),
  orgName: z.string(), // the org's display name, shown on the home tab
  org: OrgSettings,
  cards: z.array(BotCard), // every card of mine, removed ones included: the client diffs them to reconcile
})
export type MeView = z.infer<typeof MeView>
