import { useEffect, useState } from 'react'
import type { ApplicationRow } from '../../../server/store/users'
import { strings } from '../../../../shared/strings'
import { api, type UserRow } from '../api'
import { BotAvatarMini, Card, Dot, Empty, Pill, SearchField, timeOf, UserAvatar } from '../parts'

type Tab = 'users' | 'directory' | 'applications'

/** 申请一次拉全量：页签角标和三个 chips 的计数都要在完整列表上数，筛选只在本机做。 */
const loadApplications = (into: (rows: ApplicationRow[]) => void) =>
  api
    .applications()
    .then(into)
    .catch(() => undefined)

/** 成员页：三个页签——成员、名录 Bot、准入申请；行点开右侧抽屉（名录与最近委派）。 */
export function MembersPage({ revision }: { revision: number }) {
  const words = strings().console.members
  const [tab, setTab] = useState<Tab>('users')
  const [needle, setNeedle] = useState('')
  const [users, setUsers] = useState<UserRow[]>([])
  const [applications, setApplications] = useState<ApplicationRow[]>([])
  const [filter, setFilter] = useState<'pending' | 'decided' | 'all'>('pending')
  const [picked, setPicked] = useState<UserRow | null>(null)

  useEffect(() => {
    void revision // the SSE bump is the dependency itself: every bump (and the mount) refetches
    void api
      .users()
      .then(setUsers)
      .catch(() => undefined)
    void loadApplications(setApplications)
  }, [revision])

  const decide = async (id: string, approve: boolean, reason?: string) => {
    await api.post(`/console/api/applications/${id}/decision`, {
      approve,
      reason: approve ? undefined : reason || undefined,
    })
    await loadApplications(setApplications)
  }
  const low = needle.trim().toLowerCase()

  return (
    <div className="flex min-h-full flex-col">
      <div role="tablist" aria-label={strings().console.nav.members} className="flex gap-1 pb-3">
        {(
          [
            { id: 'users', label: words.tabUsers, count: users.length },
            { id: 'directory', label: words.tabDirectory, count: users.flatMap((user) => user.cards).length },
            {
              id: 'applications',
              label: words.tabApplications,
              count: applications.filter((row) => row.status === 'pending').length,
            },
          ] as const
        ).map((each) => (
          <button
            key={each.id}
            role="tab"
            aria-selected={tab === each.id}
            onClick={() => setTab(each.id)}
            className="flex h-8 items-center gap-1.5 rounded-full px-3.5 text-sm text-soft aria-selected:bg-ink aria-selected:text-white"
          >
            {each.label}
            {each.count > 0 && <span className="opacity-60 tabular-nums">{each.count}</span>}
          </button>
        ))}
      </div>
      {tab === 'users' && (
        <UsersTab
          users={users}
          needle={needle}
          onNeedle={setNeedle}
          low={low}
          onPick={setPicked}
          onReload={() => void api.users().then(setUsers)}
        />
      )}
      {tab === 'directory' && (
        <DirectoryTab users={users} needle={needle} low={low} onReload={() => void api.users().then(setUsers)} />
      )}
      {tab === 'applications' && (
        <ApplicationsTab
          rows={applications}
          filter={filter}
          onFilter={setFilter}
          needle={needle}
          low={low}
          onDecide={decide}
        />
      )}
      <MemberDrawer user={picked} onClose={() => setPicked(null)} />
    </div>
  )
}

function UsersTab({
  users,
  needle,
  onNeedle,
  low,
  onPick,
  onReload,
}: {
  users: UserRow[]
  needle: string
  onNeedle: (value: string) => void
  low: string
  onPick: (user: UserRow) => void
  onReload: () => void
}) {
  const words = strings().console.members
  const rows = users.filter(
    (user) => !low || `${user.name}/${user.cards.map((card) => card.name)}`.toLowerCase().includes(low),
  )
  const setStatus = async (userId: string, isEnabled: boolean) => {
    await api.post(`/console/api/users/${userId}/status`, { isEnabled })
    onReload()
  }
  return (
    <>
      <div className="flex items-center gap-2.5 pb-3">
        <SearchField value={needle} onChange={onNeedle} placeholder={words.searchUsers} />
        <span className="flex-1" />
        <p className="text-xs text-muted">{words.disableNote}</p>
      </div>
      <Card className="overflow-x-auto">
        {rows.length === 0 ? (
          <Empty text={words.usersEmpty} />
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs text-muted">
                <th className="px-3.5 py-2.5 font-medium">{words.user}</th>
                <th className="px-3.5 py-2.5 font-medium">{words.role}</th>
                <th className="px-3.5 py-2.5 font-medium">{words.cards}</th>
                <th className="px-3.5 py-2.5 font-medium">{strings().console.drawer.memberDelegations30}</th>
                <th className="px-3.5 py-2.5 font-medium">{words.status}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((user) => (
                <tr key={user.userId} className="border-b border-line last:border-none">
                  <td className="px-3.5 py-2">
                    <button onClick={() => onPick(user)} className="flex items-center gap-2.5 text-left">
                      <UserAvatar name={user.name} size={28} />
                      <span className="min-w-0">
                        <b className="block font-medium">{user.name}</b>
                        <small className="font-mono text-xs text-muted">{user.userId.slice(0, 8)}</small>
                      </span>
                    </button>
                  </td>
                  <td className="px-3.5 py-2">
                    <Pill tone={user.role === 'admin' ? 'ok' : 'quiet'}>
                      {user.role === 'admin' ? words.admin : words.member}
                    </Pill>
                  </td>
                  <td className="px-3.5 py-2 tabular-nums">{user.cards.length}</td>
                  <td className="px-3.5 py-2">
                    <span className="flex items-center gap-1.5">
                      <Dot status={user.cards.some((card) => card.isOnline) ? 'completed' : undefined} />
                      <span className="text-soft">{timeOf(user.createdAt).slice(0, 10)}</span>
                    </span>
                  </td>
                  <td className="px-3.5 py-2">
                    {user.status === 'active' ? words.active : <Pill tone="bad">{words.disabled}</Pill>}
                  </td>
                  <td className="px-3.5 py-2 text-right">
                    {user.role !== 'admin' && (
                      <button
                        onClick={() => void setStatus(user.userId, user.status !== 'active')}
                        className="rounded-full bg-surface px-3 py-1 text-xs shadow-ring"
                      >
                        {user.status === 'active' ? words.disable : words.enable}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  )
}

function DirectoryTab({
  users,
  needle,
  low,
  onReload,
}: {
  users: UserRow[]
  needle: string
  low: string
  onReload: () => void
}) {
  const words = strings().console.members
  const cards = users.flatMap((user) => user.cards.map((card) => ({ card, user })))
  const rows = cards.filter(
    ({ card, user }) => !low || `${card.name}/${user.name}/${card.bio}`.toLowerCase().includes(low),
  )
  const setCard = async (platformBotId: string, isEnabled: boolean) => {
    await api.post(`/console/api/cards/${platformBotId}/status`, { isEnabled })
    onReload()
  }
  return (
    <>
      <div className="flex items-center gap-2.5 pb-3">
        <SearchField value={needle} onChange={() => undefined} placeholder={words.searchBots} />
        <span className="flex-1" />
        <p className="text-xs text-muted">{words.cardNote}</p>
      </div>
      <Card className="overflow-x-auto">
        {rows.length === 0 ? (
          <Empty text={words.directoryEmpty} />
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs text-muted">
                <th className="px-3.5 py-2.5 font-medium">{words.tabDirectory}</th>
                <th className="px-3.5 py-2.5 font-medium">{words.bio}</th>
                <th className="px-3.5 py-2.5 font-medium">{words.receiving}</th>
                <th className="px-3.5 py-2.5 font-medium">{strings().console.delegations.status}</th>
                <th className="px-3.5 py-2.5 font-medium">{words.onlineY}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ card, user }) => (
                <tr key={card.platformBotId} className="border-b border-line last:border-none">
                  <td className="px-3.5 py-2">
                    <span className="flex items-center gap-2.5">
                      <BotAvatarMini color={card.color} />
                      <span className="min-w-0">
                        <b className="block font-medium">{card.name}</b>
                        <small className="text-xs text-muted">{user.name}</small>
                      </span>
                    </span>
                  </td>
                  <td className="max-w-70 truncate px-3.5 py-2 text-soft">{card.bio}</td>
                  <td className="px-3.5 py-2">{card.isDefaultReceiving && <Pill tone="ok">{words.receiving}</Pill>}</td>
                  <td className="px-3.5 py-2">
                    {card.isEnabled ? words.active : <Pill tone="bad">{words.disabled}</Pill>}
                  </td>
                  <td className="px-3.5 py-2">
                    <Dot
                      status={card.isOnline ? 'completed' : undefined}
                      className={card.isOnline ? '' : 'opacity-60'}
                    />
                  </td>
                  <td className="px-3.5 py-2 text-right">
                    <button
                      onClick={() => void setCard(card.platformBotId, !card.isEnabled)}
                      className="rounded-full bg-surface px-3 py-1 text-xs whitespace-nowrap shadow-ring"
                    >
                      {card.isEnabled ? words.disableCard : words.enableCard}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  )
}

import { ApplicationsTab } from './ApplicationsTab'
import { MemberDrawer } from './MemberDrawer'
