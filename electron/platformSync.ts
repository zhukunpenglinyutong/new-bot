import type { BotCard, CardCapabilities } from '../shared/platform/botCard'
import type { ExposureItem } from '../shared/platform/exposure'
import type { MeView } from '../shared/platform/org'
import type { PlatformClient } from './platformClient'

/** 清单与名片的对账：本地现状与平台名片 diff，缺的补、变的改、多的删。 */

/** 名片内容与本地现状一致（名字、外形、简介、能力、版本都一样）：改了任何一样都要重推。 */
function sameCard(
  card: BotCard,
  input: {
    name: string
    shape: string
    color: string
    bio: string
    capabilities: CardCapabilities
    clientVersion: string
  },
): boolean {
  const sameList = (a: string[], b: string[]) =>
    a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n')
  return (
    card.name === input.name &&
    card.shape === input.shape &&
    card.color === input.color &&
    card.bio === input.bio &&
    card.clientVersion === input.clientVersion &&
    card.capabilities.hasWebSearch === input.capabilities.hasWebSearch &&
    sameList(card.capabilities.mcpServers, input.capabilities.mcpServers) &&
    sameList(card.capabilities.flowNames, input.capabilities.flowNames)
  )
}

/** 按照本地清单与平台名片做 diff：返回要 PUT 的（从未上架/被移出/改过内容或接收标记）与要 DELETE 的。 */
function diffCards(
  me: MeView,
  exposure: ExposureItem[],
  inputOf: (localBotId: string, bio: string, receiving: boolean) => Parameters<PlatformClient['putCard']>[1],
): { put: ExposureItem[]; remove: string[] } {
  const mine = new Map(me.cards.map((card) => [card.localBotId, card]))
  const wanted = new Set(exposure.map((item) => item.localBotId))
  const put = exposure.filter((item) => {
    const card: BotCard | undefined = mine.get(item.localBotId)
    if (!card || card.status !== 'active' || card.isDefaultReceiving !== item.isDefaultReceiving) return true
    let input
    try {
      input = inputOf(item.localBotId, item.bio, item.isDefaultReceiving)
    } catch {
      return false // 本地已经没有这个 bot：镜像删除在调用方处理，对账不因它中断
    }
    return !sameCard(card, input)
  })
  const remove = me.cards
    .filter((card) => card.status === 'active' && !wanted.has(card.localBotId))
    .map((card) => card.localBotId)
  return { put, remove }
}

/** 全量对账（重连、安装后、清单变更时跑）：diff → 逐张 PUT/DELETE → 返回平台眼中我的最新名片。 */
export async function reconcileCards(
  client: PlatformClient,
  exposure: ExposureItem[],
  inputOf: (localBotId: string, bio: string, receiving: boolean) => Parameters<PlatformClient['putCard']>[1],
): Promise<MeView> {
  const me = await client.me()
  const { put, remove } = diffCards(me, exposure, inputOf)
  let latest = me
  for (const item of put)
    latest = await client.putCard(item.localBotId, inputOf(item.localBotId, item.bio, item.isDefaultReceiving))
  for (const localBotId of remove) latest = await client.deleteCard(localBotId)
  return latest
}
