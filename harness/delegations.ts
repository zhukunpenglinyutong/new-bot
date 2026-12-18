import {
  DELEGATION_RESULT_MAX,
  DELEGATION_STATUS_MAX,
  isDelegationFinal,
  type Delegation,
  type DelegationConfirmation,
} from '../shared/platform/delegation'
import type { ExposureItem } from '../shared/platform/exposure'
import type { DirectoryView } from '../shared/platform/directory'
import { strings } from '../shared/strings'
import type { ToolSet } from 'ai'
import type { HarnessEvent } from '../shared/bridge'
import { createConfirmationTools } from './delegationTools'
import { createRouting, reworkOf, type Routing } from './delegationRouting'
import type { DelegationDraft } from './platformTools'
import type { Store } from './store'
import type { TaskRunner } from './tasks'
import type { EntryInput, Task } from './types'
import type { Workspace } from './workspace'

/** 平台委派的落地与回传：附件下载 → 路由箱（delegationRouting：开了自动开工才自己开工，否则等用户确认）→ 本地 Task → 状态/结论回传。
 * 退回的委派按原单再跑一轮，执行中可以 confirm_with_sender 问发起方。
 * 网络与凭据都在 electron/platformLink，这里只有执行语义；link 不在线（插件卸了）时一切静默。 */

/** electron/platformLink 实现的通路；结构化类型，harness 不 import electron。 */
export interface PlatformLink {
  reportStatus(
    delegationId: string,
    patch: {
      status: 'accepted' | 'running' | 'failed' | 'rejected'
      statusText?: string
      rejectReason?: string
      failureReason?: string
      executorBotId?: string
    },
  ): Promise<void>
  reportResult(delegationId: string, resultText: string, resultFileIds: string[]): Promise<void>
  downloadAttachments(delegationId: string, attachments: { fileId: string; name: string }[]): Promise<string[]>
  uploadFile(absolutePath: string, name: string): Promise<{ fileId: string } | null>
  /** 问发起方一句：平台记一条确认并推给发起方，答复以 delegation.answered 事件回来。 */
  askConfirmation(delegationId: string, input: { question: string; options: string[] }): Promise<DelegationConfirmation>
  exposure(): ExposureItem[]
  routingMode(): 'butler' | 'direct'
  /** 收到委派后不等确认就开工；关着时等用户在路由卡上点「开工」。 */
  autoStart(): boolean
  commandsAllowed(): { org: boolean; byBot: Record<string, boolean | undefined> }
  userId(): string
  board(): Promise<{ sent: Delegation[]; received: Delegation[] }>
  /** 平台管家的查名录与代发委派（platformTools）；没有附件，确认在工具那一层做。 */
  directory(): Promise<DirectoryView>
  sendDelegation(draft: DelegationDraft): Promise<Delegation>
  remindDelegation(delegationId: string): Promise<void>
  adminGet(path: string): Promise<unknown>
  adminPost(path: string, body: Record<string, unknown>): Promise<unknown>
  role(): 'admin' | 'user'
  butlerBotId(): string | null
  adminBotId(): string | null
  /** 没送到的结论存进 platform.bin，重启也不丢；成了就清。 */
  persistUnreported(entries: Unreported[]): void
  unreportedSaved(): Unreported[]
}

export interface PlatformDelegate {
  receiveAssigned(delegation: Delegation): Promise<void>
  delegationChanged(delegation: Delegation): Promise<void>
  /** 退回后的续跑：按原单再来一轮，带上上一轮结论与退回说明。 */
  receiveReworked(delegation: Delegation): Promise<void>
  /** 发起方答了执行中的确认：唤醒正在等待的任务。 */
  confirmationAnswered(confirmation: DelegationConfirmation): void
  /** 这单转给了别人：收起本地的路由卡。 */
  relayedAway(delegationId: string): void
  /** 接待委派的 bot（平台管家，没有才轮到主 Bot）：路由工具和待路由清单只给它。 */
  routingHubBotId(): string
  /** assign_delegation / reject_delegation，装了插件就在接待方这里常驻；待路由清单走它的 turn note。 */
  routingTools(): ToolSet
  /** turn note 的「待路由的委派」一节，一行一个；空着就没有。 */
  pendingRoutings(): string[]
  /** 用户在路由卡上点了「开工」：交给这个 Bot 马上开始。 */
  assignDelegation(delegationId: string, botId: string): Task
  /** 平台任务的工具裁剪：org 开关 + 按挂载 bot 覆盖。 */
  commandsAllowedFor(botId: string): boolean
  taskTools(task: Task): Record<string, unknown>
  taskStarted(task: Task): void
  taskStatus(taskId: string, statusText: string): void
  taskFinished(taskId: string, status: 'done' | 'failed', text: string): void
  taskStopped(task: Task): void
  taskInterrupted(task: Task): void
  /** 重连对账：孤儿任务本地归档、在跑的补报当前状态、挂起的结论补发（平台不再进行的就丢）。 */
  reconcile(openReceived: Delegation[]): Promise<void>
  /** 任务板上的中止与拒绝。 */
  abortDelegation(delegationId: string): Promise<void>
  rejectDelegation(delegationId: string, reason: string): Promise<void>
  /** 卸载插件时撤掉路由箱：60 秒的开工计时器不能为一个已卸载的平台开工。 */
  clearRoutings(): void
  /** 没送到的结论存进 platform.bin，重启也不丢；成了就清。 */
  persistUnreported(entries: Unreported[]): void
  unreportedSaved(): Unreported[]
}

/** 一条没送到的结论：重连对账补发（at-least-once），并在 platform.bin 里留档。 */
export interface Unreported {
  delegationId: string
  status: 'done' | 'failed'
  text: string
  files: string[]
}

/** 平台域在一个 agent 里的落脚点：委派落成记录与轮次、跑成它的任务。两边构造互相需要，任务运行器以 getter 传进来。 */
export function platformDelegateOf(hooks: {
  store: Store
  workspace: Workspace
  emit: (event: HarnessEvent) => void
  wakeToRoute: (botId: string) => void
  deliver: (botId: string, input: EntryInput) => void
  tasks: () => TaskRunner
  link: () => PlatformLink | null
}): PlatformDelegate {
  const { store, workspace, emit, wakeToRoute, deliver, tasks, link } = hooks
  return createPlatformDelegate({
    store,
    workspace,
    emit,
    wakeToRoute,
    note: (botId, input) => {
      const entry = store.append(botId, input)
      emit({ kind: 'entry', botId, entry })
    },
    deliver,
    startTask: (fields) => tasks().start(fields),
    stopTask: (taskId) => tasks().stop(taskId),
    pauseTimeout: (taskId) => tasks().pauseTimeout(taskId),
    resumeTimeout: (taskId) => tasks().resumeTimeout(taskId),
    link,
  })
}

export function createPlatformDelegate(options: {
  store: Store
  workspace: Workspace
  emit: (event: HarnessEvent) => void
  /** 叫醒接待方来路由：那一轮只有路由工具，它做不了委派里的事。 */
  wakeToRoute: (botId: string) => void
  /** 往一个 Bot 的聊天里记一条，不叫醒它：委派在它这儿开工时的留痕。 */
  note: (botId: string, input: EntryInput) => void
  /** 把一条记录作为一个 Bot 下一轮的输入，会叫醒它：任务结论回到执行它的 Bot 的聊天。 */
  deliver: (botId: string, input: EntryInput) => void
  startTask: (fields: {
    botId: string
    requestedBy: string
    source: Task['source']
    title: string
    brief: string
  }) => Task
  stopTask: (taskId: string) => void
  /** 任务的超时计时：等发起方答复时暂停，答复回来接着算。 */
  pauseTimeout?: (taskId: string) => void
  resumeTimeout?: (taskId: string) => void
  link: () => PlatformLink | null
}): PlatformDelegate {
  const { store, workspace, emit, startTask, stopTask, link } = options
  const taskByDelegation = new Map<string, string>()
  const delegationByTask = new Map<string, string>()
  const settled = new Set<string>() // delegations this desktop already resolved or saw reach a final state
  const unreported = new Map<string, Unreported>()
  // 上次退出时没送到的结论从 platform.bin 里回来，对账补发
  for (const entry of link()?.unreportedSaved() ?? []) unreported.set(entry.delegationId, entry)

  const confirmations = createConfirmationTools({
    ask: (delegationId, input) => {
      const linkNow = link()
      if (!linkNow) throw new Error(strings().platform.errors.offline)
      return linkNow.askConfirmation(delegationId, input)
    },
    uploadFile: (absolutePath, name) => link()?.uploadFile(absolutePath, name) ?? Promise.resolve(null),
    resolvePath: (filePath) => workspace.resolve(filePath),
    pauseTimeout: (taskId) => options.pauseTimeout?.(taskId),
    resumeTimeout: (taskId) => options.resumeTimeout?.(taskId),
  })

  /** 回传的统一出口：成了清账，结论失败挂账（重连对账补发）；进度类更新失败就丢，平台状态由结论与对账兜底。
   * 失败的结论走 /status failed（原因截到状态上限），做成的才走 /result。 */
  const send = async (
    delegationId: string,
    report?: Partial<Parameters<PlatformLink['reportStatus']>[1]>,
    conclusion?: Omit<Unreported, 'delegationId'>,
  ) => {
    const linkNow = link()
    if (!linkNow) return
    try {
      if (conclusion?.status === 'failed')
        await linkNow.reportStatus(delegationId, {
          status: 'failed',
          failureReason: conclusion.text.slice(0, DELEGATION_STATUS_MAX),
        })
      else if (conclusion)
        await linkNow.reportResult(delegationId, conclusion.text.slice(0, DELEGATION_RESULT_MAX), conclusion.files)
      else if (report?.status) await linkNow.reportStatus(delegationId, { ...report, status: report.status })
    } catch {
      if (conclusion) {
        unreported.set(delegationId, { delegationId, ...conclusion })
        linkNow.persistUnreported([...unreported.values()])
      }
      return
    }
    unreported.delete(delegationId)
    if (conclusion) linkNow.persistUnreported([...unreported.values()])
  }

  const routing = createRouting({
    store,
    emit,
    wakeToRoute: options.wakeToRoute,
    link,
    start: (delegation, localBotId, attachmentPaths, rework) =>
      launchOn(delegation, localBotId, attachmentPaths, rework),
    reject: async (delegationId, reason) => {
      settled.add(delegationId)
      await send(delegationId, { status: 'rejected', rejectReason: reason })
    },
  })

  /** 开工并回传「进行中」；一启动就结束的任务不回传，它的结论已经先到了。 */
  function launchOn(
    delegation: Delegation,
    localBotId: string,
    attachmentPaths: string[],
    rework?: Routing['rework'],
  ): Task {
    const task = startOn(delegation, localBotId, attachmentPaths, rework)
    if (!delegationByTask.has(task.id)) return task
    taskStarted(task)
    // started from a routing card, no tool record of the bot's own marks the start in its chat: this line does
    options.note(localBotId, {
      kind: 'delegation-run',
      delegationId: delegation.id,
      taskId: task.id,
      fromUserName: delegation.fromUserName,
      ...(delegation.fromBotName ? { fromBotName: delegation.fromBotName } : {}),
      title: delegation.title,
    })
    return task
  }

  /** 开工：落本地 Task（模型解析链不变）；返工的一单在说明后面带两段上一轮的上下文。 */
  function startOn(
    delegation: Delegation,
    localBotId: string,
    attachmentPaths: string[],
    rework?: Routing['rework'],
  ): Task {
    const deadline = delegation.deadlineAt ? `；对方要求 ${delegation.deadlineAt} 前完成` : ''
    const files = attachmentPaths.length ? `（对方的附件已存进本地资料库：${attachmentPaths.join('、')}）` : ''
    const again = rework
      ? `\n\n这是返工的第 ${rework.round} 轮。上一轮你交付的结论：${rework.lastResult || '（没有结论）'}\n发起方的退回说明：${rework.note}`
      : ''
    const task = startTask({
      botId: localBotId,
      requestedBy: localBotId,
      source: {
        kind: 'platform',
        delegationId: delegation.id,
        fromUserName: delegation.fromUserName,
        ...(delegation.fromBotName ? { fromBotName: delegation.fromBotName } : {}),
      },
      title: delegation.title,
      brief: `${delegation.instruction}${deadline}${files}${again}`,
    })
    // a task that fails as it launches has reported already; left in the maps it would hold the rework round back
    const stored = store.task(task.id)
    if (stored && (stored.status === 'waiting' || stored.status === 'running')) {
      taskByDelegation.set(delegation.id, task.id)
      delegationByTask.set(task.id, delegation.id)
    }
    return task
  }

  async function receiveAssigned(delegation: Delegation) {
    if (settled.has(delegation.id) || taskByDelegation.has(delegation.id)) return
    const linkNow = link()
    if (!linkNow) return
    const localBotId = delegation.toBotId?.split(':')[1]
    if (!localBotId) return
    settled.add(delegation.id)
    if (delegation.status !== 'pending') return // expired/canceled 早已终局：补拉的旧事件不开工
    const automatic = linkNow.autoStart()
    void send(delegation.id, {
      status: 'accepted',
      statusText: automatic ? strings().harness.platform.routing : strings().harness.platform.confirming,
    })
    let attachmentPaths: string[] = []
    if (delegation.attachments.length)
      attachmentPaths = await linkNow.downloadAttachments(delegation.id, delegation.attachments).catch(() => [])
    if (automatic && linkNow.routingMode() === 'direct') {
      launchOn(delegation, localBotId, attachmentPaths, reworkOf(delegation))
      return
    }
    routing.open(delegation, attachmentPaths)
  }

  /** 退回续跑：清掉本地的「已结束」记录，按首次派发同样的路径再来一轮。 */
  async function receiveReworked(delegation: Delegation) {
    settled.delete(delegation.id)
    await receiveAssigned(delegation)
  }

  const confirmationAnswered = (confirmation: DelegationConfirmation) => confirmations.answered(confirmation)

  function relayedAway(delegationId: string) {
    routing.clear(delegationId)
    settled.add(delegationId)
  }

  async function delegationChanged(delegation: Delegation) {
    if (isDelegationFinal(delegation.status) && !taskByDelegation.has(delegation.id)) {
      // 还在路由箱里就终局了（撤回/过期/验收/关单）：清出路由箱，计时器不能再开一个死单的任务
      routing.clear(delegation.id)
      settled.add(delegation.id)
      return
    }
    const taskId = taskByDelegation.get(delegation.id)
    if (!taskId) return
    if (delegation.status === 'canceled' || delegation.status === 'expired') {
      settled.add(delegation.id)
      stopTask(taskId) // 发起方撤回/送达超时：本地停掉；stop 钩子看到终局不再回传
      taskByDelegation.delete(delegation.id)
    }
  }

  function commandsAllowedFor(botId: string): boolean {
    const allowed = link()?.commandsAllowed()
    if (!allowed) return false
    return allowed.org || allowed.byBot[botId] === true
  }

  /** 平台任务的工具：run_command / fetch_url 由 tasks.ts 按开关裁剪，其余在这里。 */
  function taskTools(task: Task): Record<string, unknown> {
    if (task.source.kind !== 'platform') return {}
    return confirmations.tools(task)
  }

  function taskStarted(task: Task) {
    if (task.source.kind !== 'platform') return
    if (task.status === 'waiting')
      void send(task.source.delegationId, { status: 'accepted', statusText: strings().harness.platform.queued })
    else
      void send(task.source.delegationId, {
        status: 'running',
        statusText: task.statusText,
        executorBotId: `${link()?.userId()}:${task.botId}`,
      })
  }

  const taskStatus = (taskId: string, statusText: string) => {
    const delegationId = delegationByTask.get(taskId)
    if (delegationId) void send(delegationId, { status: 'running', statusText })
  }

  function taskFinished(taskId: string, status: 'done' | 'failed', text: string) {
    // a task that fails as it launches reports before startOn noted it: its own source says which delegation it ran
    const stored = store.task(taskId)
    const delegationId =
      delegationByTask.get(taskId) ?? (stored?.source.kind === 'platform' ? stored.source.delegationId : undefined)
    if (!delegationId) return
    delegationByTask.delete(taskId)
    taskByDelegation.delete(delegationId) // 结论已回传：任务板的拒绝不该再被「已开工」挡住
    const files = confirmations.takeFiles(taskId)
    void send(delegationId, {}, { status, text, files })
    // as every task hands its conclusion back to the chat of the bot that ran it: the executor's chat shows what it answered
    if (stored)
      options.deliver(stored.botId, {
        kind: 'task-result',
        taskId,
        title: stored.title,
        status,
        text,
        flowId: stored.flowId,
      })
  }

  function taskStopped(task: Task) {
    if (task.source.kind !== 'platform') return
    confirmations.cancelAll() // 停止任务时一并取消等待
    if (!delegationByTask.has(task.id)) return // 平台早已终局，不再回传
    delegationByTask.delete(task.id)
    taskByDelegation.delete(task.source.delegationId)
    // 以结论的形状送失败：送不到会挂账，重连补发
    void send(task.source.delegationId, {}, { status: 'failed', text: strings().harness.platform.aborted, files: [] })
  }

  /** 启动补报：上次退出时在跑的平台任务映射为 failed（原因：接收方重启）。 */
  const taskInterrupted = (task: Task) => {
    if (task.source.kind !== 'platform') return
    confirmations.cancelAll()
    delegationByTask.delete(task.id)
    taskByDelegation.delete(task.source.delegationId)
    void send(
      task.source.delegationId,
      {},
      { status: 'failed', text: strings().harness.platform.interrupted, files: [] },
    )
  }

  async function reconcile(openReceived: Delegation[]) {
    for (const task of store.unfinishedTasks()) {
      if (task.source.kind !== 'platform') continue
      const delegationId = task.source.kind === 'platform' ? task.source.delegationId : undefined
      if (!delegationId) continue
      const open = openReceived.find((each) => each.id === delegationId)
      if (!open) {
        // 平台查无此单或已终局（撤回/过期/验收/关单后的清理）：本地归档，不再回传
        stopTask(task.id)
        delegationByTask.delete(delegationId)
        settled.add(delegationId)
      } else if (open.status === 'pending') {
        // 平台还停在 pending 而本地已开工 = 上次的受理回执没送到：补报受理，而不是把干着的活杀掉
        await send(delegationId, { status: 'accepted', statusText: strings().harness.platform.routing })
        taskStarted(task)
      } else {
        // 平台还等着的：按本地现状补报（排队中 / 进行中）
        taskStarted(task)
      }
    }
    // 重启前在路由箱里等着的（已受理、没开工）：放回去；开着自动开工的重新计时，否则等用户点
    for (const delegation of openReceived) {
      if (delegation.status !== 'accepted' || taskByDelegation.has(delegation.id) || routing.has(delegation.id))
        continue
      const linkNow = link()
      if (!linkNow) continue
      const attachmentPaths = delegation.attachments.length
        ? await linkNow.downloadAttachments(delegation.id, delegation.attachments).catch(() => [])
        : []
      routing.restore(delegation, attachmentPaths)
    }
    // 挂起的结论补发：平台已不在进行中的委派（恢复了旧备份后多半早已交付），挂着的结论直接丢掉——平台上的状态才是对的
    for (const [delegationId, report] of [...unreported]) {
      if (!openReceived.some((each) => each.id === delegationId)) {
        unreported.delete(delegationId)
        link()?.persistUnreported([...unreported.values()])
        continue
      }
      await send(delegationId, {}, report)
    }
  }

  const abortDelegation = async (delegationId: string) => {
    if (routing.has(delegationId) && !taskByDelegation.has(delegationId)) {
      // 还在路由箱里（没开工）：清出路由箱，按拒绝上报——开着自动开工时计时器不能再把它开了
      routing.clear(delegationId)
      settled.add(delegationId)
      await send(delegationId, { status: 'rejected', rejectReason: strings().harness.platform.aborted })
      return
    }
    const taskId = taskByDelegation.get(delegationId)
    if (taskId) stopTask(taskId)
  }

  const clearRoutings = () => routing.clearAll()

  const rejectDelegation = async (delegationId: string, reason: string) => {
    if (routing.has(delegationId) || taskByDelegation.has(delegationId))
      throw new Error(strings().harness.platform.alreadyStarted)
    if (settled.has(delegationId)) throw new Error(strings().harness.platform.alreadyDone)
    routing.clear(delegationId)
    settled.add(delegationId)
    await send(delegationId, { status: 'rejected', rejectReason: reason })
  }

  return {
    receiveAssigned,
    delegationChanged,
    receiveReworked,
    confirmationAnswered,
    relayedAway,
    routingHubBotId: routing.hubBotId,
    routingTools: routing.tools,
    pendingRoutings: routing.pending,
    assignDelegation: routing.confirm,
    commandsAllowedFor,
    taskTools,
    taskStarted,
    taskStatus,
    taskFinished,
    taskStopped,
    taskInterrupted,
    reconcile,
    abortDelegation,
    rejectDelegation,
    clearRoutings,
    persistUnreported: (entries) => link()?.persistUnreported(entries),
    unreportedSaved: () => link()?.unreportedSaved() ?? [],
  }
}
