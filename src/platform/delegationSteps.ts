import type { Delegation } from '../../shared/platform/delegation'
import { strings } from '../../shared/strings'
import { locale } from '../../shared/language'
import { statusLabel } from './delegationStatus'

/** 委派详情的过程步进条（收到、受理、执行、交付）：从委派自身的状态字段算出每一步，终态原因落在对应的步上。 */

type DelegationStep = { bar: 'done' | 'now' | 'bad' | 'todo'; label: string; note: string }

export const whenOf = (at: string) => new Date(at).toLocaleString(locale())

export const stepsOf = (delegation: Delegation): DelegationStep[] => {
  const words = strings().platform.board
  const routing = strings().platform.routingCard.routing
  const received: DelegationStep = { bar: 'done', label: words.stepReceived, note: whenOf(delegation.createdAt) }
  switch (delegation.status) {
    case 'pending':
      return [
        received,
        { bar: 'now', label: words.stepAccepted, note: routing },
        { bar: 'todo', label: words.stepRunning, note: '' },
        { bar: 'todo', label: words.stepDelivered, note: '' },
      ]
    case 'accepted':
      return [
        received,
        { bar: 'done', label: words.stepAccepted, note: acceptedNote(delegation) },
        { bar: 'now', label: words.stepRunning, note: '' },
        { bar: 'todo', label: words.stepDelivered, note: '' },
      ]
    case 'running':
      return [
        received,
        { bar: 'done', label: words.stepAccepted, note: acceptedNote(delegation) },
        {
          bar: 'now',
          label: words.stepRunning,
          note: delegation.statusText ?? runNote(delegation.acceptedAt, new Date().toISOString()),
        },
        { bar: 'todo', label: words.stepDelivered, note: deadlineNote(delegation) },
      ]
    case 'completed':
      return [
        received,
        { bar: 'done', label: words.stepAccepted, note: acceptedNote(delegation) },
        {
          bar: 'done',
          label: words.stepRunning,
          note: runNote(delegation.acceptedAt, delegation.completedAt ?? delegation.createdAt),
        },
        { bar: 'done', label: words.stepDelivered, note: words.verdictAwaiting },
      ]
    case 'approved':
      return [
        received,
        { bar: 'done', label: words.stepAccepted, note: acceptedNote(delegation) },
        { bar: 'done', label: words.stepRunning, note: '' },
        {
          bar: 'done',
          label: words.stepDelivered,
          note: `${whenOf(delegation.completedAt ?? delegation.createdAt)} · ${words.verdictApproved}`,
        },
      ]
    case 'closed':
    case 'failed':
      return [
        received,
        { bar: 'done', label: words.stepAccepted, note: acceptedNote(delegation) },
        { bar: 'done', label: words.stepRunning, note: '' },
        {
          bar: delegation.status === 'failed' ? 'bad' : 'done',
          label: words.stepDelivered,
          note:
            delegation.failureReason ??
            `${whenOf(delegation.completedAt ?? delegation.createdAt)} · ${statusLabel(delegation.status)}`,
        },
      ]
    case 'rejected':
      return [received, { bar: 'bad', label: words.stepAccepted, note: delegation.rejectReason ?? '' }]
    case 'canceled':
    case 'expired':
      return [received, { bar: 'todo', label: statusLabel(delegation.status), note: '' }]
  }
}

const acceptedNote = (delegation: Delegation) =>
  `${whenOf(delegation.acceptedAt ?? delegation.createdAt)}${delegation.executorBotName ? ` → ${delegation.executorBotName}` : ''}`
const deadlineNote = (delegation: Delegation) =>
  delegation.deadlineAt ? whenOf(delegation.deadlineAt) : strings().platform.board.noDeadline
const runNote = (from: string | undefined, to: string) => {
  const minutes = from ? Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 60_000)) : 0
  return minutes > 0 ? strings().platform.board.runFor(minutes) : ''
}
