import type { Entry, HarnessEvent } from '../shared/bridge'
import {
  type Boundary,
  type Duty,
  type DutyOffer,
  type DutyPlan,
  type KeyResult,
  latestReport,
  MAX_BOUNDARIES,
  MAX_RESPONSIBILITIES,
  type Okr,
} from '../shared/duty'
import { type Cycle, cycleLabel, daysLeft } from '../shared/okrCycle'
import { newId } from '../shared/newId'
import { strings } from '../shared/strings'
import { TIMEZONE } from '../shared/timezone'
import { patchRoutine, updateRoutines } from './routines'
import type { Store } from './store'
import type { BotBrain, EntryInput } from './types'

const REVIEW_CRON = '0 9 * * 1'

const REVIEW_PROMPT = [
  '对照你的 OKR 做一次每周复盘。OKR 已经到期或还没有时，不用逐条核对，用一两句提醒用户定下一期就行。',
  '1. 逐条 KR：用 search_history 和 read_history 查上周一到今天的聊天和任务结论，判断正常、有风险、落后还是已达成，写出现在的数，附上作证据的 ref。拿不到的数，写明要用户给什么。',
  '2. 列出这一周做过、但不服务任何 O 的事（同类做了几次），和用户纠正过你的地方。',
  '3. 最后写「建议改的」：加、改、提高、去掉哪条 KR 或哪个 O，每条写为什么；没有就写「不用改」。',
].join('\n')

const DRAFT_DUTY = [
  '用户要规划、起草或补全职责时，先看已有分工、对话和摘要、记忆、流程、例行任务和做过的事。需要核实过往约定时，用 search_history 查自己的聊天，用 read_history 看原话。以用户最近明确的要求为准。',
  '能确定一件日常负责的事，就在本轮直接调用 propose_duty 出卡，让用户在卡上确认。不要先逐项提问、征求起草许可或开后台任务。',
  `用一句话写为什么有你（用户要的结果）。每件事写清什么时候做、做什么、怎么做才算数，最多 ${MAX_RESPONSIBILITIES} 件。不归你管的事写明归谁，最多 ${MAX_BOUNDARIES} 件，不确定的先留空。不要把一次性委托当成长期授权，也不要编造频率、指标或负责人。`,
  '无法确定任何一件日常职责时，才用 ask_user 询问，一次只问一个关键问题。用户回答后能起草就立刻出卡。用户明确想先讨论时按他的节奏来。',
].join('\n')

const OKR_STEPS = [
  '用户想给你定 OKR（比如说「定一下 OKR」「起草这一期的目标」）时，按下面的步骤来；聊到你负责的事有明确的结果要追时，可以提一句要不要定，用户说不用就不再提：',
  '1. 问用户这一期最想要你做到什么结果，写成目标（O）：要结果，不要动作（「写稿」是做法，「公众号每周稳定更新」才是目标）。一句话里有两个结果就拆成两个目标，最多 3 个。',
  '2. 每个目标给 1–4 条验收指标（KR）的建议，请用户改数字：每条都要有数字和时间窗（每周、每篇、到某天）。用户说得笼统的（「写得有意思」），换成看得见的结果（「平均读完率 40%」「用户改动不超过三成」）。',
  '3. 你拿不到的数（后台数据、别人的反馈），问清谁给、什么时候给，写进这条 KR 的来源；要用户做的事写进它的 ask。',
  '4. 周期默认这个季度；用户想按月、或到某一天为止，照他说的填 start 和 end（2 周到半年）。',
  '5. 问要不要每周复盘：开了每周一 9:00 对照 KR 总结一次。',
  '6. 用 propose_duty 出卡：职责部分照抄现在的，加上 okr。一次只问一两个问题。',
].join('\n')

/**
 * The 你的职责 section of a bot's prompt. Its chat is also told how to settle a duty not agreed yet, and while OKR mode is
 * on, how to set an OKR it has none for; its tasks are not.
 */
export function dutyText(bot: BotBrain, isChat: boolean, isOkrOn: boolean): string {
  const { duty } = bot
  const purpose = duty.purpose && `为什么有你：${duty.purpose}`
  if (!duty.version)
    return [
      purpose,
      '职责还没和用户定下来。',
      ...(isChat ? ['用户在聊别的事就照常做，聊完可以提一句要不要定职责。用户说先不定就不要再提。', DRAFT_DUTY] : []),
    ]
      .filter(Boolean)
      .join('\n')
  return [
    `第 ${duty.version} 版，用户确认过。`,
    purpose,
    ...(!duty.responsibilities.length && isChat
      ? ['你负责哪几件事还没写进职责。聊完手上的事可以提一句要不要补上。', DRAFT_DUTY]
      : []),
    ...(duty.responsibilities.length ? ['你负责的事：'] : []),
    ...duty.responsibilities.map(({ when, what, how }) => `- ${when}：${what}（${how}）`),
    duty.outOfScope.length ? `不归你管：${duty.outOfScope.map(boundaryText).join('；')}` : '',
    ...(isOkrOn ? okrLines(bot, isChat) : []),
  ]
    .filter(Boolean)
    .join('\n')
}

const boundaryText = ({ what, owner, botId }: Boundary) =>
  [what, owner && `归${owner}`, botId && `[${botId}]`].filter(Boolean).join('，')

function okrLines({ duty, routines }: BotBrain, isChat: boolean): string[] {
  const { okr } = duty
  const steps = isChat ? [OKR_STEPS] : []
  if (!okr) return ['还没有 OKR。', ...steps]
  if (!daysLeft(okr.cycle, Date.now())) return [`${cycleText(okr.cycle)}的 OKR 已经到期。`, ...steps]
  const review = routines.find((routine) => routine.id === duty.reviewRoutineId)
  return [
    `OKR，${cycleText(okr.cycle)}：`,
    ...okr.objectives.flatMap((objective, index) => [
      `O${index + 1} [${objective.id}] ${objective.name}`,
      ...objective.keyResults.map((keyResult, number) => `  KR${number + 1}. ${keyResultLine(keyResult)}`),
    ]),
    `每周复盘：${review?.isEnabled ? `开着（[${review.id}]，每周一 9:00）` : '没开'}`,
  ]
}

const cycleText = (cycle: Cycle) => `${cycleLabel(cycle)}（${cycle.start} 到 ${cycle.end}）`

const VERDICT_WORDS = { met: '达成', onTrack: '正常', atRisk: '有风险', behind: '落后' } as const

function keyResultLine(keyResult: KeyResult): string {
  const report = latestReport(keyResult)
  const now = report ? `现在 ${report.text}，${VERDICT_WORDS[report.verdict]}` : '还没报过进度'
  return `${keyResult.text}（${keyResult.window}；数来自：${keyResult.source}）—— ${now}`
}

/** How the chat works with its duty, and while OKR mode is on, with its OKR. */
export const dutyRules = (isOkrOn: boolean) => [
  '- 职责：做事前想清楚它是你负责的哪件事，照那件事「怎么做」的要求做。归别的 Bot 管的，start_task 派给它；不在职责里的，先做，告诉用户这不在职责里；同类的事多了，提议加进职责。',
  '- 起草或改职责只用 propose_duty。只有本轮 propose_duty 成功返回后才能说已出卡，文字和表格不能代替卡片。调用失败就按报错修正重试，仍失败就说清原因。出卡后简短请用户查看，不重复整份内容或报内部编号。用户点了「定下来」才算生效，收到确认前不要说已保存。',
  '- 改已有职责时写完整的一份，changes 里逐条写改了什么、为什么，没改的照抄。用户纠正你的职责（「这不归你管」「以后这也归你」）时，提议改。',
  ...(isOkrOn
    ? [
        '- OKR：做事前想清楚它推哪条 KR，交之前按 KR 自查。某条 KR 一直轻松达成或连着没达成时，用 propose_duty 提议改。',
        '- KR 有了新的数，用 report_progress 更新，不用问用户。收到「每周复盘」例行任务的结论：逐条用 report_progress 更新进度，用两三句告诉用户结论；结论里有建议改的，用 propose_duty 出卡。',
      ]
    : []),
]

/** An OKR as the bot writes it: its objectives get ids once offered, and its key results no reports yet. */
interface NewOkr {
  cycle: Cycle
  objectives: { name: string; keyResults: Omit<KeyResult, 'reports'>[] }[]
}

/** A plan as the bot writes it. Without an OKR, the one the duty has stays: OKR mode may be off, or it is not changing. */
type NewPlan = Omit<DutyPlan, 'okr'> & { okr?: NewOkr }

/** What propose_duty records, and the chat shows as a card: the whole duty `plan` would make `botId`'s. */
export function offerDuty(
  store: Store,
  botId: string,
  plan: NewPlan,
  changes: string[],
  isReviewOn: boolean,
): DutyOffer {
  const current = brainOf(store, botId).duty
  const okr = plan.okr && withIds(plan.okr, current.okr)
  return { offer: newId('d'), botId, baseVersion: current.version, plan: { ...plan, okr }, changes, isReviewOn }
}

const withIds = ({ cycle, objectives }: NewOkr, current: Okr | undefined): Okr => ({
  cycle,
  objectives: objectives.map((objective) => ({
    id: current?.objectives.find((existing) => existing.name === objective.name)?.id ?? newId('o'),
    name: objective.name,
    keyResults: objective.keyResults.map((keyResult) => ({ ...keyResult, reports: [] })),
  })),
})

/**
 * The user's answer to a duty card in `chatBotId`'s chat. Agreed, the card's plan becomes the next version of the duty,
 * keeping the progress of key results it words the same, and the weekly review is switched as the card was left.
 * Throws a readable reason when the card is void: answered, replaced by a newer one for the same bot, or out of date.
 */
export function answerDutyOffer(
  store: Store,
  emit: (event: HarnessEvent) => void,
  chatBotId: string,
  offerId: string,
  isAccepted: boolean,
  isReviewOn: boolean | undefined, // undefined while OKR mode is off: the review stays as it is
): EntryInput {
  const words = strings().harness.duty
  const card = store.chatOffer(chatBotId, offerId)
  if (card?.ask.kind !== 'duty') throw new Error(words.offerGone)
  if (card.status === 'answered') throw new Error(words.answered)
  if (card.status === 'replaced') throw new Error(words.replaced)
  if (card.status === 'outdated') throw new Error(words.outdated)
  if (card.status !== 'pending') throw new Error(strings().harness.askNotWaiting)
  const { offer } = card.ask
  const answer = { kind: 'duty-answer', offer: offerId, botId: offer.botId, isAccepted } as const
  if (!isAccepted) return answer
  const current = brainOf(store, offer.botId).duty
  if (current.version !== offer.baseVersion) throw new Error(words.outdated)
  const duty: Duty = {
    ...withProgress({ ...offer.plan, okr: offer.plan.okr ?? current.okr }, current),
    version: current.version + 1,
    reviewRoutineId: current.reviewRoutineId,
  }
  store.updateBot(offer.botId, { duty })
  emit({ kind: 'duty', botId: offer.botId, duty })
  if (isReviewOn !== undefined) setReview(store, emit, offer.botId, isReviewOn)
  return answer
}

function withProgress(plan: DutyPlan, current: Duty): DutyPlan {
  const { okr } = plan
  if (!okr || !current.okr || okr.cycle.start !== current.okr.cycle.start) return plan
  const known = current.okr.objectives.flatMap((objective) => objective.keyResults)
  const objectives = okr.objectives.map((objective) => ({
    ...objective,
    keyResults: objective.keyResults.map((keyResult) => ({
      ...keyResult,
      reports: known.find((existing) => existing.text === keyResult.text)?.reports ?? keyResult.reports,
    })),
  }))
  return { ...plan, okr: { ...okr, objectives } }
}

/** Turns a bot's weekly review on or off: a routine, made the first time it is turned on and paused after. */
export function setReview(store: Store, emit: (event: HarnessEvent) => void, botId: string, isOn: boolean) {
  const bot = brainOf(store, botId)
  const existing = bot.routines.find((routine) => routine.id === bot.duty.reviewRoutineId)
  if (existing) {
    if (existing.isEnabled !== isOn) patchRoutine(store, emit, botId, existing.id, { isEnabled: isOn })
    return
  }
  if (!isOn) return
  const routine = {
    id: newId('r'),
    name: strings().harness.duty.reviewName,
    prompt: REVIEW_PROMPT,
    cron: REVIEW_CRON,
    timezone: TIMEZONE,
    isEnabled: true,
  }
  updateRoutines(store, emit, botId, (routines) => [...routines, routine])
  const duty = { ...brainOf(store, botId).duty, reviewRoutineId: routine.id }
  store.updateBot(botId, { duty })
  emit({ kind: 'duty', botId, duty })
}

/** A new bot's first message: it asks what it is to take care of, to settle its duty before anything else. */
export function welcome(store: Store, botId: string): Entry {
  const { name, duty } = brainOf(store, botId)
  return store.append(botId, { kind: 'bot', text: strings().harness.duty.greeting(name, duty.purpose) })
}

function brainOf(store: Store, botId: string): BotBrain {
  const bot = store.get().bots[botId]
  if (!bot) throw new Error(strings().harness.unknownBot(botId))
  return bot
}
