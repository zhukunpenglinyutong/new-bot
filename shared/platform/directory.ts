import { z } from 'zod'
import { BotCard } from './botCard'

/** 名录：谁有什么 bot、归属者是谁、能做什么、在不在线。 */

export const DirectoryUser = z.object({
  userId: z.string(),
  name: z.string(),
  isOnline: z.boolean(),
  role: z.enum(['admin', 'user']),
  cards: z.array(BotCard), // active only; a removed or disabled card is not listed
})
export type DirectoryUser = z.infer<typeof DirectoryUser>

export const DirectoryView = z.object({
  users: z.array(DirectoryUser),
})
export type DirectoryView = z.infer<typeof DirectoryView>
