import crypto from 'node:crypto'
import type { ExposureItem } from '../shared/platform/exposure'
import { ApplyPoll, ApplyResponseSchema } from '../shared/platform/requests'
import { strings } from '../shared/strings'
import type { PlatformClient } from './platformClient'
import type { PlatformStore } from './platformStore'

/** 准入：申请一次带齐；开放模式即刻拿到许可，审批模式每 5s 轮询、指数退避到 60s；
 * 许可只发给持设备码的一方（双因子）。 */

const POLL_FIRST_MS = 5_000
const POLL_MAX_MS = 60_000

interface AdmissionContext {
  store: PlatformStore
  client: PlatformClient
  /** 申请提交后到连接前的状态切换（connecting/awaiting/error），由 platformLink 提供。 */
  setConnection: (connection: { kind: 'connecting' | 'awaiting' | 'error'; message?: string }) => void
  /** 拿到许可：写盘、清申请态、发起 SSE 连接。 */
  grant: (license: string, userId: string) => void
  onViewChanged: () => void
}

export function createAdmission(context: AdmissionContext) {
  const { store, client } = context
  let pollTimer: ReturnType<typeof setTimeout> | null = null

  const stopPolling = () => {
    if (pollTimer) clearTimeout(pollTimer)
    pollTimer = null
  }

  /** 准入：填完向导一次带齐。 */
  async function apply(input: {
    serverUrl: string
    platformUsername: string
    bots: ExposureItem[]
    receivingBotId: string
  }) {
    stopPolling() // 上一份申请可能还在轮询：先停，别让两个循环抢同一个 store
    const state = store.view()
    if (!state) throw new Error(strings().platform.errors.notInstalled)
    const serverUrl = input.serverUrl.replace(/\/+$/, '')
    const deviceCode = crypto.randomBytes(32).toString('hex')
    store.write({
      ...state,
      serverUrl,
      exposure: input.bots,
      receivingBotId: input.receivingBotId,
      admission: { kind: 'none' },
      // 重新申请 = 换个平台（或换个身份）从头来：旧许可与身份、旧平台的在途结论与投递记录，都不带过去
      license: undefined,
      userId: undefined,
      cursor: 0,
      unreported: [],
      delivered: [],
    })
    context.setConnection({ kind: 'connecting' })
    context.onViewChanged()
    let response
    try {
      response = ApplyResponseSchema.parse(
        await client.apply({
          platformUsername: input.platformUsername,
          deviceCode,
          bots: input.bots,
        }),
      )
    } catch (error) {
      context.setConnection({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
      context.onViewChanged()
      throw error
    }
    if (response.kind === 'license') {
      grant(response.license, response.userId)
      return
    }
    if (response.kind !== 'pending') throw new Error(strings().platform.errors.applyNoResponse)
    const current = store.view()
    if (!current) throw new Error(strings().platform.errors.notInstalled)
    store.write({ ...current, admission: { kind: 'pending', applicationId: response.applicationId, deviceCode } })
    context.setConnection({ kind: 'awaiting' })
    context.onViewChanged()
    startPolling()
  }

  const grant = (license: string, userId: string) => {
    stopPolling()
    context.grant(license, userId)
  }

  /** 审批模式轮询：批准且设备码匹配才拿到许可。 */
  function startPolling() {
    stopPolling()
    let delay = POLL_FIRST_MS
    const tick = async () => {
      const state = store.view()
      if (state?.admission.kind !== 'pending') return
      try {
        const answer = ApplyPoll.parse(await client.poll(state.admission.applicationId, state.admission.deviceCode))
        if (answer.status === 'approved' && answer.license && answer.userId) {
          grant(answer.license, answer.userId)
          return
        }
        if (answer.status === 'rejected') {
          const current = store.view()
          if (current) store.write({ ...current, admission: { kind: 'rejected', reason: answer.reason ?? '' } })
          context.setConnection({ kind: 'error', message: strings().platform.connection.rejected })
          context.onViewChanged()
          return
        }
        // 一直 pending 就一直退避：管理员可能几天后才批，5 秒一炮打一天谁也受不了
      } catch {
        /* 服务不可达：退避后继续等 */
      }
      pollTimer = setTimeout(tick, delay)
      delay = Math.min(delay * 2, POLL_MAX_MS)
    }
    pollTimer = setTimeout(tick, delay)
  }

  return { apply, startPolling, stopPolling }
}
