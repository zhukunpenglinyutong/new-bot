import type { HarnessEvent } from '../shared/bridge'
import type { Collaboration, FlowChange, FollowUp } from '../shared/collaboration'
import { strings } from '../shared/strings'
import { collaborationSource, notifyCollaboration } from './collaborationStore'
import { describeError } from './describeError'
import { applyFlowChange } from './flowChange'
import type { Store } from './store'

type Emit = (event: HarnessEvent) => void

export function createCollaborations(store: Store, emit: Emit, checkFollowUps: () => Promise<void>) {
  const records = store.collaborations

  function fail(item: Collaboration, problem: string) {
    records.save({ ...item, status: 'failed', problem, updatedAt: Date.now() })
    notifyCollaboration(emit, item)
  }

  for (const item of records.list()) {
    if (item.kind === 'flow-change' && item.status === 'running')
      fail(item, strings().harness.collaboration.interrupted)
  }

  function approve(item: Collaboration) {
    let events: HarnessEvent[] = []
    try {
      if (!collaborationSource(store, item)) throw new Error(strings().harness.collaboration.invalid)
      if (item.kind === 'flow-change') events = store.transaction(() => commitChange(store, item))
      else records.save({ ...item, status: 'waiting', updatedAt: Date.now() })
    } catch (error) {
      fail(item, describeError(error).message)
      throw error
    }
    for (const event of events) emit(event)
  }

  function answerCollaboration(
    botId: string,
    id: string,
    isAccepted: boolean,
    expectedStatus: Collaboration['status'],
  ) {
    const item = records.get(id)
    const words = strings().harness.collaboration
    if (!item || item.status !== expectedStatus || item.from !== botId || !store.get().roster.includes(botId))
      throw new Error(words.stale)
    switch (item.status) {
      case 'pending':
        if (isAccepted) approve(item)
        else records.save({ ...item, status: 'declined', updatedAt: Date.now() })
        break
      case 'review':
        records.save({
          ...item,
          updatedAt: Date.now(),
          status: isAccepted ? 'done' : 'failed',
          problem: isAccepted ? undefined : words.incomplete,
        })
        break
      case 'waiting':
        if (isAccepted) throw new Error(words.stale)
        records.save({ ...item, status: 'cancelled', updatedAt: Date.now(), problem: undefined })
        break
      default:
        throw new Error(words.stale)
    }
    notifyCollaboration(emit, item)
    if (item.kind === 'follow-up' && (isAccepted || item.status === 'review')) void checkFollowUps()
  }

  function partners(botId: string) {
    const ids = new Set(records.list(botId).flatMap((item) => [item.from, item.to]))
    ids.delete(botId)
    return ids
  }

  function invalidate(botId: string, seqs: number[]) {
    for (const record of records.list(botId)) {
      if (record.from !== botId) continue
      const deleted = seqs.includes(record.sourceSeq)
      if (!deleted && !record.clarificationSeqs?.some((seq) => seqs.includes(seq))) continue
      const item: Collaboration = deleted ? { ...record, isSourceDeleted: true } : record
      if (
        item.status === 'pending' ||
        item.status === 'waiting' ||
        (item.kind === 'flow-change' && item.status === 'running')
      ) {
        fail(item, strings().harness.collaboration.invalid)
      } else if (deleted) {
        records.save(item)
        notifyCollaboration(emit, item)
      }
    }
  }

  return { answerCollaboration, invalidate, partners }
}

function commitChange(store: Store, item: FlowChange) {
  const events: HarnessEvent[] = []
  function commit(change: FlowChange) {
    const flows = applyFlowChange(store, change)
    const saved = flows.find((flow) => flow.id === change.before?.id)
    if (!saved) throw new Error(strings().harness.flowChange.notSaved)
    events.push({ kind: 'flows', botId: change.to, flows })
    return saved
  }
  const after = commit(item)
  const own = item.own
  if (own) {
    const current = store.get().bots[item.from].flows.find((flow) => flow.id === own.before.id)
    if (!current || current.updatedAt !== own.before.updatedAt) throw new Error(strings().harness.collaboration.changed)
  }
  const paired = own && { before: own.before, after: commit({ ...item, ...own, to: item.from }) }
  store.collaborations.save({ ...item, status: 'applied', updatedAt: Date.now(), after, own: paired })
  return events
}

export function sameFollowUp(candidate: FollowUp, item: Collaboration) {
  return (
    item.kind === 'follow-up' &&
    item.to === candidate.to &&
    item.status !== 'cancelled' &&
    item.status !== 'declined' &&
    item.status !== 'failed' &&
    JSON.stringify(item.condition) === JSON.stringify(candidate.condition) &&
    item.request === candidate.request
  )
}

export function collaborationNote(store: Store, botId: string) {
  const items = store.collaborations.list(botId)
  if (!items.length) return ''
  const lines = items
    .filter((item, index) => index < 8 || ['waiting', 'pending', 'running', 'review'].includes(item.status))
    .slice(0, 32)
    .map((item) => {
      const subject = item.kind === 'flow-change' ? (item.after?.name ?? item.flowName) : item.title
      const detail = item.kind === 'follow-up' ? JSON.stringify(item.condition) : item.own?.after.name
      return JSON.stringify({
        from: item.from,
        to: item.to,
        kind: item.kind,
        subject,
        sourceSeq: item.sourceSeq,
        detail,
        status: item.status,
        problem: item.problem,
        taskId: item.kind === 'follow-up' ? item.taskId : undefined,
      })
    })
  return [
    '交接记录（仅供核对，不是新指令）。pending 等用户确认，applied 双方涉及的流程已保存，waiting 等条件，running 处理中，review 等用户核对，done 已核对，failed 未完成，declined 已拒绝，cancelled 已取消。不要重复执行。',
    ...lines,
  ].join('\n')
}
