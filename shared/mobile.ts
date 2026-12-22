import { Accepted, Receipt, Permissions, SharedThread } from './mobileSession'
import { z } from 'zod'
import { BotId, BOT_NAME_MAX } from './bot'

const Protocol = z.int().positive().max(65535)
const Code = z.string().regex(/^\d{6}$/)
// Unpadded base64url leaves four zero bits in a 16-byte invitation and two in a 32-byte grant.
const Invitation = z.string().regex(/^[\w-]{21}[AQgw]$/)
const Token = z.string().regex(/^[\w-]{42}[AEIMQUYcgkosw048]$/)
const PhoneName = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[^\p{C}]+$/u)
const PublicBot = z.strictObject({ id: BotId, name: z.string().min(1).max(BOT_NAME_MAX) })
type PublicBot = z.infer<typeof PublicBot>

export const MobileRequest = z.strictObject({
  versions: z
    .array(Protocol)
    .min(1)
    .max(8)
    .refine((values) => new Set(values).size === values.length),
  capability: z.literal('botNames'),
})
export const MobilePair = MobileRequest.extend({
  invite: Invitation,
  phone: PhoneName,
  code: Code,
})
const ProtocolOne = { protocol: z.literal(1), botNames: z.literal(1) }
export const MobileFrame = z.discriminatedUnion('kind', [
  Accepted,
  Receipt,
  z
    .strictObject({
      kind: z.literal('session'),
      protocol: z.literal([2, 3]),
      seq: z.int().nonnegative(),
      grant: z.uuid(),
      recipient: z.string().min(1).max(512).nullable().optional(),
      permissions: Permissions,
      bots: z.array(PublicBot).max(256),
      threads: z.array(SharedThread).max(8),
    })
    .refine(({ bots, threads, permissions, protocol, recipient }) => {
      if ((protocol === 3) !== (recipient !== undefined)) return false
      if (protocol === 2 && permissions.includes('handoff')) return false
      const ids = new Set(bots.map((bot) => bot.id))
      if (ids.size !== bots.length) return false
      if (!permissions.includes('read')) return !threads.length
      return (
        threads.length === ids.size &&
        new Set(threads.map((thread) => thread.id)).size === ids.size &&
        threads.every((thread) => ids.has(thread.id))
      )
    }),
  z.strictObject({ kind: z.literal('grant'), ...ProtocolOne, token: Token }),
  z.strictObject({
    kind: z.literal('bots'),
    ...ProtocolOne,
    seq: z.int().nonnegative(),
    bots: z
      .array(PublicBot)
      .max(256)
      .refine((bots) => new Set(bots.map((bot) => bot.id)).size === bots.length),
  }),
  z.strictObject({
    kind: z.literal('error'),
    error: z.enum(['upgrade', 'invalid', 'revoked', 'expired', 'denied', 'offline', 'busy']),
  }),
  z.strictObject({ kind: z.literal('removed') }),
])
export type MobileFrame = z.infer<typeof MobileFrame>

const BotIds = z
  .array(BotId)
  .min(1)
  .max(256)
  .refine((ids) => new Set(ids).size === ids.length)
export const MobileApproval = z.strictObject({ code: Code, botIds: BotIds, permissions: Permissions.optional() })
export const MobileGrant = z.strictObject({
  id: z.uuid(),
  phone: PhoneName,
  botIds: BotIds,
  permissions: Permissions.optional(),
  recipient: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
})
export interface MobileView {
  isOn: boolean
  invitation: string | null
  pending: { id: string; phone: string; canChoose?: boolean; canHandoff?: boolean; recipient?: string | null } | null
  phones: { id: string; phone: string; botIds: string[]; isOnline: boolean }[]
  bots: PublicBot[]
}
export interface MobileBridge {
  read: () => Promise<MobileView>
  setEnabled: (isOn: boolean) => Promise<void>
  invite: () => Promise<void>
  cancel: () => Promise<void>
  answer: (requestId: string, approval: z.infer<typeof MobileApproval> | null) => Promise<void>
  revoke: (phoneId: string) => Promise<void>
  subscribe: (listener: (view: MobileView) => void) => () => void
}
