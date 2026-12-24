import { tool } from 'ai'
import { z } from 'zod'
import { BotId } from '../shared/bot'
import type { HarnessEvent } from '../shared/bridge'
import { type Collaboration, type FlowChange, type FollowUp, FollowUpCondition } from '../shared/collaboration'
import { newId } from '../shared/newId'
import { strings } from '../shared/strings'
import { collaborationIntent, type collaborationRequests, requestedCondition } from './collaborationIntent'
import { collaborationSource, notifyCollaboration } from './collaborationStore'
import { sameFollowUp } from './collaborations'
import { describeError } from './describeError'
import { prepareFlowChange } from './flowChange'
import { NewFlow } from './flows'
import { runModel, type ModelObject, type ModelChoices } from './runModel'
import type { Store } from './store'
import { line } from './toolInputs'

interface Options {
  botId: string
  store: Store
  emit: (event: HarnessEvent) => void
  requests: ReturnType<typeof collaborationRequests>
  models: ModelChoices
  main: ModelObject | undefined
  signal: AbortSignal | undefined
  silenceSeconds: number
  isCurrent: () => boolean
}

const requestFields = {
  botId: BotId.describe('接收方 Bot id'),
  request: line(4000),
  sourceSeq: z.number().int().positive().optional().describe('仅本轮有多条用户消息时填对应原话的序号'),
}
const OwnChange = NewFlow.pick({ steps: true, notes: true }).extend({ id: line(100) })

export function collaborationTools(options: Options) {
  const { botId: from, store, emit, requests, models, main, signal, silenceSeconds, isCurrent } = options
  const records = store.collaborations
  const initialFlows = store.get().bots[from].flows
  const words = strings().harness.collaboration
  function origin({ botId: to, request, sourceSeq }: { botId: string; request: string; sourceSeq?: number }) {
    const user =
      sourceSeq === undefined && requests.length === 1 ? requests[0] : requests.find((entry) => entry.seq === sourceSeq)
    if (!isCurrent() || !user || !collaborationSource(store, { from, to, ...user.source }))
      throw new Error(words.invalid)
    const { recipients } = user
    if (!recipients) throw new Error('接收方名字有歧义，请用 ask_user 请用户明确点名一个 Bot。')
    if (recipients.length && !recipients.includes(to)) throw new Error('接收方和原话点名的 Bot 不一致，请核对后重试。')
    const now = Date.now()
    const base = { id: newId('c'), from, to, request, ...user.source, createdAt: now, updatedAt: now }
    return { base, user, recipients }
  }

  function publish(item: Collaboration) {
    records.save(item)
    notifyCollaboration(emit, item)
  }

  return {
    request_flow_change: tool({
      description:
        '请求另一位 Bot 核对并更新自己的已有流程，适用于长期分工。需用户确认，不能用临时派单代替。双方都要改时，own 带上你自己的现有流程 id、完整新步骤和注意事项，确认后一起生效，不另调 save_flow。',
      inputSchema: z.object({
        ...requestFields,
        flowName: line(80).describe('对方已有的流程名，未知时写用途供它核对'),
        own: OwnChange.optional(),
      }),
      execute: async (input) => {
        const { base, user, recipients } = origin(input)
        if (!recipients.length) throw new Error('请用 ask_user 请用户点名要修改流程的 Bot，确认接收方后再转交原话。')
        if (!input.own && collaborationIntent(from, [user])?.both)
          throw new Error('用户要求同时改双方流程，请在 own 中提供自己的变更。')
        if (base.to === from || !main || !signal)
          throw new Error('本工具只用于其他 Bot 的流程。修改自己的单个流程用 save_flow。')
        const existing = records
          .list(from)
          .find(
            (item) =>
              item.kind === 'flow-change' &&
              item.from === from &&
              item.to === base.to &&
              item.sourceSeq === base.sourceSeq &&
              item.request === base.request &&
              item.own?.before.id === input.own?.id &&
              item.flowName === input.flowName &&
              item.status !== 'failed',
          )
        if (existing) return receipt(existing)
        const own = input.own
        const before = own && initialFlows.find((flow) => flow.id === own.id)
        if (own && !before) throw new Error(words.changed)
        const change: FlowChange = {
          ...base,
          kind: 'flow-change',
          status: 'running',
          flowName: input.flowName,
          own: before && own ? { before, after: { ...before, ...own } } : undefined,
        }
        const sourceText = collaborationSource(store, change)?.join('\n')
        if (!sourceText) throw new Error(words.invalid)
        publish(change)
        try {
          const model = runModel(main, store.get().bots[base.to].model, models)
          const draft = await prepareFlowChange({
            store,
            change,
            model,
            sourceText,
            abortSignal: signal,
            runId: change.id,
            silenceSeconds,
          })
          if (!isCurrent() || !collaborationSource(store, change) || records.get(change.id)?.status !== 'running')
            throw new Error(words.invalid)
          const proposal: FlowChange = {
            ...change,
            ...draft,
            status: 'pending',
            updatedAt: Date.now(),
          }
          publish(proposal)
          return receipt(proposal)
        } catch (error) {
          if (records.get(change.id)?.status === 'running')
            publish({ ...change, status: 'failed', updatedAt: Date.now(), problem: describeError(error).message })
          throw error
        }
      },
    }),
    request_follow_up: tool({
      description:
        '用户要求满足条件后只做一次，创建跟进确认卡。request 是完整任务说明，仅限用户要求的动作和范围。condition 为公开 GitHub 仓库正式发布（repository 填 owner/repo，tag 精确到 v 前缀）、指定时间（at 为 Unix 毫秒）、本聊天发起或承办的任务正常交回结论（taskId，不保证业务成功，不能当成发版依据）。电脑应用运行时检查，重启补查。用户确认后才生效。',
      inputSchema: z.object({ ...requestFields, title: line(40), condition: FollowUpCondition }),
      execute: async (input) => {
        const { base, user } = origin(input)
        const { condition, title } = input
        const expected = requestedCondition(user)
        if (expected?.kind === 'task' && condition.kind !== 'task')
          throw new Error('用户要求等任务交回结论，请使用 task 并核对前置任务。')
        if (
          (expected?.kind === 'github-release' || condition.kind === 'github-release') &&
          (expected?.kind !== 'github-release' ||
            condition.kind !== 'github-release' ||
            !expected.version ||
            !matchesTag(condition.tag, expected.version) ||
            condition.repository.toLowerCase() !== expected.repository)
        )
          throw new Error('用户指定了发版条件。请使用 github-release 并核对仓库和完整版本标签，缺信息先用 ask_user。')
        if (condition.kind === 'task') {
          const task = store.task(condition.taskId)
          if (!task || (task.requestedBy !== from && task.botId !== from))
            throw new Error(strings().harness.unknownTask(condition.taskId))
        }
        if (condition.kind === 'time' && condition.at <= Date.now()) throw new Error('请填未来的 Unix 毫秒时间。')
        const normalized =
          condition.kind === 'github-release'
            ? { ...condition, repository: condition.repository.toLowerCase() }
            : condition
        const item: FollowUp = { ...base, kind: 'follow-up', title, condition: normalized, status: 'pending' }
        const existing = records.list(base.to).find((other) => sameFollowUp(item, other))
        if (existing) {
          if (existing.from !== from) throw new Error('接收方已有相同跟进，请核对交接记录，不要重复安排。')
          return receipt(existing)
        }
        publish(item)
        return receipt(item)
      },
    }),
  }
}

function matchesTag(tag: string, version: string) {
  return tag === version || (!/^v/i.test(version) && tag === 'v' + version)
}

function receipt(item: Collaboration) {
  return {
    id: item.id,
    status: item.status,
    to: item.to,
    kind: item.kind,
    note: '以交接记录为准。pending 只表示已出卡，请用户在电脑端确认。未确认不得声称已生效、已更新、已安排执行或已完成。',
  }
}
