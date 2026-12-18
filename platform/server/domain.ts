import { and, eq } from 'drizzle-orm'
import type { Db } from './db/db'
import { botCard, flowInstall } from './db/schema'
import type { Bus } from './bus'
import { delegationById, fullDelegation } from './store/delegations'
import { cardsOfOrg, setCardsOnline, toBotCard, defaultReceivingCard } from './store/cards'
import { installCount, toSharedFlow, versionsOf, visibleVersion } from './store/flows'
import { usersOfOrg } from './store/users'
import type { DirectoryView } from '../../shared/platform/directory'
import type { MeView, OrgSettings } from '../../shared/platform/org'
import type { SharedFlow } from '../../shared/platform/sharedFlow'
import type { Auth } from './auth'

/** 路由层共用的小逻辑：名录视图、在线状态广播、委派事件分发、me 视图。 */

export async function userIdsOfOrg(db: Db, orgId: string) {
  return (await usersOfOrg(db, orgId)).map((row) => row.id)
}

/** 名录：active 且启用的名片，按用户分组，带在线状态。 */
export async function directoryView(db: Db, orgId: string): Promise<DirectoryView> {
  const [accounts, cards] = await Promise.all([usersOfOrg(db, orgId), cardsOfOrg(db, orgId)])
  return {
    users: accounts
      .filter(
        (account): account is typeof account & { role: 'admin' | 'user' } =>
          account.status === 'active' && (account.role === 'admin' || account.role === 'user'),
      )
      .map((account) => ({
        userId: account.id,
        name: account.name,
        role: account.role,
        isOnline: cards.some((card) => card.userId === account.id && card.isOnline),
        cards: cards
          .filter((card) => card.userId === account.id && card.status === 'active' && card.isEnabled)
          .map((card) => toBotCard(card, account.name)),
      })),
  }
}

/** 一个用户的在线状态变了：落库它的全部 active 名片，并广播 presence.changed。 */
export async function presenceChanged(
  db: Db,
  bus: Bus,
  orgId: string,
  userIds: string[],
  userId: string,
  isOnline: boolean,
) {
  await setCardsOnline(db, userId, isOnline)
  const cards = await db.select().from(botCard).where(eq(botCard.userId, userId))
  for (const card of cards) {
    if (card.status !== 'active') continue
    await bus.broadcast(orgId, userIds, { kind: 'presence.changed', platformBotId: card.id, isOnline })
  }
}

/** 一张名片或一个用户变了：广播 directory.changed。停用的用户带空清单，客户端把他的名片收走。 */
export async function directoryChanged(db: Db, bus: Bus, orgId: string, userIds: string[], userId: string) {
  const accounts = await usersOfOrg(db, orgId)
  const account = accounts.find((row) => row.id === userId)
  if (!account) return
  const cards =
    account.status === 'active'
      ? (await db.select().from(botCard).where(eq(botCard.userId, userId))).filter(
          (card) => card.status === 'active' && card.isEnabled,
        )
      : []
  await bus.broadcast(orgId, userIds, {
    kind: 'directory.changed',
    user: {
      userId: account.id,
      name: account.name,
      isOnline: cards.some((card) => card.isOnline),
      role: account.role === 'admin' ? ('admin' as const) : ('user' as const),
      cards: cards.map((card) => toBotCard(card, account.name)),
    },
  })
}

/** 委派对象双方都收 delegation.changed（发起方看进度，接收方对账）；控制台也收到状态口径的一条。 */
export async function delegationChanged(db: Db, bus: Bus, orgId: string, userIds: string[], delegationId: string) {
  const row = await delegationById(db, delegationId)
  if (!row) return
  const full = await fullDelegation(db, row)
  const audience = [...new Set([row.fromUserId, row.toUserId])].filter((id) => userIds.includes(id))
  await bus.broadcast(orgId, audience, { kind: 'delegation.changed', delegation: full })
  bus.pushConsole(userIds, { kind: 'delegation.changed', delegationId, status: full.status })
}

/** 名录里给不点名委派兜底：无有效接收卡就 rejected，原因可读（送达校验）。 */
export async function resolveTarget(db: Db, toUserId: string, toBotId: string | undefined) {
  if (toBotId) {
    const [card] = await db.select().from(botCard).where(eq(botCard.id, toBotId))
    // 名片必须属于接收人本人：否则可以指 A 用户的 Bot 让委派落到 B 的信箱里
    if (!card || card.userId !== toUserId || card.status !== 'active' || !card.isEnabled)
      return { ok: false as const, reason: '指定的 Bot 已下架或停用，委派无法送达' }
    return { ok: true as const, card }
  }
  const card = await defaultReceivingCard(db, toUserId)
  if (!card) return { ok: false as const, reason: '对方没有可接收委派的 Bot（接收 Bot 已下架或未暴露）' }
  return { ok: true as const, card }
}

/** /v1/me：我的身份、组织、组织设置、我的全部名片（含 removed，客户端 diff 对账用）。 */
export async function meView(db: Db, auth: Auth): Promise<MeView> {
  const cards = await db.select().from(botCard).where(eq(botCard.userId, auth.userId))
  return {
    userId: auth.userId,
    name: auth.user.name,
    role: auth.role,
    orgName: auth.org.name,
    org: auth.org.settings,
    cards: cards.map((card) => toBotCard(card, auth.user.name)),
  }
}

/** 流程列表的摘要行：最新可见版本、安装数、我在哪些版本装过、作者名。 */
export async function flowSummaries(
  db: Db,
  flowRows: {
    id: string
    authorUserId: string
    name: string
    when: string
    dependencyNote: string | null
    status: string
    createdAt: Date
  }[],
  settings: OrgSettings,
  authorNames: Map<string, string>,
  userId: string,
): Promise<SharedFlow[]> {
  const summaries: SharedFlow[] = []
  for (const row of flowRows) {
    const versions = await versionsOf(db, row.id)
    const latest = visibleVersion(versions, settings.flowReview)
    if (!latest) continue
    const mine = await db
      .select({ version: flowInstall.version })
      .from(flowInstall)
      .where(and(eq(flowInstall.flowId, row.id), eq(flowInstall.userId, userId)))
    summaries.push({
      ...toSharedFlow(row, await installCount(db, row.id), latest.version, new Date(latest.publishedAt)),
      authorName: authorNames.get(row.authorUserId) ?? '',
      ...(mine.length > 0 ? { myVersion: Math.max(...mine.map((entry) => entry.version)) } : {}),
    })
  }
  return summaries.sort((a, b) => b.latestPublishedAt.localeCompare(a.latestPublishedAt))
}
