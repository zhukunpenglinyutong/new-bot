import { z } from 'zod'
import { BotId, Shape } from '../bot'
import { BIO_MAX } from './exposure'

/** 名片：清单里一个 bot 在平台上的公开信息。完整职责、记忆与密钥永不上传。 */

export const CardCapabilities = z.object({
  mcpServers: z.array(z.string()), // names only, never tools or keys
  hasWebSearch: z.boolean(),
  flowNames: z.array(z.string()),
})
export type CardCapabilities = z.infer<typeof CardCapabilities>

/** active: 在名录里、可接新委派；removed: 已移出清单，不接新委派，在途委派跑完照常回传。 */
export const BotCardStatus = z.enum(['active', 'removed'])
export type BotCardStatus = z.infer<typeof BotCardStatus>

/** 平台唯一 id = `${userId}:${localBotId}`，自包含「谁的哪个 bot」。 */
export const platformBotIdOf = (userId: string, localBotId: string) => `${userId}:${localBotId}`

export const BotCard = z.object({
  platformBotId: z.string(),
  userId: z.string(),
  userName: z.string(),
  localBotId: BotId,
  name: z.string(),
  shape: Shape,
  color: z.string(),
  bio: z.string().max(BIO_MAX),
  isDefaultReceiving: z.boolean(),
  capabilities: CardCapabilities,
  isOnline: z.boolean(),
  isEnabled: z.boolean(), // false: the console disabled this card; new delegations are refused, running ones go on
  clientVersion: z.string(),
  status: BotCardStatus,
  mountedAt: z.string(), // ISO, when it joined the exposure list
})
export type BotCard = z.infer<typeof BotCard>
