import { z } from 'zod'
import { BotId } from '../shared/bot'
import { ExposureItem } from '../shared/platform/exposure'
import { strings } from '../shared/strings'
import type { PlatformLink } from './platformLink'

/** 平台协作的桥方法：安装、准入与偏好（名录、任务板、流程库的方法随各自的功能进来）。 */

interface PlatformHandlersContext {
  platformLink: PlatformLink
}

export function createPlatformHandlers(context: PlatformHandlersContext) {
  const { platformLink } = context
  const PlatformApply = z.object({
    serverUrl: z
      .string()
      .url()
      .max(2000)
      .refine(
        (value) =>
          new URL(value).protocol === 'https:' || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(value),
        { message: strings().platform.errors.plainHttp },
      ),
    platformUsername: z.string().trim().min(1).max(40),
    bots: ExposureItem.array().min(1).max(200),
    receivingBotId: BotId,
  })
  const PlatformPrefs = z.object({
    receivingBotId: z.string().nullable().optional(),
    publishingBotId: z.string().nullable().optional(),
    routingMode: z.enum(['butler', 'direct']).optional(),
    autoStart: z.boolean().optional(),
    adminBotId: z.string().nullable().optional(),
    butlerBotId: z.string().nullable().optional(),
    usageReport: z.boolean().optional(),
  })

  const handlers = {
    getPlatform: () => platformLink.view(),
    installPlatform: () => platformLink.install(),
    uninstallPlatform: async () => platformLink.uninstall(),
    applyPlatform: (input: unknown) => platformLink.apply(PlatformApply.parse(input)),
    setPlatformPrefs: (prefs: unknown) => platformLink.setPrefs(PlatformPrefs.parse(prefs)),
  }

  return { handlers }
}
