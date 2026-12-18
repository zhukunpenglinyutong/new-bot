import type { DelegationStatus } from '../../shared/platform/delegation'
import { strings } from '../../shared/strings'

/** 委派状态的视觉语义：文字、胶囊色调与状态点。任务板、名录、首页共用，别处不另写一份。 */

export const statusLabel = (status: DelegationStatus) => {
  const words = strings().platform.board
  const labels: Record<DelegationStatus, string> = {
    pending: words.statusPending,
    accepted: words.statusAccepted,
    running: words.statusRunning,
    completed: words.statusCompleted,
    approved: words.statusApproved,
    closed: words.statusClosed,
    failed: words.statusFailed,
    rejected: words.statusRejected,
    canceled: words.statusCanceled,
    expired: words.statusExpired,
  }
  return labels[status]
}

export const statusTone = (status: DelegationStatus): 'ok' | 'warn' | 'bad' | 'quiet' =>
  status === 'completed' || status === 'approved'
    ? 'ok'
    : status === 'running' || status === 'accepted'
      ? 'warn'
      : status === 'pending'
        ? 'quiet'
        : 'bad'

/** 状态点：进行中呼吸，待接收空心，交付与验收蓝，异常红，撤回与过期灰。 */
export function StatusDot({ status }: { status: DelegationStatus }) {
  const tone =
    status === 'running' || status === 'accepted'
      ? 'bg-working motion-safe:animate-pulse'
      : status === 'completed' || status === 'approved'
        ? 'bg-accent'
        : status === 'failed' || status === 'rejected'
          ? 'bg-danger'
          : status === 'pending'
            ? 'bg-transparent shadow-ring'
            : 'bg-muted'
  return <span className={`size-1.5 shrink-0 rounded-full ${tone}`} />
}
