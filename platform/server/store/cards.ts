import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/db'
import { botCard } from '../db/schema'
import { iso } from '../httputil'
import { checked } from './checked'
import { Shape } from '../../../shared/bot'
import type { BotCard } from '../../../shared/platform/botCard'
import { BotCardStatus, CardCapabilities } from '../../../shared/platform/botCard'
import type { ExposureItem } from '../../../shared/platform/exposure'

/** 名片（bot_card）：清单同步的落点。平台唯一 id = `${userId}:${localBotId}`，由调用方算好传进来。 */

type CardRow = typeof botCard.$inferSelect

export const toBotCard = (row: CardRow, userName: string): BotCard => ({
  platformBotId: row.id,
  userId: row.userId,
  userName,
  localBotId: row.localBotId,
  name: row.name,
  shape: Shape.catch('blob').parse(row.shape),
  color: row.color,
  bio: row.bio,
  isDefaultReceiving: row.isDefaultReceiving,
  capabilities: checked(CardCapabilities, row.capabilities, '名片能力'),
  isOnline: row.isOnline,
  isEnabled: row.isEnabled,
  clientVersion: row.clientVersion,
  status: checked(BotCardStatus, row.status, '名片状态'),
  mountedAt: iso(row.mountedAt),
})

export interface CardInput {
  name: string
  shape: string
  color: string
  bio: string
  isDefaultReceiving: boolean
  capabilities: CardCapabilities
  clientVersion: string
}

export async function upsertCard(db: Db, orgId: string, platformBotId: string, userId: string, input: CardInput) {
  const values = {
    id: platformBotId,
    orgId,
    userId,
    localBotId: platformBotId.slice(userId.length + 1),
    ...input,
    status: 'active' as const,
    updatedAt: new Date(),
  }
  const [row] = await db
    .insert(botCard)
    .values(values)
    .onConflictDoUpdate({ target: botCard.id, set: { ...values, mountedAt: undefined } })
    .returning()
  return row
}

/** 移出清单：标 removed、不接新委派，在途委派跑完照常回传。顺手下线：断线广播只管 active 卡。 */
export async function removeCard(db: Db, platformBotId: string) {
  await db
    .update(botCard)
    .set({ status: 'removed', isDefaultReceiving: false, isOnline: false, updatedAt: new Date() })
    .where(eq(botCard.id, platformBotId))
}

/** 控制台的恢复：移出清单的可恢复版。 */
export async function setCardEnabled(db: Db, platformBotId: string, isEnabled: boolean) {
  const [row] = await db
    .update(botCard)
    .set({ isEnabled, updatedAt: new Date() })
    .where(eq(botCard.id, platformBotId))
    .returning()
  return row
}

export async function cardById(db: Db, platformBotId: string) {
  const [row] = await db.select().from(botCard).where(eq(botCard.id, platformBotId))
  return row
}

export async function cardsOfUser(db: Db, userId: string) {
  return db.select().from(botCard).where(eq(botCard.userId, userId)).orderBy(botCard.mountedAt)
}

export async function cardsOfOrg(db: Db, orgId: string) {
  return db.select().from(botCard).where(eq(botCard.orgId, orgId))
}

export async function setCardsOnline(db: Db, userId: string, isOnline: boolean) {
  await db
    .update(botCard)
    .set({ isOnline, updatedAt: new Date() })
    .where(and(eq(botCard.userId, userId), eq(botCard.status, 'active')))
}

/** 不点名委派要落的卡：active、enabled、标记了接收的那张；没有就找 active 的第一张。 */
export async function defaultReceivingCard(db: Db, userId: string) {
  const cards = await cardsOfUser(db, userId)
  const active = cards.filter((card) => card.status === 'active' && card.isEnabled)
  return active.find((card) => card.isDefaultReceiving) ?? active[0]
}

/** 准入铺名片：清单里的每个 bot 一张 active 卡。 */
export async function createCardsForUser(
  db: Db,
  orgId: string,
  userId: string,
  items: ExposureItem[],
  clientVersion: string,
) {
  const cards = []
  for (const item of items) {
    cards.push(
      await upsertCard(db, orgId, `${userId}:${item.localBotId}`, userId, {
        name: item.localBotId, // the client's first sync (PUT card) brings the real name and look
        shape: 'blob',
        color: '#1E1E22',
        bio: item.bio,
        isDefaultReceiving: item.isDefaultReceiving,
        capabilities: { mcpServers: [], hasWebSearch: false, flowNames: [] },
        clientVersion,
      }),
    )
  }
  return cards
}
