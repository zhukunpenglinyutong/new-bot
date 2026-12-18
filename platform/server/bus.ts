import type { PlatformEvent } from '../../shared/platform/events'
import type { ConsoleEvent } from '../../shared/platform/consoleEvents'
import type { Db } from './db/db'
import { pushToUser, pushToUsers } from './store/events'

/** 进程内的事件扇出：信箱在 Postgres，谁在线就顺手推一把。多实例时把这里换成 LISTEN/NOTIFY，协议不变。 */

type Sink<T> = (envelope: { id?: number; event: T }) => void

export function createBus(db: Db) {
  const sinks = new Map<string, Set<Sink<PlatformEvent>>>() // userId → open SSE writers
  const consoleSinks = new Map<string, Set<Sink<ConsoleEvent>>>() // console:<userId> → open console SSE writers

  const onlineUserIds = () => [...sinks.entries()].filter(([, set]) => set.size > 0).map(([id]) => id)

  /**
   * 推给一条流。流断了 enqueue 会 throw：吞掉并把它从集合里摘掉，
   * 否则一个死连接会把无关请求（比如别人创建委派）一起打成 500，客户端重试再造成重复委派。
   */
  function push<T>(set: Set<Sink<T>> | undefined, envelope: { id?: number; event: T }) {
    for (const sink of set ?? [])
      try {
        sink(envelope)
      } catch {
        set?.delete(sink)
      }
  }

  /** 落信箱并推给这个用户已打开的每条流。 */
  async function deliver(userId: string, event_: PlatformEvent) {
    const cursor = await pushToUser(db, userId, event_)
    push(sinks.get(userId), { id: cursor, event: event_ })
    return cursor
  }

  /** 落每个人的信箱，再推在线的。 */
  async function broadcast(orgId: string, userIds: string[], event_: PlatformEvent) {
    void orgId
    const rows = await pushToUsers(db, userIds, event_)
    for (const { userId, cursor } of rows) push(sinks.get(userId), { id: cursor, event: event_ })
    return rows
  }

  /** 控制台的实时提醒只进进程，不落库：页面关了就没有通知，重开时它自己拉全量。 */
  function pushConsole(userIds: string[], event_: ConsoleEvent) {
    for (const userId of userIds) push(consoleSinks.get(`console:${userId}`), { event: event_ })
  }

  return {
    open: (userId: string, sink: Sink<PlatformEvent>) => {
      if (!sinks.has(userId)) sinks.set(userId, new Set())
      sinks.get(userId)?.add(sink)
    },
    close: (userId: string, sink: Sink<PlatformEvent>) => {
      sinks.get(userId)?.delete(sink)
    },
    openConsole: (userId: string, sink: Sink<ConsoleEvent>) => {
      const key = `console:${userId}`
      if (!consoleSinks.has(key)) consoleSinks.set(key, new Set())
      consoleSinks.get(key)?.add(sink)
    },
    closeConsole: (userId: string, sink: Sink<ConsoleEvent>) => {
      consoleSinks.get(`console:${userId}`)?.delete(sink)
    },
    isOnline: (userId: string) => (sinks.get(userId)?.size ?? 0) > 0,
    onlineUserIds,
    deliver,
    broadcast,
    pushConsole,
  }
}

export type Bus = ReturnType<typeof createBus>
