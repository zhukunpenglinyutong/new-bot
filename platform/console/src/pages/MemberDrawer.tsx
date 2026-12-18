import { useEffect, useState } from 'react'
import type { Delegation } from '../../../../shared/platform/delegation'
import { strings } from '../../../../shared/strings'
import { api, type UserRow } from '../api'
import { Drawer } from '../Drawer'
import { BotAvatarMini, Card, Dot, Pill, StatusPill, timeOf, UserAvatar } from '../parts'

export function MemberDrawer({ user, onClose }: { user: UserRow | null; onClose: () => void }) {
  const words = strings().console.drawer
  const [delegations, setDelegations] = useState<Delegation[]>([])
  useEffect(() => {
    if (!user) return
    void api
      .delegations()
      .then((rows) =>
        setDelegations(
          rows.filter((row) => row.fromUserId === user.userId || row.toUserId === user.userId).slice(0, 4),
        ),
      )
      .catch(() => undefined)
  }, [user])
  const setStatus = async (userId: string, isEnabled: boolean) => {
    await api.post(`/console/api/users/${userId}/status`, { isEnabled })
    onClose()
  }
  return (
    <Drawer open={user !== null} onClose={onClose} labelledBy="member-drawer-title">
      {user && (
        <>
          <div className="flex items-start gap-3 border-b border-line p-4.5 pb-3">
            <UserAvatar name={user.name} size={40} />
            <div className="min-w-0 flex-1">
              <h2 id="member-drawer-title" className="text-lg font-semibold">
                {user.name}
              </h2>
              <p className="mt-0.5 text-xs text-muted">
                <span className="font-mono">{user.userId.slice(0, 8)}</span> ·{' '}
                {user.role === 'admin' ? strings().console.members.admin : strings().console.members.member} ·{' '}
                {words.memberSince(timeOf(user.createdAt).slice(0, 10))}
              </p>
            </div>
            <button onClick={onClose} className="grid size-7 place-items-center rounded-full text-muted">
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
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                strings().console.drawer.memberBots,
                strings().console.drawer.memberSuccessRate,
                strings().console.drawer.memberDelegations30,
              ].map((label, index) => (
                <div key={label}>
                  <p className="text-xl font-semibold tabular-nums">
                    {[user.cards.length, '—', delegations.length][index]}
                  </p>
                  <p className="mt-0.5 text-xs text-soft">{label}</p>
                </div>
              ))}
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-soft">{words.memberBots}</p>
              <Card>
                {user.cards.length === 0 ? (
                  <p className="px-3.5 py-3 text-sm text-muted">{strings().console.members.directoryEmpty}</p>
                ) : (
                  user.cards.map((card) => (
                    <div
                      key={card.platformBotId}
                      className="flex items-center gap-2.5 border-t border-line px-3.5 py-2.5 first:border-t-0"
                    >
                      <BotAvatarMini color={card.color} />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 text-sm font-medium">
                          {card.name}
                          {card.isDefaultReceiving && <Pill tone="ok">{strings().console.members.receiving}</Pill>}
                        </p>
                        <p className="truncate text-xs text-soft">{card.bio}</p>
                      </div>
                      <Dot status={card.isOnline ? 'completed' : undefined} />
                    </div>
                  ))
                )}
              </Card>
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-soft">{words.memberRecent}</p>
              <Card>
                {delegations.length === 0 ? (
                  <p className="px-3.5 py-3 text-sm text-muted">{strings().console.delegations.empty}</p>
                ) : (
                  delegations.map((row) => (
                    <div
                      key={row.id}
                      className="flex items-center gap-2.5 border-t border-line px-3.5 py-2.5 first:border-t-0"
                    >
                      <Dot status={row.status} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{row.title}</p>
                        <p className="truncate text-xs text-soft">
                          {row.fromUserName} → {row.executorBotName ?? row.toUserId.slice(0, 8)}
                        </p>
                      </div>
                      <StatusPill status={row.status} />
                    </div>
                  ))
                )}
              </Card>
            </div>
            {user.role !== 'admin' && (
              <div className="mt-auto flex items-center gap-3">
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="shrink-0 text-danger"
                >
                  <path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z" />
                </svg>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{words.disableMember}</p>
                  <p className="text-xs text-muted">{words.disableMemberNote}</p>
                </div>
                <button
                  onClick={() => void setStatus(user.userId, false)}
                  className="shrink-0 rounded-full bg-surface px-3.5 py-1 text-sm text-danger shadow-ring"
                >
                  {strings().console.members.disable}
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </Drawer>
  )
}
