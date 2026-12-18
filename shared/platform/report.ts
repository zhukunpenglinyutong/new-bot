import { z } from 'zod'
import { DelegationStatus } from './delegation'

/** 组织周报：每周一 9:00（北京时间）给管理员一份上周的汇总，存 weekly_report、推 report.weekly。 */

export const WeeklyReport = z.object({
  weekOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), // the Monday that starts the week, Asia/Shanghai
  createdAt: z.string(), // ISO
  created: z.number().int().min(0), // delegations created that week
  byStatus: z.partialRecord(DelegationStatus, z.number().int().min(0)), // that week's delegations, by the status they are in now
  byUser: z.array(
    z.object({
      userId: z.string(),
      name: z.string(),
      sent: z.number().int().min(0),
      received: z.number().int().min(0),
      done: z.number().int().min(0), // approved ones among what they received
    }),
  ),
  medianHours: z.number().nullable(), // creation → final state, that week's concluded ones; null when none
  reworkRate: z.number().min(0).max(100), // reworkCount-ed deliveries over delivered ones, percentage points
  firstPassRate: z.number().min(0).max(100), // approved with no rework over approved, percentage points
  confirmationsAsked: z.number().int().min(0),
  medianAnswerMinutes: z.number().nullable(), // question → answer; null when none answered
  relays: z.number().int().min(0),
  topUsage: z.array(z.object({ userId: z.string(), name: z.string(), tokens: z.number().int().min(0) })),
})
export type WeeklyReport = z.infer<typeof WeeklyReport>
