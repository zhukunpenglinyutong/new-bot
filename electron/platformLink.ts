import type { DirectoryView } from '../shared/platform/directory'
import { CardInput } from '../shared/platform/requests'
import type { ExposureItem, RoutingMode } from '../shared/platform/exposure'
import type { PlatformNotice, PlatformView } from '../shared/platform/view'
import type { OrgSettings } from '../shared/platform/org'
import type { HarnessEvent } from '../shared/bridge'
import { strings } from '../shared/strings'
import { createClient, PlatformHttpError, type PlatformClient } from './platformClient'
import { createAdmission } from './platformAdmission'
import { butlerDefaults } from './butlerDefaults'
import type { PlatformSaved, PlatformStore } from './platformStore'
import { reconcileCards } from './platformSync'

/** 平台连接：准入申请与轮询、许可存取、出站 SSE、重连退避、cursor 续传（模式照 lanServer/lanAccess）。
 * 委派怎么执行在 harness/delegations，这里只送信。 */

const RETRY_FIRST_MS = 1_000
const RETRY_MAX_MS = 60_000

interface PlatformLinkOptions {
  store: PlatformStore
  clientVersion: string
  emit: (event: HarnessEvent) => void
  /** 本地 bot 现状（handlers 组装：sidebar 的 look + brain 的能力）。null = 本地没有这个 bot。 */
  cardInputOf: (localBotId: string) => Record<string, unknown> | null
}

export function createPlatformLink(options: PlatformLinkOptions) {
  const { store, emit } = options
  const client: PlatformClient = createClient({
    serverUrl: () => store.view()?.serverUrl ?? '',
    saved: () => store.view(),
    clientVersion: options.clientVersion,
  })
  let connection: { kind: PlatformView['connection']['kind']; message?: string; blocked?: string } = { kind: 'off' }
  let directory: DirectoryView = { users: [] }
  let role: 'admin' | 'user' = 'user'
  let meName = ''
  let orgName = ''
  let org: OrgSettings | null = null
  let retries = 0
  let stopSse: (() => void) | null = null
  let cursor = 0 // 重启从上次收到的位置续传（往下从 store 读初值）：从 0 重放会把历史事件当新的一样再响一遍

  const saved = () => store.view()
  cursor = saved()?.cursor ?? 0
  const emitView = () => emit({ kind: 'platform', view: view() })
  const notice = (value: PlatformNotice) => emit({ kind: 'platform-notice', notice: value })

  function view(): PlatformView {
    const state = saved()
    return {
      isInstalled: state !== null,
      connection,
      me: state?.userId ? { userId: state.userId, name: meName, role } : null,
      orgName: orgName || null,
      serverUrl: state?.serverUrl || null,
      org,
      exposure: state?.exposure ?? [],
      receivingBotId: state?.receivingBotId ?? null,
      publishingBotId: state?.publishingBotId ?? null,
      routingMode: state?.routingMode ?? 'butler',
      autoStart: state?.autoStart ?? false,
      adminBotId: state?.adminBotId ?? null,
      butlerBotId: state?.butlerBotId ?? null,
      usageReport: state?.usageReport ?? false,
      minClientBlocked: connection.blocked ?? null,
      admission: state?.admission.kind ?? 'none',
      admissionReason: state?.admission.kind === 'rejected' ? state.admission.reason : '',
    }
  }

  /** 安装：写入骨架并让平台管家接手缺省，进入未接入状态；准入走 apply。
   * 一次写完、只推这一次：分几步写的话，返回值可能先于中间几步的视图到达，界面就停在中间那一步上。 */
  function install(butlerId: string): PlatformView {
    if (saved()) return view()
    const skeleton: PlatformSaved = {
      serverUrl: '',
      exposure: [],
      receivingBotId: null,
      publishingBotId: null,
      routingMode: 'butler',
      autoStart: false,
      adminBotId: null,
      butlerBotId: butlerId,
      butlerDefaultsVersion: 0,
      usageReport: false,
      delivered: [],
      unreported: [],
      cursor: 0,
      admission: { kind: 'none' },
    }
    store.write(butlerDefaults(skeleton, strings().platform.settings.butlerBio) ?? skeleton)
    connection = { kind: 'off' }
    emitView()
    return view()
  }

  /** 卸载：尽力告知平台、移除管家、清掉凭据与缓存。 */
  async function uninstall(removeButler: () => void) {
    stopStreams()
    try {
      await client.delete('/v1/me')
    } catch {
      /* 平台不可达也照删本地（尽力而为） */
    }
    removeButler()
    store.remove()
    connection = { kind: 'off' }
    directory = { users: [] }
    emit({ kind: 'directory', directory })
    meName = ''
    orgName = ''
    org = null
    emitView()
  }

  const admission = createAdmission({
    store,
    client,
    setConnection: (connectionNow) => {
      connection = connectionNow
    },
    grant: (license, userId) => {
      const state = saved()
      if (!state) throw new Error(strings().platform.errors.notInstalled)
      store.write({ ...state, license, userId, admission: { kind: 'none' }, cursor: 0 })
      cursor = 0
      connection = { kind: 'connecting' }
      emitView()
      void connect()
    },
    onViewChanged: emitView,
  })

  const stopPolling = () => admission.stopPolling()

  const stopStreams = () => {
    stopPolling()
    stopSse?.()
    stopSse = null
  }

  const cardInput = (localBotId: string, bio: string, receiving: boolean) => {
    const input = options.cardInputOf(localBotId)
    if (!input) throw new Error(strings().platform.errors.botMissing(localBotId))
    return CardInput.parse({ ...input, bio, isDefaultReceiving: receiving })
  }

  /** 出站 SSE：断线退避重连，重连带 cursor 补缺口。 */
  async function connect() {
    if (!saved()?.license) return
    stopSse?.()
    const controller = new AbortController()
    stopSse = () => controller.abort()
    connection = { kind: 'connecting' }
    emitView()
    try {
      await client.openEvents(
        cursor,
        (envelope) => {
          if (envelope.id !== undefined && envelope.id > cursor) {
            cursor = envelope.id
            const state = saved()
            if (state) {
              // 写盘失败（磁盘满、权限变了）不该连事件一起丢：事件照发，cursor 下次事件再试
              try {
                store.write({ ...state, cursor })
              } catch (error) {
                console.error('could not save the platform cursor:', error)
              }
            }
          }
          // SSE 事件的消费随各自的功能进来（名录、任务板、流程库）；骨架阶段只推进 cursor
        },
        controller.signal,
        () => {
          retries = 0
          connection = { kind: 'online' }
          emitView()
          void refreshMe()
          void reconcile()
        },
      )
      throw new PlatformHttpError(0, strings().platform.connection.offlineRetry) // openEvents 正常返回也是断线，交给重连
    } catch (error) {
      if (controller.signal.aborted) return
      // fetch 自己的报错（DNS、拒连）是给程序看的：给用户一句可读的
      const offline = strings().platform.connection.offlineRetry
      const message = error instanceof PlatformHttpError && error.status !== 0 ? error.message : offline
      if (error instanceof PlatformHttpError && error.status === 426) {
        connection = { kind: 'error', message, blocked: message }
        emitView()
        return
      }
      if (error instanceof PlatformHttpError && (error.status === 401 || error.status === 403)) {
        connection = { kind: 'error', message: strings().platform.connection.expired }
        emitView()
        return
      }
      connection = { kind: 'error', message }
      emitView()
      retries += 1
      const delay = Math.min(RETRY_FIRST_MS * 2 ** retries, RETRY_MAX_MS)
      setTimeout(() => {
        if (stopSse && !controller.signal.aborted) void connect()
      }, delay)
    }
  }

  /** 重连后的对账：名片 diff、名录对齐。 */
  async function reconcile() {
    const state = saved()
    if (!state?.license) return
    try {
      await reconcileCards(client, state.exposure, cardInput)
      directory = await client.directory()
      emit({ kind: 'directory', directory })
    } catch {
      /* 对账失败等下条事件或下次重连 */
    }
  }

  /** 清单与角色变更：diff 同步名片；接收 bot 失效时自动换（提示走 notice）。 */
  async function setExposure(exposure: ExposureItem[], mainBotId: string): Promise<PlatformView> {
    const state = saved()
    if (!state) throw new Error(strings().platform.errors.notInstalled)
    const previous = state.receivingBotId
    const stillThere = exposure.some((item) => item.localBotId === previous)
    const receiving =
      exposure.find((item) => item.isDefaultReceiving)?.localBotId ??
      (stillThere
        ? previous
        : exposure.some((item) => item.localBotId === mainBotId)
          ? mainBotId
          : (exposure[0]?.localBotId ?? null))
    store.write({ ...state, exposure, receivingBotId: receiving })
    try {
      await reconcileCards(client, exposure, cardInput)
      if (previous !== null && receiving !== null && receiving !== previous) {
        const name = options.cardInputOf(receiving)?.name
        notice({ kind: 'butler-fallback', name: typeof name === 'string' ? name : receiving })
      }
    } catch (error) {
      emitView()
      throw error
    }
    emitView()
    return view()
  }

  const getDirectory = async () => {
    directory = await client.directory()
    emit({ kind: 'directory', directory })
    return directory
  }

  /** me 里的名字、组织设置、角色：连接后刷新。 */
  async function refreshMe() {
    try {
      const me = await client.me()
      role = me.role
      meName = me.name
      orgName = me.orgName
      org = me.org
      const state = saved()
      if (state && state.userId !== me.userId) store.write({ ...state, userId: me.userId })
      emitView()
    } catch {
      /* 离线就算了：界面显示缓存 */
    }
  }

  const setPrefs = (prefs: {
    receivingBotId?: string | null
    publishingBotId?: string | null
    routingMode?: RoutingMode
    autoStart?: boolean
    adminBotId?: string | null
    butlerBotId?: string | null
    usageReport?: boolean
  }) => {
    const state = saved()
    if (!state) throw new Error(strings().platform.errors.notInstalled)
    store.write({ ...state, ...prefs })
    emitView()
    return view()
  }

  /** 开机入口：有许可就连 SSE；审批中的申请接着轮询。handlers 在装配完调用一次。 */
  const start = () => {
    if (saved()?.license) {
      void connect()
      return
    }
    if (saved()?.admission.kind === 'pending') {
      connection = { kind: 'awaiting' }
      admission.startPolling()
    }
  }

  /** 把平台域的缓存快照重发给渲染层：窗口（重）加载后订阅晚于事件发的那些，靠这里补齐。 */
  const resend = () => {
    emit({ kind: 'platform', view: view() })
    emit({ kind: 'directory', directory })
  }

  return {
    start,
    resend,
    view,
    install,
    uninstall,
    apply: (input: Parameters<typeof admission.apply>[0]) => admission.apply(input).then(() => view()),
    setExposure,
    setPrefs,
    connect,
    reconcile,
    refreshMe,
    getDirectory,
    /** 本地 bot 的增删改后跑一次：diff 出要补的名片变更（改名/改外形/删除）。 */
    syncCards: async () => {
      const state = saved()
      if (!state?.license) return
      try {
        await reconcileCards(client, state.exposure, cardInput)
      } catch {
        /* 离线就算了：下次重连再对账 */
      }
    },
  }
}

export type PlatformLink = ReturnType<typeof createPlatformLink>
