import type { Delegation, DelegationConfirmation } from '../shared/platform/delegation'
import type { DirectoryView } from '../shared/platform/directory'
import type { PlatformEvent } from '../shared/platform/events'
import type { SharedFlow } from '../shared/platform/sharedFlow'
import type { BoardView, PlatformNotice } from '../shared/platform/view'

/** 委派落地（harness/delegations）在 electron 侧的挂钩。 */
export interface PlatformDelegateHooks {
  receiveAssigned(delegation: Delegation): Promise<void>
  delegationChanged(delegation: Delegation): Promise<void>
  /** 退回后的续跑：按原单再来一轮，带上上一轮结论与退回说明。 */
  receiveReworked(delegation: Delegation): Promise<void>
  /** 发起方答了执行中的确认：把答复交给正在等待的任务。 */
  confirmationAnswered(confirmation: DelegationConfirmation): void
  /** 这单转给了别人：收起本地的路由卡。 */
  relayedAway(delegationId: string): void
  reconcile(openReceived: Delegation[]): Promise<void>
  rejectDelegation(delegationId: string, reason: string): Promise<void>
  abortDelegation(delegationId: string): Promise<void>
}

/** SSE 事件的分发：平台触达客户端的动作只有这几类（白名单写死在 shared/platform/events）。
 * 发起方/接收方的缓存合并留在 platformLink（board/directory/flows 是它的私有缓存），这里只决定「谁收什么」。 */

interface EventsContext {
  userId: () => string | undefined
  delegate: () => PlatformDelegateHooks | null
  onNotice: (notice: PlatformNotice) => void
  patchBoard: (box: 'sent' | 'received', delegation: Delegation) => void
  onBoard: (board: BoardView) => void
  onDirectory: (view: DirectoryView) => void
  onFlows: (flows: SharedFlow[]) => void
  flows: () => SharedFlow[]
  onDelegationResult: (delegation: Delegation) => void
  downloadResultFiles: (delegation: Delegation) => void
  /** questioned 要显示委派标题：从看板缓存里找（问的人是发起方，单子在自己发出的那一侧）。 */
  titleOf: (delegationId: string) => string
}

export function dispatchEvent(context: EventsContext, event: PlatformEvent) {
  switch (event.kind) {
    case 'delegation.assigned': {
      if (event.delegation.toUserId === context.userId()) {
        void context.delegate()?.receiveAssigned(event.delegation)
        context.onNotice({ kind: 'delegation-received', delegation: event.delegation })
      }
      return
    }
    case 'delegation.changed': {
      if (event.delegation.fromUserId === context.userId()) {
        context.patchBoard('sent', event.delegation)
        context.onNotice({
          kind: 'delegation-changed',
          id: event.delegation.id,
          status: event.delegation.status,
          title: event.delegation.title,
          ...(event.delegation.statusText ? { statusText: event.delegation.statusText } : {}),
          ...(event.delegation.rejectReason ? { rejectReason: event.delegation.rejectReason } : {}),
        })
        context.onDelegationResult(event.delegation) // 结论投回发布 bot 的聊天（复用 task-result 投递）
        context.downloadResultFiles(event.delegation)
      }
      if (event.delegation.toUserId === context.userId()) {
        context.patchBoard('received', event.delegation)
        void context.delegate()?.delegationChanged(event.delegation)
      }
      return
    }
    case 'delegation.reworked': {
      if (event.delegation.toUserId === context.userId()) {
        context.patchBoard('received', event.delegation)
        const note = event.delegation.deliveries?.at(-1)?.reworkNote ?? ''
        context.onNotice({ kind: 'delegation-reworked', delegation: event.delegation, note })
        void context.delegate()?.receiveReworked(event.delegation)
      }
      return
    }
    case 'delegation.relayed': {
      // 发起方与原接收方各自刷新看板；原接收方收起路由卡。新接收方走 delegation.assigned。
      if (event.delegation.fromUserId === context.userId()) context.patchBoard('sent', event.delegation)
      if (event.delegation.relayFrom?.userId === context.userId()) {
        context.patchBoard('received', event.delegation)
        context.delegate()?.relayedAway(event.delegation.id)
      }
      return
    }
    case 'delegation.questioned':
      context.onNotice({
        kind: 'questioned',
        delegationId: event.confirmation.delegationId,
        title: context.titleOf(event.confirmation.delegationId),
        question: event.confirmation.question,
        options: event.confirmation.options,
      })
      return
    case 'delegation.answered': {
      context.delegate()?.confirmationAnswered(event.confirmation)
      return
    }
    case 'delegation.reminded':
      context.onNotice({ kind: 'reminded', id: event.id, fromUserName: event.fromUserName })
      return
    case 'flow.published':
    case 'flow.updated': {
      context.onFlows([event.flow, ...context.flows().filter((flow) => flow.id !== event.flow.id)])
      context.onNotice(
        event.kind === 'flow.published'
          ? { kind: 'flow-published', flow: event.flow }
          : { kind: 'flow-updated', flow: event.flow, toVersion: event.toVersion },
      )
      return
    }
    case 'presence.changed':
    case 'directory.changed':
      return // 名录与在线状态的缓存更新走 getDirectory/getBoard 的全量刷新与对账
    case 'org.notice':
      context.onNotice({ kind: 'org-notice', title: event.title, text: event.text })
      return
    case 'report.weekly':
      context.onNotice({ kind: 'weekly', created: event.report.created })
      return
    default:
      return event satisfies never
  }
}
