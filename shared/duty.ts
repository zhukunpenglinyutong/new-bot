import { z } from 'zod'
import { Cycle, quarterOf } from './okrCycle'
import { strings } from './strings'

export const MAX_RESPONSIBILITIES = 6
export const MAX_BOUNDARIES = 5
export const MAX_OBJECTIVES = 3
export const MAX_KEY_RESULTS = 4
export const MAX_REPORTS = 30 // of one key result; older ones drop off

/** One thing the bot does: when, what, and how it does it well enough to count. */
const Responsibility = z.object({
  when: z.string(), // 发版前, 每周一
  what: z.string(), // 整理发版说明，先给你看
  how: z.string(), // 从合并的 PR 里整理，你点头才贴出去
})

/** Something that is not the bot's job, and whose it is. */
export const Boundary = z.object({
  what: z.string(),
  owner: z.string(), // 开发自己; empty when it was never said
  botId: z.string().optional(), // when another bot has it
})
export type Boundary = z.infer<typeof Boundary>

export const Verdict = z.enum(['onTrack', 'atRisk', 'behind', 'met'])
export type Verdict = z.infer<typeof Verdict>

/** Where a key result stood when its bot reported it: in its own words, and as a share of the way there. */
export const Report = z.object({
  text: z.string(), // 本周 1/2, 上周 31%
  ratio: z.number().min(0).max(1),
  verdict: Verdict,
  note: z.string().optional(), // why, in a sentence
  at: z.number(),
})
export type Report = z.infer<typeof Report>

// a key result saved before reports were kept had only its latest, `progress`
const fromOldKeyResult = (raw: unknown) =>
  isRecord(raw) && !('reports' in raw) ? { ...raw, reports: raw.progress ? [raw.progress] : [] } : raw

const KeyResultFields = z.object({
  text: z.string(), // 每周 2 篇成稿交用户审
  window: z.string(), // 每周, 每篇, 到 12/31
  source: z.string(), // 我自己数, 用户周一发截图
  ask: z.string().optional(), // what the user is to do for it: 每次改完发版说明，把定稿发给它
  reports: z.array(Report), // oldest first; the last is where it stands
})
/** One check that an objective is reached: a number in a time window, and where that number comes from. */
export const KeyResult = z.preprocess(fromOldKeyResult, KeyResultFields)
export type KeyResult = z.infer<typeof KeyResultFields>

/** A result the bot is there to bring about, and the key results that tell when it has. */
export const Objective = z.object({ id: z.string(), name: z.string(), keyResults: z.array(KeyResult) })
export type Objective = z.infer<typeof Objective>

/** What the bot is to achieve in one cycle: the means to its duty, set only while OKR mode is on. */
export const Okr = z.object({ cycle: Cycle, objectives: z.array(Objective) })
export type Okr = z.infer<typeof Okr>

// a duty saved before OKR mode was its objectives: they become the OKR of the quarter it is read in
function fromOldPlan(raw: unknown) {
  if (!isRecord(raw) || !('objectives' in raw)) return raw
  const { objectives, outOfScope, ...rest } = raw
  const boundaries = Array.isArray(outOfScope) ? outOfScope.map((what) => ({ what, owner: '' })) : []
  const okr = Array.isArray(objectives) && objectives.length ? { cycle: quarterOf(Date.now()), objectives } : undefined
  return { ...rest, responsibilities: [], outOfScope: boundaries, okr }
}

const PlanFields = z.object({
  purpose: z.string(),
  responsibilities: z.array(Responsibility),
  outOfScope: z.array(Boundary),
  okr: Okr.optional(), // none while it has no objectives
})
/** What a duty card proposes: why the bot is there, what it does, what it leaves to others, and maybe its OKR. */
export const DutyPlan = z.preprocess(fromOldPlan, PlanFields)
export type DutyPlan = z.infer<typeof PlanFields>

const DutyFields = PlanFields.extend({
  version: z.number(), // 0: never agreed, only a purpose to start from
  reviewRoutineId: z.string().optional(), // its weekly review, once the user wanted one; the routine's switch turns it on and off
})
/** A bot's duty, what it works by. Changed only by the user agreeing to a card the bot shows. */
export const Duty = z.preprocess(fromOldPlan, DutyFields)
export type Duty = z.infer<typeof DutyFields>

export const dutyOf = (purpose: string): Duty => ({ purpose, responsibilities: [], outOfScope: [], version: 0 })

export function isDutyRequest(
  text: string,
  attachments: readonly unknown[] | undefined,
  quoteSeq: number | null | undefined,
  miniAppId: string | null | undefined,
): boolean {
  return text === strings().bot.duty.planStarter && !attachments?.length && quoteSeq == null && miniAppId == null
}

/** Where a key result stands: its last report. */
export const latestReport = (keyResult: KeyResult): Report | undefined => keyResult.reports.at(-1)

/** How far an OKR has come: the average of its key results' last reports, none counting as 0. */
export function okrRatio(okr: Okr): number {
  const keyResults = okr.objectives.flatMap((objective) => objective.keyResults)
  if (!keyResults.length) return 0
  return keyResults.reduce((sum, keyResult) => sum + (latestReport(keyResult)?.ratio ?? 0), 0) / keyResults.length
}

/** What propose_duty records, and the chat shows as a card: the duty it would become, what changed and why. */
export const DutyOffer = z.object({
  offer: z.string(),
  botId: z.string(), // whose duty: the main bot may propose another bot's
  baseVersion: z.number(), // once another version is agreed, the card is void
  plan: DutyPlan,
  changes: z.array(z.string()), // empty for a first version
  isReviewOn: z.boolean(), // as agreed in the chat; the card lets the user switch it before agreeing
})
export type DutyOffer = z.infer<typeof DutyOffer>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
