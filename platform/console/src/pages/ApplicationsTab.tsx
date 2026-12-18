import { useState } from 'react'
import type { ApplicationRow } from '../../../server/store/users'
import { strings } from '../../../../shared/strings'
import { Card, Chip, Chips, Pill, SearchField, timeOf, UserAvatar } from '../parts'

export function ApplicationsTab({
  rows,
  filter,
  onFilter,
  needle,
  low,
  onDecide,
}: {
  rows: ApplicationRow[]
  filter: 'pending' | 'decided' | 'all'
  onFilter: (filter: 'pending' | 'decided' | 'all') => void
  needle: string
  low: string
  onDecide: (id: string, approve: boolean, reason?: string) => Promise<void>
}) {
  const words = strings().console.members
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const pending = rows.filter((row) => row.status === 'pending')
  const decided = rows.filter((row) => row.status !== 'pending')
  const matches = (row: ApplicationRow) => !low || row.username.toLowerCase().includes(low)
  return (
    <>
      <div className="flex items-center gap-2.5 pb-3">
        <Chips>
          <Chip pressed={filter === 'pending'} onClick={() => onFilter('pending')}>
            {words.applicationsPending} <span className="opacity-60 tabular-nums">{pending.length}</span>
          </Chip>
          <Chip pressed={filter === 'decided'} onClick={() => onFilter('decided')}>
            {words.applicationsDecided} <span className="opacity-60 tabular-nums">{decided.length}</span>
          </Chip>
          <Chip pressed={filter === 'all'} onClick={() => onFilter('all')}>
            {strings().console.delegations.all} <span className="opacity-60 tabular-nums">{rows.length}</span>
          </Chip>
        </Chips>
        <span className="flex-1" />
        <SearchField value={needle} onChange={() => undefined} placeholder={words.searchApplicants} />
      </div>
      {pending.length === 0 ? (
        <Card className="px-4 py-10 text-center">
          <p className="text-sm font-medium">{words.applicationEmpty}</p>
        </Card>
      ) : (
        <div className="flex flex-col gap-2.5">
          {pending.filter(matches).map((row) => (
            <ApplicationRowCard
              key={row.id}
              row={row}
              reason={reasons[row.id] ?? ''}
              onReason={(reason) => setReasons((current) => ({ ...current, [row.id]: reason }))}
              onDecide={onDecide}
            />
          ))}
        </div>
      )}
      {decided.length > 0 && (
        <>
          <h3 className="pt-5 pb-2.5 text-md font-semibold">{words.recentDecided}</h3>
          <Card>
            {decided
              .filter(matches)
              .slice(0, 6)
              .map((row) => (
                <div
                  key={row.id}
                  className="flex items-center gap-2.5 border-t border-line px-4 py-2.5 first:border-t-0"
                >
                  <UserAvatar name={row.username} size={26} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {row.username}{' '}
                      <span className="font-normal text-soft">
                        · {row.bots.map((bot) => bot.localBotId).join('、')}
                      </span>
                    </p>
                    <p className="truncate text-xs text-muted">
                      {words.appliedAt(timeOf(row.createdAt), row.sourceIp)}
                      {row.status === 'rejected' && row.decidedAt
                        ? ` · ${row.username} → ${words.applicationRejected}`
                        : ''}
                    </p>
                  </div>
                  <Pill tone={row.status === 'approved' ? 'ok' : 'bad'}>
                    {row.status === 'approved' ? words.applicationApproved : words.applicationRejected}
                  </Pill>
                </div>
              ))}
          </Card>
        </>
      )}
    </>
  )
}

function ApplicationRowCard({
  row,
  reason,
  onReason,
  onDecide,
}: {
  row: ApplicationRow
  reason: string
  onReason: (reason: string) => void
  onDecide: (id: string, approve: boolean, reason?: string) => Promise<void>
}) {
  const words = strings().console.members
  const [rejecting, setRejecting] = useState(false)
  return (
    <Card className="flex items-start gap-3 p-4">
      <UserAvatar name={row.username} size={36} />
      <div className="min-w-0 flex-1">
        <p className="text-md font-semibold">
          {row.username} <span className="font-normal text-soft">{words.tabApplications}</span>
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-soft">
          <span>{words.appliedAt(timeOf(row.createdAt), row.sourceIp)}</span>
          <span className="flex items-center gap-1 text-working-ink">
            <svg
              viewBox="0 0 24 24"
              width="12"
              height="12"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20 6 9 17l-5-5" />
            </svg>
            {words.deviceVerified}
          </span>
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {row.bots.map((bot) => (
            <span
              key={bot.localBotId}
              className="flex h-7 items-center gap-1.5 rounded-full bg-canvas pr-2.5 pl-1.5 text-sm shadow-ring"
            >
              <b className="font-medium">{bot.localBotId}</b>
              {bot.isDefaultReceiving && <Pill tone="ok">{words.receiving}</Pill>}
            </span>
          ))}
        </div>
        {rejecting && (
          <div className="mt-2.5 flex items-center gap-2">
            <input
              value={reason}
              onChange={(event) => onReason(event.target.value)}
              placeholder={words.rejectReason}
              className="min-w-0 flex-1 rounded-md border border-line bg-canvas px-2.5 py-1.5 text-sm outline-none placeholder:text-muted"
            />
            <button
              onClick={() => void onDecide(row.id, false, reason)}
              className="rounded-full bg-danger px-3 py-1.5 text-sm font-medium text-white"
            >
              {strings().console.overview.confirmReject}
            </button>
            <button onClick={() => setRejecting(false)} className="rounded-full px-2.5 py-1.5 text-sm text-soft">
              {strings().ui.cancel}
            </button>
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-col gap-2">
        <button
          onClick={() => void onDecide(row.id, true)}
          className="rounded-full bg-ink px-5 py-1.5 text-sm font-medium text-white"
        >
          {words.approve}
        </button>
        <button
          onClick={() => setRejecting((on) => !on)}
          className="rounded-full bg-surface px-5 py-1.5 text-sm shadow-ring"
        >
          {words.reject}
        </button>
      </div>
    </Card>
  )
}

/** 成员抽屉：三个数字、名录里的 Bot、最近委派、停用。 */
