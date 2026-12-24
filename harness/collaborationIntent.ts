import { z } from 'zod'
import { BotId, botMentions } from '../shared/bot'
import type { Entry } from '../shared/bridge'
import { CollaborationSource } from '../shared/collaboration'
import { strings } from '../shared/strings'
import { collaborationSource } from './collaborationStore'
import type { Store } from './store'
import type { HarnessState } from './types'

const Clarification = z.object({ clarifies: CollaborationSource.extend({ recipients: z.array(BotId) }) })

export function collaborationRequests(store: Store, botId: string, inputs: Entry[]) {
  return inputs.flatMap((input) => {
    if (input.kind !== 'user' || input.appliedToTask || input.miniApp?.isSentByApp || !input.text.trim()) return []
    const { seq, quote } = input
    const [question] = quote ? store.range(botId, quote.seq, quote.seq) : []
    const prior =
      question?.kind === 'tool' && question.name === 'ask_user'
        ? Clarification.safeParse(question.output).data?.clarifies
        : undefined
    const source = prior
      ? { sourceSeq: prior.sourceSeq, clarificationSeqs: [...(prior.clarificationSeqs ?? []), seq] }
      : { sourceSeq: seq }
    const messages = prior ? collaborationSource(store, { from: botId, ...source }) : [input.text.trim()]
    if (!messages) throw new Error(strings().harness.collaboration.invalid)
    const [text, ...answers] = messages
    const isCancelled = Boolean(prior && /^(?:不用了|取消|算了|不必了|cancel\b|never mind\b)/iu.test(input.text.trim()))
    const recipients = namedRecipients(store.get(), botId, messages.join('\n'))
    if (prior?.recipients.length && !prior.recipients.every((id) => recipients?.includes(id)))
      throw new Error(strings().harness.collaboration.invalid)
    return [
      { seq, text, answers, source, isCancelled, recipients: prior?.recipients.length ? prior.recipients : recipients },
    ]
  })
}

type Requests = ReturnType<typeof collaborationRequests>

export function collaborationIntent(botId: string, requests: Requests) {
  const plans = requests.flatMap((request) => {
    const plan = requestedWork(request)
    return plan ? [{ ...plan, request }] : []
  })
  if (!plans.length) return
  const flow = plans.some((plan) => plan.flow)
  const followUp = plans.some((plan) => plan.followUp)
  const expected = [...(flow ? ['request_flow_change'] : []), ...(followUp ? ['request_follow_up'] : [])]
  const issued = new Set<string>()
  const single = plans.length === 1 ? plans[0].request : undefined
  const immediate = single && !single.source.clarificationSeqs && plans[0].immediate
  const reminder = [
    `用户要求交接。请调用 ${expected.join(' 和 ')} 出卡，双方流程一起改用 own，缺信息才调用 ask_user。临时派单和口头承诺无法完成交接。`,
    single?.source.clarificationSeqs &&
      `用户在回答澄清问题。原请求和补充回答：${JSON.stringify([single.text, ...single.answers])}`,
    immediate && `先为自己开独立的即时任务，start_task 的 brief 只用用户要求现在做的原话：${JSON.stringify(immediate)}`,
  ]
    .filter(Boolean)
    .join('\n')
  return {
    flow,
    both: plans.some((plan) => plan.both),
    followUp,
    clarifies: single && { ...single.source, recipients: single.recipients ?? [] },
    blocksTask(target: string, brief: string) {
      if (plans.some(({ request }) => !request.recipients || request.recipients.includes(target))) return true
      return followUp && !(immediate && botId === target && actionOf(immediate) === actionOf(brief))
    },
    reminder,
    missing: strings().harness.collaboration.missing,
    receipt: () => (issued.size ? strings().harness.collaboration.receipt : undefined),
    accepts(name: string, output: unknown) {
      if (!expected.includes(name) || !output || typeof output !== 'object' || !('status' in output)) return false
      issued.add(name)
      return expected.every((tool) => issued.has(tool))
    },
  }
}

function actionOf(instruction: string) {
  return instruction
    .replace(/^(?:请)?(?:现在|立即|马上)?(?:先)?(?:帮我)?/u, '')
    .replace(/[。！!.,，;；\s]+$/u, '')
    .trim()
}

function requestedWork(request: Requests[number]) {
  const { text, recipients } = request
  if (/[?？]|(?:不要|不用|别|暂不|先不)(?:再)?(?:改|更新|安排|派|交给|让)|\b(?:don't|do not)\b/iu.test(text)) return
  if (
    /^(?:请|帮我)?(?:解释|查一下|看看|回顾|说说|复盘|总结|排查|为什么|怎么|如何|是否)|^(?:explain|why|how|did|has|check|summarize)\b/iu.test(
      text,
    )
  )
    return
  const future = /以后|今后|每次|后续|长期|从现在起|going forward|from now on|every (?:time|release)/iu.test(text)
  const transfer = /交给|交接|负责|由|每次.{0,15}让|\b(?:delegate|assign|hand off)\b/iu.test(text)
  const change =
    /(?:更新|改|调整|补充|加入|写进|写入).{0,25}流程|流程.{0,16}(?:改|更新|调整|补充)|\b(?:update|change|edit)\b.{0,40}\b(?:flow|workflow)s?\b/iu.test(
      text,
    )
  const both =
    /(?:双方|两边|各自).{0,12}流程|流程.{0,12}(?:双方|两边)|(?:不是|不再由?)(?:咱们|我们|你们)|both (?:work)?flows/iu.test(
      text,
    )
  const flow = (recipients?.length !== 0 || both) && ((future && transfer) || change)
  const condition = requestedCondition(request)
  if (!flow && !condition) return
  const before =
    condition &&
    text
      .slice(0, condition.index)
      .replace(/[，,。；;\s]+$/u, '')
      .trim()
  const immediate =
    before && /^(?:请|帮我)?(?:现在|立即|马上|先)|\b(?:right now|first|now)\b/iu.test(before) ? before : undefined
  return { flow, both: flow && both, followUp: Boolean(condition), immediate }
}

const VERSION = /(?<![\w.])v?\d+(?:\.\d+)+(?:[-+][\w.-]*\w)?(?![\w-]|\.\d)/iu
const REPOSITORY = /(?:github\.com\/|(?<![\w./-]))([a-zA-Z0-9][\w-]*\/[\w-][\w.-]*)/iu

export function requestedCondition({ text, answers }: Requests[number]) {
  const task =
    /(?:等|待|一旦).{0,70}任务.{0,30}(?:完成|结束|成功)(?:之?后|了|时|就|再)|\b(?:once|after) .{0,70}task (?:finishes|succeeds|completes)\b/iu.exec(
      text,
    )
  if (task) return { kind: 'task' as const, index: task.index }
  const waiting =
    /(?:等|待|一旦)[^，,。；;\n]{0,130}(?:发布|发版)|\b(?:once|after) [^,;\n]{0,130}\b(?:released|published|releases|publishes)\b/iu.exec(
      text,
    )
  if (!waiting && /昨天|昨日|上次|之前|已经|已于|此前|刚刚|发布后(?:的|出现|收到|遇到)/u.test(text)) return
  const release = waiting ?? /(?:发布|发版)(?:\s*[\w.+-]+\s*)?(?:之?后|时|就|再)/u.exec(text)
  if (!release) return
  const separator = /[，,。；;\n]/u
  const prefix = text.slice(0, release.index).split(separator).at(-1) ?? ''
  const index = waiting ? waiting.index : release.index - prefix.length
  const clause = text.slice(index).split(separator)[0]
  if (/\b(?:was|were) (?:released|published)\b/iu.test(clause)) return
  if (!VERSION.test(clause) && !REPOSITORY.test(clause) && !/版本/u.test(clause)) return
  const details = [clause, ...answers].join('\n')
  return {
    kind: 'github-release' as const,
    index,
    version: VERSION.exec(details)?.[0],
    repository: REPOSITORY.exec(details)?.[1].replace(/\.$/u, '').toLowerCase(),
  }
}

const compactName = (name: string) => name.normalize('NFKC').replace(/\s+/gu, '').toLowerCase()

export function namedRecipients(state: HarnessState, botId: string, text: string) {
  const bots = state.roster.map((id) => ({ id, name: state.bots[id].name }))
  const exact = new Set(Array.from(botMentions(text, bots), ({ bot }) => bot.name))
  if (exact.size) return resolve(bots, exact)
  const normalized = compactName(text)
  const names = bots
    .map(({ id, name }) => ({ id, name: compactName(name) }))
    .filter(({ name }) => name)
    .sort((left, right) => right.name.length - left.name.length)
  const mentions = new Set<string>()
  const plain = new Set<string>()
  for (let index = 0; index < normalized.length; index++) {
    const match = names.find(({ name }) => normalized.startsWith(name, index))
    if (!match) continue
    const selected = normalized[index - 1] === '@' ? mentions : plain
    selected.add(match.name)
    index += match.name.length - 1
  }
  return resolve(names, mentions.size ? mentions : plain)

  function resolve(candidates: typeof bots, names: Set<string>) {
    const selected = candidates.filter(({ name }) => names.has(name))
    if (selected.length !== names.size) return null
    return selected.filter(({ id }) => id !== botId).map(({ id }) => id)
  }
}
