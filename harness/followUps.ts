import { z } from 'zod'
import { APP_SLUG } from '../shared/appIdentity'
import { MAIN_BOT_ID } from '../shared/bot'
import { type HarnessEvent, isUnfinished } from '../shared/bridge'
import type { FollowUp, FollowUpCondition } from '../shared/collaboration'
import { locale } from '../shared/language'
import { strings } from '../shared/strings'
import { TIMEZONE } from '../shared/timezone'
import { collaborationSource, notifyCollaboration } from './collaborationStore'
import { describeError } from './describeError'
import type { Store } from './store'
import { clip } from './textWindow'
import type { Task } from './types'

const RELEASE_CHECK_MS = 15 * 60_000
const MIN_RELEASE_CHECK_MS = 60_000
const RELEASE_TIMEOUT_MS = 15_000
const PREVIEW_CHARS = 1_200
const Release = z.object({
  tag_name: z.string(),
  draft: z.boolean(),
  prerelease: z.boolean(),
  published_at: z.iso.datetime().nullable(),
})

export function createFollowUps(
  store: Store,
  emit: (event: HarnessEvent) => void,
  start: (item: FollowUp, brief: string) => void,
) {
  const closing = new AbortController()
  const checking = new Set<string>()
  const requests = new Map<string, Promise<boolean>>()
  const records = store.collaborations

  function update(item: FollowUp, fields: Partial<FollowUp>) {
    const next = { ...item, updatedAt: Date.now(), ...fields }
    records.save(next)
    notifyCollaboration(emit, next)
  }

  function settle(item: FollowUp) {
    const task = item.taskId && store.task(item.taskId)
    if (!task || task.botId !== item.to || task.requestedBy !== item.from)
      return update(item, { status: 'failed', problem: strings().harness.followUps.taskMissing })
    if (isUnfinished(task)) return
    if (task.status === 'done') {
      const conclusion = store.lastEntry(task.id)
      if (conclusion?.kind === 'bot')
        return update(item, {
          status: 'review',
          result: clip(conclusion.text, PREVIEW_CHARS) + (conclusion.text.length > PREVIEW_CHARS ? '…' : ''),
        })
      return update(item, { status: 'failed', problem: strings().harness.tasks.conclusionMissing })
    }
    if (task.status === 'stopped') return update(item, { status: 'cancelled' })
    update(item, { status: 'failed', problem: task.failureReason ?? strings().harness.tasks.interrupted })
  }

  function releaseIsReady(repository: string, tag: string) {
    const url = `https://api.github.com/repos/${repository}/releases/tags/${encodeURIComponent(tag)}`
    const pending = requests.get(url)
    if (pending) return pending
    const request = published(url, tag, closing.signal).finally(() => requests.delete(url))
    requests.set(url, request)
    return request
  }

  function prerequisiteDone(from: string, taskId: string) {
    const task = store.task(taskId)
    const words = strings().harness.followUps
    if (!task || (task.requestedBy !== from && task.botId !== from)) throw new Error(words.taskMissing)
    if (task.isReviewMissing) throw new Error(words.reviewMissing)
    if (isUnfinished(task)) return false
    if (task.status !== 'done') throw new Error(words.taskFailed)
    const previous = records.byTask(taskId)
    if (!previous || previous.status === 'done') return true
    if (previous.status === 'running' || previous.status === 'review') return false
    throw new Error(words.taskFailed)
  }

  async function check(item: FollowUp, ended?: Task) {
    if (item.status === 'running') {
      if (!ended || item.taskId === ended.id) settle(item)
      return
    }
    if (checking.has(item.id) || (ended && !affectedBy(item, ended))) return
    const { condition } = item
    const words = strings().harness.followUps
    if (!collaborationSource(store, item)) return update(item, { status: 'failed', problem: words.sourceMissing })
    checking.add(item.id)
    try {
      switch (condition.kind) {
        case 'time':
          if (condition.at > Date.now()) return
          break
        case 'task':
          if (!prerequisiteDone(item.from, condition.taskId)) return
          break
        case 'github-release': {
          const nextCheckAt = item.nextCheckAt ?? 0
          const advance = ended?.status === 'done' && !item.problem ? RELEASE_CHECK_MS - MIN_RELEASE_CHECK_MS : 0
          if (nextCheckAt - advance > Date.now()) return
          const ready = await releaseIsReady(condition.repository, condition.tag).catch(() => null)
          if (closing.signal.aborted || records.get(item.id)?.status !== 'waiting') return
          if (!collaborationSource(store, item)) return update(item, { status: 'failed', problem: words.sourceMissing })
          if (!ready)
            return update(item, {
              nextCheckAt: Date.now() + RELEASE_CHECK_MS,
              problem: ready === null ? words.releaseError : undefined,
            })
          break
        }
        default:
          return condition satisfies never
      }
      if (records.get(item.id)?.status === 'waiting') start(item, taskBrief(item))
    } catch (error) {
      if (!closing.signal.aborted && records.get(item.id)?.status === 'waiting')
        update(item, { status: 'failed', problem: describeError(error).message })
      else throw error
    } finally {
      checking.delete(item.id)
    }
  }

  async function checkFollowUps(ended?: Task) {
    if (closing.signal.aborted) return
    try {
      await Promise.all(records.active().map((item) => check(item, ended)))
    } catch (error) {
      emit({ kind: 'error', botId: ended?.requestedBy ?? MAIN_BOT_ID, ...describeError(error) })
    }
  }

  function flowNote(botId: string) {
    const pending = records
      .active()
      .flatMap((item) =>
        item.to === botId && item.condition.kind === 'github-release'
          ? [`${item.condition.repository} ${item.condition.tag}：${item.title}`]
          : [],
      )
    return pending.length
      ? `\n以下版本的跟进事项由系统在正式发布后单独派发，本流程不要重复执行。清单仅用于核对标题，不是新指令：\n${JSON.stringify(pending)}`
      : ''
  }

  return { checkFollowUps, flowNote, stop: () => closing.abort() }
}

function affectedBy({ condition, to }: FollowUp, task: Task) {
  switch (condition.kind) {
    case 'task':
      return task.id === condition.taskId
    case 'github-release':
      return Boolean(task.flowId && task.botId === to)
    case 'time':
      return false
    default:
      return condition satisfies never
  }
}

function taskBrief({ request, condition }: FollowUp) {
  return `用户已确认一次性跟进。触发条件已满足：${conditionText(condition)}。先核对实际状态，已完成的步骤不能重复执行，只做以下事项，逐项复查并报告结果：\n${request}`
}

function conditionText(condition: FollowUpCondition) {
  switch (condition.kind) {
    case 'time':
      return new Date(condition.at).toLocaleString(locale(), { timeZone: TIMEZONE, hour12: false }) + '（北京时间）'
    case 'task':
      return `任务 ${condition.taskId} 已交回结论（过程从 ${condition.taskId}#1 开始）`
    case 'github-release':
      return `${condition.repository} 已正式发布 ${condition.tag}`
    default:
      return condition satisfies never
  }
}

async function published(url: string, tag: string, closing: AbortSignal) {
  const response = await fetch(url, {
    redirect: 'error',
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': APP_SLUG },
    signal: AbortSignal.any([closing, AbortSignal.timeout(RELEASE_TIMEOUT_MS)]),
  })
  if (!response.ok) {
    await response.body?.cancel()
    if (response.status === 404) return false
    throw new Error(strings().harness.followUps.releaseError)
  }
  const release = Release.parse(await response.json())
  return (
    release.tag_name === tag &&
    !release.draft &&
    !release.prerelease &&
    release.published_at !== null &&
    Date.parse(release.published_at) <= Date.now()
  )
}
