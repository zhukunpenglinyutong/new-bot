import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from './db/db'
import type { Bus } from './bus'
import { authenticate, requireAdmin } from './auth'
import { HttpError, parseBody } from './httputil'
import { botCard } from './db/schema'
import { cardById, cardsOfUser, removeCard, setCardEnabled, upsertCard } from './store/cards'
import { openDelegationIdsTo } from './store/delegations'
import { revokeLicensesOf, setUserStatus } from './store/users'
import { recordAudit } from './store/audit'
import { directoryChanged, directoryView, meView, presenceChanged, userIdsOfOrg } from './domain'
import { changeWith } from './deliver'
import { CardInput } from '../../shared/platform/requests'
import { platformBotIdOf } from '../../shared/platform/botCard'

/** 名录与清单：me、directory、名片同步（PUT/DELETE），以及控制台用的停用/启用。 */

export function directoryRoutes(db: Db, bus: Bus) {
  return (
    new Hono()
      .get('/v1/me', async (c) => {
        const auth = await authenticate(db, c)
        return c.json(await meView(db, auth))
      })
      /** 卸载告知：本机删掉插件时顺手把名片下架、许可全撤。尽力而为，平台不可达也不阻塞卸载。 */
      .delete('/v1/me', async (c) => {
        const auth = await authenticate(db, c)
        const cards = await cardsOfUser(db, auth.userId)
        for (const card of cards) if (card.status === 'active') await removeCard(db, card.id)
        await revokeLicensesOf(db, auth.userId)
        const orgIds = await userIdsOfOrg(db, auth.orgId)
        await presenceChanged(db, bus, auth.orgId, orgIds, auth.userId, false)
        await directoryChanged(db, bus, auth.orgId, orgIds, auth.userId)
        await recordAudit(db, {
          orgId: auth.orgId,
          actorUserId: auth.userId,
          actorName: auth.user.name,
          action: 'user.uninstalled',
          target: auth.userId,
          detail: { cards: cards.length },
        })
        return c.json({ ok: true })
      })
      .get('/v1/directory', async (c) => {
        const auth = await authenticate(db, c)
        const view = await directoryView(db, auth.orgId)
        const needle = (c.req.query('q') ?? '').toLowerCase()
        if (!needle) return c.json(view)
        return c.json({
          users: view.users
            .map((user_) => ({
              ...user_,
              cards: user_.cards.filter((card) =>
                `${user_.name}/${card.name}/${card.bio}`.toLowerCase().includes(needle),
              ),
            }))
            .filter((user_) => user_.cards.length || user_.name.toLowerCase().includes(needle)),
        })
      })
      /** 清单同步：发布/更新名片都走这里（改名、改外形、改简介、换接收标记）。 */
      .put('/v1/bots/:localBotId/card', async (c) => {
        const auth = await authenticate(db, c)
        const input = await parseBody(c, CardInput)
        const platformBotId = platformBotIdOf(auth.userId, c.req.param('localBotId'))
        await upsertCard(db, auth.orgId, platformBotId, auth.userId, input)
        if (input.isDefaultReceiving) await soleReceivingCard(db, auth.userId, platformBotId)
        await directoryChanged(db, bus, auth.orgId, await userIdsOfOrg(db, auth.orgId), auth.userId)
        await recordAudit(db, {
          orgId: auth.orgId,
          actorUserId: auth.userId,
          actorName: auth.user.name,
          action: 'card.synced',
          target: platformBotId,
          detail: { name: input.name, isDefaultReceiving: input.isDefaultReceiving },
        })
        return c.json(await meView(db, auth))
      })
      /** 移出清单：名片下架、不再接新委派，在途委派跑完照常回传。 */
      .delete('/v1/bots/:localBotId/card', async (c) => {
        const auth = await authenticate(db, c)
        const platformBotId = platformBotIdOf(auth.userId, c.req.param('localBotId'))
        const card = await cardById(db, platformBotId)
        if (!card) throw new HttpError(404, '清单里没有这个 Bot')
        await removeCard(db, platformBotId)
        await directoryChanged(db, bus, auth.orgId, await userIdsOfOrg(db, auth.orgId), auth.userId)
        await recordAudit(db, {
          orgId: auth.orgId,
          actorUserId: auth.userId,
          actorName: auth.user.name,
          action: 'card.removed',
          target: platformBotId,
          detail: { name: card.name },
        })
        return c.json(await meView(db, auth))
      })
      /** 控制台：停用/恢复单张名片（挡新委派不挡在途，可恢复）。 */
      .post('/console/api/cards/:platformBotId/status', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const { isEnabled } = await parseBody(c, z.object({ isEnabled: z.boolean() }))
        const platformBotId = c.req.param('platformBotId')
        const card = await cardById(db, platformBotId)
        if (!card) throw new HttpError(404, '查无此名片')
        await setCardEnabled(db, platformBotId, isEnabled)
        if (!isEnabled) await db.update(botCard).set({ isDefaultReceiving: false }).where(eq(botCard.id, platformBotId))
        const orgIds = await userIdsOfOrg(db, auth.orgId)
        bus.pushConsole(orgIds, { kind: 'card.changed', platformBotId, isEnabled })
        await directoryChanged(db, bus, auth.orgId, orgIds, card.userId)
        await recordAudit(db, {
          orgId: auth.orgId,
          actorUserId: auth.userId,
          actorName: auth.user.name,
          action: isEnabled ? 'card.enabled' : 'card.disabled',
          target: platformBotId,
          detail: { name: card.name },
        })
        return c.json({ ok: true })
      })
      /** 控制台：停用/启用用户。停用 = 撤销全部许可 + 名片下线 + 其接收方在途委派批量标 failed。 */
      .post('/console/api/users/:userId/status', async (c) => {
        const auth = await authenticate(db, c)
        requireAdmin(auth)
        const { isEnabled } = await parseBody(c, z.object({ isEnabled: z.boolean() }))
        const userId = c.req.param('userId')
        const orgIds = await userIdsOfOrg(db, auth.orgId)
        let failed = 0
        if (!isEnabled) {
          await revokeLicensesOf(db, userId)
          const open = await openDelegationIdsTo(db, userId)
          failed = open.length
          for (const id of open)
            await changeWith(db, bus, auth.orgId, orgIds, id, 'failed', { failureReason: '接收方已被管理员停用' })
          await presenceChanged(db, bus, auth.orgId, orgIds, userId, false)
        }
        const updated = await setUserStatus(db, userId, isEnabled)
        await directoryChanged(db, bus, auth.orgId, orgIds, userId)
        await recordAudit(db, {
          orgId: auth.orgId,
          actorUserId: auth.userId,
          actorName: auth.user.name,
          action: isEnabled ? 'user.enabled' : 'user.disabled',
          target: userId,
          detail: { name: updated?.name, failedDelegations: failed },
        })
        return c.json({ ok: true })
      })
  )
}

/** 一个用户只有一张接收卡：换成这张时，把别的卡上的标记清掉。 */
async function soleReceivingCard(db: Db, userId: string, platformBotId: string) {
  const cards = await cardsOfUser(db, userId)
  const stale = cards.filter((card) => card.id !== platformBotId && card.isDefaultReceiving).map((card) => card.id)
  for (const id of stale)
    await db.update(botCard).set({ isDefaultReceiving: false, updatedAt: new Date() }).where(eq(botCard.id, id))
}
