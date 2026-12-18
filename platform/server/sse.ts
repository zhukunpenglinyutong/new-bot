import { Hono } from 'hono'
import type { Db } from './db/db'
import type { Bus } from './bus'
import { authenticate } from './auth'
import { intParam } from './httputil'
import { eventsAfter } from './store/events'
import { directoryChanged, presenceChanged, userIdsOfOrg } from './domain'
import type { PlatformEvent } from '../../shared/platform/events'

/** 下行通道：SSE + 心跳 + cursor 续传。长轮询兜底端点也在这里（企业防火墙拦 SSE 时用）。 */

const PING_MS = 15_000
const POLL_WAIT_MS = 25_000
const EVENT_PAGE = 500

type Sink = (envelope: { id?: number; event: PlatformEvent }) => void

export function sseRoutes(db: Db, bus: Bus) {
  return (
    new Hono()
      .get('/v1/events', async (c) => {
        const auth = await authenticate(db, c)
        const after = intParam(c.req.query('after'), 0)
        const orgIds = await userIdsOfOrg(db, auth.orgId)
        // 上线：名片亮起来，全平台看到 presence.changed
        await presenceChanged(db, bus, auth.orgId, orgIds, auth.userId, true)
        await directoryChanged(db, bus, auth.orgId, orgIds, auth.userId)
        const encoder = new TextEncoder()
        let heartbeat: ReturnType<typeof setInterval> | undefined
        let live: Sink = () => {} // cancel 与 start 用同一个引用：start 里赋值
        let closed = false // start 是 async：cancel 可能在它还在查积压时就到了
        const stream = new ReadableStream({
          async start(controller) {
            const write = (text: string) => {
              if (closed) return
              try {
                controller.enqueue(encoder.encode(text))
              } catch {
                closed = true // 流已取消：随后的心跳与写入都停
              }
            }
            write('retry: 3000\n\n')
            // 先接上实时流再查积压，期间到达的事件先攒着：积压写完后按 cursor 顺序补出，客户端去重才不会丢事件
            const pending: Parameters<Sink>[0][] = []
            let draining = true
            live = (envelope) => {
              if (draining) pending.push(envelope)
              else write(sinkData(envelope))
            }
            bus.open(auth.userId, live)
            const backlog = await eventsAfter(db, auth.userId, after, EVENT_PAGE)
            for (const envelope of backlog) write(sinkData(envelope))
            draining = false
            for (const envelope of pending) write(sinkData(envelope))
            if (closed) return // cancel 已清理
            // 积压正好写满一页说明后面可能还有：断开让客户端带新 cursor 重连，补完再常驻
            if (backlog.length === EVENT_PAGE) {
              closed = true
              bus.close(auth.userId, live)
              controller.close()
              return
            }
            heartbeat = setInterval(() => write('event: ping\ndata: {}\n\n'), PING_MS)
          },
          cancel() {
            closed = true
            clearInterval(heartbeat)
            bus.close(auth.userId, live)
            // 下线广播失败只影响名录上的小圆点，下次上线会纠正
            void goOffline(db, bus, auth, orgIds).catch(() => undefined)
          },
        })
        return c.body(stream, 200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-store',
          'x-accel-buffering': 'no', // 反代（Caddy）别缓冲这条流
        })
      })
      /** 长轮询兜底：有事件立刻回，没有就等到 POLL_WAIT_MS。 */
      .get('/v1/events/poll', async (c) => {
        const auth = await authenticate(db, c)
        const after = intParam(c.req.query('after'), 0)
        const started = Date.now()
        while (Date.now() - started < POLL_WAIT_MS) {
          const events = await eventsAfter(db, auth.userId, after)
          if (events.length) return c.json({ events })
          await new Promise((resolve) => setTimeout(resolve, 1_000))
        }
        return c.json({ events: [] })
      })
      /** 心跳：SSE 在线时客户端降频到 60s；用来刷新许可的 lastSeenAt。 */
      .post('/v1/heartbeat', async (c) => {
        await authenticate(db, c)
        return c.json({ at: new Date().toISOString() })
      })
  )
}

const sinkData = (envelope: { id?: number; event: PlatformEvent }) =>
  `id: ${envelope.id ?? ''}\nevent: ${envelope.event.kind}\ndata: ${JSON.stringify(envelope.event)}\n\n`

async function goOffline(db: Db, bus: Bus, auth: { orgId: string; userId: string }, orgIds: string[]) {
  // 最后一条流断了才算离线：多设备打开时各自持有流
  if (bus.isOnline(auth.userId)) return
  await presenceChanged(db, bus, auth.orgId, orgIds, auth.userId, false)
  await directoryChanged(db, bus, auth.orgId, orgIds, auth.userId)
}
