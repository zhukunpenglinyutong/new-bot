import { DatabaseSync } from 'node:sqlite'
import type { HarnessEvent } from '../shared/bridge'
import { Collaboration, type FollowUp } from '../shared/collaboration'
import { parseRows } from './parseRows'
import type { Store } from './store'

export function createCollaborationStore(db: DatabaseSync) {
  const read = db.prepare('select data from collaborations where id = ?')
  const byTask = db.prepare('select data from collaborations where task_id = ?')
  const active = db.prepare(
    "select data from collaborations where kind='follow-up' and status in ('waiting','running')",
  )
  const byBot = db.prepare(
    'select data from collaborations where sender = ? or recipient = ? order by updated_at desc, rowid desc',
  )
  const all = db.prepare('select data from collaborations order by updated_at desc, rowid desc')
  const write = db.prepare(
    'insert into collaborations(id,data) values(?,?) on conflict(id) do update set data=excluded.data',
  )
  const markMissingReview = db.prepare(
    `update tasks set data = json_set(data, '$.isReviewMissing', json('true'))
     where json_valid(data) and id in (
       select task_id from collaborations where sender = ? and kind = 'follow-up' and status <> 'done'
     )`,
  )
  const remove = db.prepare('delete from collaborations where sender = ? or recipient = ?')
  return {
    save(item: Collaboration) {
      write.run(item.id, JSON.stringify(item))
    },
    list: (botId?: string) => parseRows(Collaboration, botId === undefined ? all.all() : byBot.all(botId, botId)),
    get: (id: string): Collaboration | undefined => parseRows(Collaboration, read.all(id))[0],
    byTask: (taskId: string): Collaboration | undefined => parseRows(Collaboration, byTask.all(taskId))[0],
    active: (): FollowUp[] => parseRows(Collaboration, active.all()).filter((item) => item.kind === 'follow-up'),
    removeBot(botId: string) {
      markMissingReview.run(botId)
      remove.run(botId, botId)
    },
  }
}

export function requireApprovalForImportedFollowUps(file: string, at: number) {
  const db = new DatabaseSync(file)
  try {
    if (!db.prepare("select 1 from sqlite_schema where type = 'table' and name = 'collaborations'").get()) return
    db.prepare(
      `update collaborations
       set data = json_set(json_remove(data, '$.nextCheckAt', '$.problem'),
                           '$.status', 'pending', '$.isRestored', json('true'), '$.updatedAt', ?)
       where kind = 'follow-up' and status = 'waiting'`,
    ).run(at)
  } finally {
    db.close()
  }
}

export function collaborationSource(
  store: Store,
  item: Pick<Collaboration, 'from' | 'sourceSeq' | 'clarificationSeqs'> & { to?: string },
) {
  const { roster } = store.get()
  if (!roster.includes(item.from) || (item.to && !roster.includes(item.to))) return
  const messages: string[] = []
  for (const seq of [item.sourceSeq, ...(item.clarificationSeqs ?? [])]) {
    const [entry] = store.range(item.from, seq, seq)
    if (entry?.kind !== 'user' || entry.miniApp?.isSentByApp || entry.appliedToTask || !entry.text.trim()) return
    messages.push(entry.text.trim())
  }
  return messages
}

export function notifyCollaboration(emit: (event: HarnessEvent) => void, item: Collaboration) {
  for (const botId of new Set([item.from, item.to])) emit({ kind: 'collaborations', botId })
}
