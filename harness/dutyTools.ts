import { type ToolSet, tool } from 'ai'
import { z } from 'zod'
import type { Entry, HarnessEvent } from '../shared/bridge'
import {
  isDutyRequest,
  MAX_BOUNDARIES,
  MAX_KEY_RESULTS,
  MAX_OBJECTIVES,
  MAX_REPORTS,
  MAX_RESPONSIBILITIES,
  type Okr,
  Report,
  Verdict,
} from '../shared/duty'
import { type Cycle, cycleDays, daysLeft, MAX_CYCLE_DAYS, MIN_CYCLE_DAYS, quarterOf } from '../shared/okrCycle'
import { strings } from '../shared/strings'
import { checkOwner } from './checkOwner'
import { offerDuty } from './duty'
import type { Store } from './store'
import { line, OptionalId } from './toolInputs'

interface DutyToolsContext {
  botId: string
  store: Store
  emit: (event: HarnessEvent) => void
  isOkrOn: boolean
  isPlanningSelf?: boolean
}

const ResponsibilityInput = z.object({
  when: line(20).describe('什么时候做：发版前、每周一、用户交代时'),
  what: line(60).describe('做什么，一句话'),
  how: line(120).describe('怎么做才算数：做到什么程度、交给谁、什么时候交'),
})

const BoundaryInput = z.object({
  what: line(60).describe('不归你管的事'),
  owner: line(40).describe('归谁：用户自己、开发……；归另一个 Bot 就写它的名字'),
  botId: OptionalId.describe('归另一个 Bot 才填它的 id'),
})

const KeyResultInput = z.object({
  text: line(200).describe('验收指标：带数字、能核对，如「每周 2 篇成稿交用户审」「平均读完率 40%」'),
  window: line(40).describe('时间窗：每周、每篇、每天，或「到 2026-12-31」'),
  source: line(80).describe('数从哪来：你自己数，或谁、什么时候、怎么给（如「用户每周一发后台截图」）'),
  ask: line(100).optional().describe('要用户做的事才填，如「每次改完发版说明，把定稿发给你」'),
})

const ObjectiveInput = z.object({
  name: line(80).describe('目标：要的结果，不是动作。「公众号每周稳定更新」，不是「写稿」'),
  keyResults: z.array(KeyResultInput).min(1).max(MAX_KEY_RESULTS),
})

const OkrInput = z.object({
  start: z.iso
    .date()
    .optional()
    .describe('周期第一天，如 2026-12-01；不填：现在的 OKR 还没到期就沿用它的周期，否则是这个季度'),
  end: z.iso.date().optional().describe('周期最后一天，和 start 一起填或一起不填'),
  objectives: z.array(ObjectiveInput).min(1).max(MAX_OBJECTIVES),
})

const dutyInput = {
  purpose: line(200).describe('为什么有你：一句话，说要的结果'),
  responsibilities: z.array(ResponsibilityInput).min(1).max(MAX_RESPONSIBILITIES).describe('你负责的事'),
  outOfScope: z.array(BoundaryInput).max(MAX_BOUNDARIES).default([]).describe('不归你管的事，和归谁'),
  changes: z.array(line(200)).max(8).default([]).describe('改已有职责时：每条写改了什么、为什么；第一次定就不填'),
  botId: OptionalId.describe('给别的 Bot 定职责才填它的 id，只有主 Bot 能填；不填就是你自己'),
}

const OkrDutyInput = z.object({
  ...dutyInput,
  okr: OkrInput.optional().describe('这一期的 OKR：用户要定或要改 OKR 时才填，写完整的一份；不填就是 OKR 不变'),
  review: z.boolean().optional().describe('每周复盘：用户要开就 true、要关就 false；没提就不填，保持现在的'),
})
type OkrDutyInput = z.infer<typeof OkrDutyInput>

/** What a bot does about its duty in its chat: propose a new version on a card the user decides on, report progress. */
export function dutyTools({ botId, store, emit, isOkrOn, isPlanningSelf }: DutyToolsContext): ToolSet {
  const proposeDuty = (input: OkrDutyInput) => {
    const { purpose, responsibilities, outOfScope, okr, changes, review, botId: owner = botId } = input
    if (isPlanningSelf && owner !== botId) throw new Error('本轮只给你自己起草职责，不填 botId')
    checkOwner(store, botId, owner, '给别的 Bot 定职责')
    for (const boundary of outOfScope) if (boundary.botId) checkBot(store, boundary.botId)
    const current = store.get().bots[owner]?.duty.okr
    const plan = { purpose, responsibilities, outOfScope, okr: okr && { ...okr, cycle: cycleOf(okr, current) } }
    return {
      ...offerDuty(store, owner, plan, changes, review ?? isReviewOn(store, owner)),
      note: '职责卡已经显示在聊天里。用一两句话请用户看一下，点「定下来」或者告诉你要改哪里；不要说已经定好了。',
    }
  }
  const description = (extra: string) =>
    `用户要规划、起草或调整职责时，调用本工具出一张可确认的职责卡（为什么有你、你负责的事、不归你管的事${extra}）。用已有对话和工作记录起草，不用先问一遍。用户点了「定下来」才生效。改已有职责时也写完整的一份，没改的照抄。`

  if (!isOkrOn || isPlanningSelf)
    return {
      propose_duty: tool({
        description: description(''),
        inputSchema: z.object(dutyInput),
        execute: async (input) => proposeDuty(input),
      }),
    }
  return {
    propose_duty: tool({
      description: description('；要定或改 OKR 时加上 okr'),
      inputSchema: OkrDutyInput,
      execute: async (input) => proposeDuty(input),
    }),
    report_progress: tool({
      description: '更新你一条 KR 的进度：复盘时、用户报了数、或者你自己数清楚了的时候用，不用问用户。',
      inputSchema: z.object({
        objectiveId: z.string().describe('目标的 id，见「你的职责」'),
        keyResult: z.number().int().min(1).max(MAX_KEY_RESULTS).describe('第几条 KR，从 1 数'),
        text: line(40).describe('现在的数，带上时间，如「本周 1/2」「上周 31%」'),
        ratio: Report.shape.ratio.describe('完成了几成，0 到 1；越小越好的指标（如改动不超过三成）做到了就填 1'),
        verdict: Verdict.describe(
          'onTrack：照这个速度能达成；atRisk：可能达不成，要留意；behind：照现在达不成；met：已经达成',
        ),
        note: line(100).optional().describe('为什么是这个状态，一句话；状态变了时要写'),
      }),
      execute: async ({ objectiveId, keyResult, text, ratio, verdict, note }) => {
        const { duty } = store.get().bots[botId]
        const objective = duty.okr?.objectives.find((candidate) => candidate.id === objectiveId)
        if (!duty.okr || !objective?.keyResults[keyResult - 1])
          throw new Error(`没有目标 ${objectiveId} 的第 ${keyResult} 条 KR`)
        if (!daysLeft(duty.okr.cycle, Date.now())) throw new Error('这一期 OKR 已经到期，不再报进度：请用户定下一期')
        const report = { text, ratio, verdict, note, at: Date.now() }
        const objectives = duty.okr.objectives.map((candidate) =>
          candidate.id === objectiveId
            ? {
                ...candidate,
                keyResults: candidate.keyResults.map((each, index) =>
                  index === keyResult - 1 ? { ...each, reports: [...each.reports, report].slice(-MAX_REPORTS) } : each,
                ),
              }
            : candidate,
        )
        const next = { ...duty, okr: { ...duty.okr, objectives } }
        store.updateBot(botId, { duty: next })
        emit({ kind: 'duty', botId, duty: next })
        return { updated: `${objective.name} 第 ${keyResult} 条：${text}` }
      },
    }),
  }
}

export function dutyRequest(inputs: Entry[]) {
  const [input] = inputs
  if (
    inputs.length !== 1 ||
    input.kind !== 'user' ||
    !isDutyRequest(input.text, input.attachments, input.quote?.seq, input.miniApp?.id)
  )
    return
  return {
    reminder:
      '（系统记录）本轮尚未生成职责卡，刚才的文字没有发给用户。请根据已有信息直接调用 propose_duty 给自己出卡。确实无法确定任何一项日常职责时，用 ask_user 问一个关键问题。',
    missing: strings().harness.duty.noProposal,
  }
}

function cycleOf({ start, end }: { start?: string; end?: string }, current: Okr | undefined): Cycle {
  const now = Date.now()
  if (!start && !end) return current && daysLeft(current.cycle, now) ? current.cycle : quarterOf(now)
  if (!start || !end) throw new Error('start 和 end 要一起填，或者都不填')
  const cycle = { start, end }
  if (end < start || cycleDays(cycle) < MIN_CYCLE_DAYS || cycleDays(cycle) > MAX_CYCLE_DAYS)
    throw new Error(`周期要 ${MIN_CYCLE_DAYS} 天到 ${MAX_CYCLE_DAYS} 天，end 不能早于 start`)
  if (!daysLeft(cycle, now)) throw new Error('这个周期已经过去了：end 要在今天或之后')
  return cycle
}

function checkBot(store: Store, id: string) {
  if (!store.get().roster.includes(id)) throw new Error(`没有 id 为 ${id} 的 Bot`)
}

function isReviewOn(store: Store, botId: string): boolean {
  const { duty, routines } = store.get().bots[botId]
  return routines.some((routine) => routine.id === duty.reviewRoutineId && routine.isEnabled)
}
