import { useEffect, useMemo, useState } from 'react'
import type { Delegation } from '../../../../shared/platform/delegation'
import { strings } from '../../../../shared/strings'
import { api } from '../api'
import { Drawer } from '../Drawer'
import { Card, Chip, Chips, Empty, SearchField, Stepper, StatusPill, statusLabel, timeOf, UserAvatar } from '../parts'

const BUCKETS = ['all', 'running', 'pending', 'completed', 'abnormal', 'closed'] as const
type Bucket = (typeof BUCKETS)[number]

const inBucket = (row: Delegation, which: Bucket) =>
  which === 'all' ||
  (which === 'running' && (row.status === 'running' || row.status === 'accepted')) ||
  row.status === which ||
  (which === 'abnormal' && (row.status === 'failed' || row.status === 'rejected')) ||
  (which === 'closed' && (row.status === 'canceled' || row.status === 'expired' || row.status === 'closed'))

/** 委派台账：状态 chips + 搜索 + 导出；点行开右侧抽屉看路线、过程与结论。 */
export function DelegationsPage({ revision }: { revision: number }) {
  const words = strings().console.delegations
  const [rows, setRows] = useState<Delegation[]>([])
  const [filter, setFilter] = useState<Bucket>('all')
  const [needle, setNeedle] = useState('')
  const [picked, setPicked] = useState<Delegation | null>(null)

  useEffect(() => {
    void revision // the SSE bump is the dependency itself: every bump (and the mount) refetches
    void api
      .delegations()
      .then(setRows)
      .catch(() => undefined)
  }, [revision])

  const matches = useMemo(() => {
    const low = needle.trim().toLowerCase()
    return rows.filter(
      (row) =>
        inBucket(row, filter) &&
        (!low ||
          `${row.title}/${row.fromUserName}/${row.toUserId}/${row.executorBotName ?? ''}`.toLowerCase().includes(low)),
    )
  }, [rows, filter, needle])

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex items-center gap-2.5 pb-3">
        <Chips>
          {(
            [
              ['all', words.all],
              ['running', words.running],
              ['pending', words.pending],
              ['completed', words.completed],
              ['abnormal', words.abnormal],
              ['closed', words.closed],
            ] as const satisfies readonly [Bucket, string][]
          ).map(([which, label]) => (
            <Chip key={which} pressed={filter === which} onClick={() => setFilter(which)}>
              {label}{' '}
              <span className="opacity-60 tabular-nums">{rows.filter((row) => inBucket(row, which)).length}</span>
            </Chip>
          ))}
        </Chips>
        <span className="flex-1" />
        <SearchField value={needle} onChange={setNeedle} placeholder={words.search} width="w-55" />
        <a
          href="/console/api/delegations/export.csv"
          download
          className="flex h-8.5 items-center rounded-full bg-surface px-3 text-sm shadow-ring"
        >
          {words.exportCsv}
        </a>
      </div>
      <Card className="overflow-x-auto">
        {matches.length === 0 ? (
          <Empty text={words.empty} />
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs text-muted">
                <th className="w-[30%] px-3.5 py-2.5 font-medium">{words.title}</th>
                <th className="px-3.5 py-2.5 font-medium">
                  {words.from} → {words.to}
                </th>
                <th className="px-3.5 py-2.5 font-medium">{words.executor}</th>
                <th className="px-3.5 py-2.5 font-medium">{words.status}</th>
                <th className="px-3.5 py-2.5 font-medium">{words.at}</th>
              </tr>
            </thead>
            <tbody>
              {matches.slice(0, 60).map((row) => {
                const overdue =
                  row.deadlineAt !== undefined &&
                  (row.status === 'pending' || row.status === 'accepted' || row.status === 'running') &&
                  Date.parse(row.deadlineAt) < Date.now()
                return (
                  <tr
                    key={row.id}
                    onClick={() => setPicked(row)}
                    className="border-b border-line cursor-pointer last:border-none hover:bg-canvas"
                  >
                    <td className="px-3.5 py-2.5">
                      <b className="block font-medium">{row.title}</b>
                      <small className="font-mono text-xs text-muted">{row.id.slice(0, 12)}</small>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span className="flex items-center gap-1.5 whitespace-nowrap">
                        <UserAvatar name={row.fromUserName} size={18} />
                        {row.fromUserName}
                        <span className="text-muted">→</span>
                        <UserAvatar name={row.toUserId.slice(0, 8)} size={18} />
                        {row.toUserId.slice(0, 8)}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-soft">
                      {row.executorBotName ?? (row.status === 'pending' ? words.unassigned : '—')}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <StatusPill status={row.status} overdue={overdue} />
                    </td>
                    <td className="px-3.5 py-2.5 text-xs whitespace-nowrap text-soft">{timeOf(row.createdAt)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Card>
      <p className="pt-3 text-xs text-muted">{words.terminalNote}</p>
      <DelegationDrawer delegation={picked} onClose={() => setPicked(null)} />
    </div>
  )
}

function DelegationDrawer({ delegation, onClose }: { delegation: Delegation | null; onClose: () => void }) {
  const words = strings().console.drawer
  const [copied, setCopied] = useState('')
  const copy = (id: string) => {
    navigator.clipboard
      .writeText(id)
      .then(() => setCopied(words.copied))
      .catch(() => setCopied(''))
    setTimeout(() => setCopied(''), 1600)
  }
  return (
    <Drawer open={delegation !== null} onClose={onClose} labelledBy="delegation-drawer-title">
      {delegation && (
        <>
          <div className="flex items-start gap-3 border-b border-line p-4.5 pb-3">
            <div className="min-w-0 flex-1">
              <StatusPill status={delegation.status} />
              <h2 id="delegation-drawer-title" className="mt-1.5 text-lg leading-snug font-semibold">
                {delegation.title}
              </h2>
              <p className="mt-1 font-mono text-xs text-muted">
                {delegation.id.slice(0, 14)} · {timeOf(delegation.createdAt)}
              </p>
            </div>
            <button onClick={onClose} className="grid size-7 shrink-0 place-items-center rounded-full text-muted">
              <svg
                viewBox="0 0 24 24"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              >
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4.5">
            <div>
              <p className="mb-2 text-xs font-medium text-soft">{words.route}</p>
              <div className="flex flex-wrap items-center gap-2">
                <RoutePerson name={delegation.fromUserName} role={words.sender} bot={delegation.fromBotName} />
                <span className="text-muted">→</span>
                <RoutePerson name={delegation.toUserId.slice(0, 8)} role={words.receiver} />
                {delegation.executorBotName && (
                  <>
                    <span className="text-muted">→</span>
                    <RoutePerson name={delegation.executorBotName} role={words.actualExecutor} />
                  </>
                )}
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-soft">{words.process}</p>
              <Stepper steps={drawerSteps(delegation)} />
            </div>
            <div>
              <p className="mb-1.5 text-xs font-medium text-soft">{words.instruction}</p>
              <p className="text-md leading-relaxed">{delegation.instruction}</p>
            </div>
            {delegation.attachments.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-soft">{words.attachments}</p>
                <div className="flex flex-wrap gap-1.5">
                  {delegation.attachments.map((file) => (
                    <span
                      key={file.fileId}
                      className="flex h-6.5 items-center gap-1.5 rounded-xs bg-canvas px-2.5 text-sm shadow-ring"
                    >
                      {file.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {delegation.resultText && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-soft">{strings().platform.board.result}</p>
                <div className="rounded-md bg-canvas p-3 text-sm leading-relaxed whitespace-pre-wrap">
                  {delegation.resultText}
                </div>
              </div>
            )}
            <dl className="mt-auto grid grid-cols-16 gap-x-2.5 gap-y-1.5 text-sm">
              <dt className="text-soft">{words.deadline}</dt>
              <dd>{delegation.deadlineAt ? timeOf(delegation.deadlineAt) : '—'}</dd>
              <dt className="text-soft">{words.commands}</dt>
              <dd className="text-soft">{words.commandsBlocked}</dd>
            </dl>
          </div>
          <div className="flex items-center gap-2 border-t border-line px-4.5 py-2.5">
            <button
              onClick={() => copy(delegation.id)}
              className="rounded-full bg-surface px-3 py-1 text-sm shadow-ring"
            >
              {copied || words.copyId}
            </button>
            <span className="flex-1" />
            <button onClick={onClose} className="rounded-full px-3 py-1 text-sm text-soft">
              {words.close}
            </button>
          </div>
        </>
      )}
    </Drawer>
  )
}

function RoutePerson({ name, role, bot }: { name: string; role: string; bot?: string }) {
  return (
    <span className="flex items-center gap-2">
      <UserAvatar name={name} size={26} />
      <span>
        <b className="block text-sm font-medium">{name}</b>
        <small className="text-xs text-muted">{bot ? `${role} · ${bot}` : role}</small>
      </span>
    </span>
  )
}

/** 台账抽屉的过程步进条：与桌面端同一套推法，从委派字段算出。 */
const drawerSteps = (
  delegation: Delegation,
): { bar: 'done' | 'now' | 'bad' | 'todo'; label: string; note: string }[] => {
  const words = strings().console.delegations
  const boardWords = strings().platform.board
  const when = (at: string | undefined) => (at ? timeOf(at) : '')
  const received = { bar: 'done' as const, label: boardWords.stepReceived, note: when(delegation.createdAt) }
  const accepted = { bar: 'done' as const, label: boardWords.stepAccepted, note: when(delegation.acceptedAt) }
  switch (delegation.status) {
    case 'pending':
      return [received, { bar: 'now', label: boardWords.stepAccepted, note: boardWords.statusPending }]
    case 'accepted':
      return [received, accepted, { bar: 'now', label: boardWords.stepRunning, note: delegation.statusText ?? '' }]
    case 'running':
      return [
        received,
        accepted,
        { bar: 'now', label: boardWords.stepRunning, note: delegation.statusText ?? '' },
        { bar: 'todo', label: boardWords.stepDone, note: delegation.deadlineAt ? timeOf(delegation.deadlineAt) : '' },
      ]
    case 'completed':
      return [
        received,
        accepted,
        { bar: 'done', label: boardWords.stepRunning, note: '' },
        { bar: 'done', label: boardWords.stepDone, note: when(delegation.completedAt) },
      ]
    case 'approved':
    case 'closed':
      return [
        received,
        accepted,
        { bar: 'done', label: boardWords.stepRunning, note: '' },
        {
          bar: 'done',
          label: boardWords.stepDone,
          note: `${when(delegation.completedAt)} · ${statusLabel(delegation.status)}`,
        },
      ]
    case 'failed':
      return [
        received,
        accepted,
        { bar: 'bad', label: boardWords.stepDone, note: delegation.failureReason ?? words.statusFailed },
      ]
    case 'rejected':
      return [
        received,
        { bar: 'bad', label: boardWords.stepAccepted, note: delegation.rejectReason ?? words.statusRejected },
      ]
    case 'canceled':
    case 'expired':
      return [received, { bar: 'todo', label: statusLabel(delegation.status), note: '' }]
  }
}
