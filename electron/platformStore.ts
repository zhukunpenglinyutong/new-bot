import fs from 'node:fs'
import path from 'node:path'
import { safeStorage } from 'electron'
import { z } from 'zod'
import { ExposureItem, RoutingMode } from '../shared/platform/exposure'
import { strings } from '../shared/strings'

/** home/platform.bin：safeStorage 加密的平台凭据与本地偏好。文件存在即插件已安装，卸载即删除（沿用 model.bin 方案）。 */

const FILE_NAME = 'platform.bin'

const Saved = z.object({
  serverUrl: z.string(),
  license: z.string().optional(), // absent while an application is pending
  userId: z.string().optional(),
  exposure: z.array(ExposureItem).default([]),
  receivingBotId: z.string().nullable().default(null), // localBotId
  publishingBotId: z.string().nullable().default(null),
  // platform.bin written before the butler took the arrivals says main: it reads as butler, and is saved as butler from the next write on
  routingMode: z.preprocess((value) => (value === 'main' ? 'butler' : value), RoutingMode).default('butler'),
  autoStart: z.boolean().default(false), // 收到委派后不等确认就开工：默认关，等用户在路由卡上点「开工」
  adminBotId: z.string().nullable().default(null),
  butlerBotId: z.string().nullable().default(null),
  butlerDefaultsVersion: z.number().int().default(0), // 平台管家接过发布与接收缺省的版本（butlerDefaults.ts）：落后就再接一次，之后的选择都是用户自己的
  usageReport: z.boolean().default(false),
  delivered: z
    .array(z.object({ id: z.string(), status: z.string() }))
    .max(200)
    .default([]), // 结论投递过的 (委派, 状态)：重启后不重投重复通知
  unreported: z
    .array(
      z.object({
        delegationId: z.string(),
        status: z.enum(['done', 'failed']),
        text: z.string(),
        files: z.array(z.string()),
      }),
    )
    .default([]), // conclusions the platform has not accepted yet
  cursor: z.number().default(0), // the last event id the SSE client saw
  admission: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('none') }),
      z.object({ kind: z.literal('pending'), applicationId: z.string(), deviceCode: z.string() }),
      z.object({ kind: z.literal('rejected'), reason: z.string() }),
    ])
    .default({ kind: 'none' }),
})
type Saved = z.infer<typeof Saved>

export function createPlatformStore(dir: string) {
  const file = path.join(dir, FILE_NAME)
  let saved: Saved | null = read()

  function read(): Saved | null {
    if (!fs.existsSync(file)) return null
    try {
      return Saved.parse(JSON.parse(safeStorage.decryptString(fs.readFileSync(file))))
    } catch {
      // 密封它的钥匙串不在了：留着当证据，别覆盖（与 model.bin 同一处理）
      try {
        fs.renameSync(file, `${file}.unreadable-${Date.now()}`)
      } catch {
        /* nothing to rename: leave it */
      }
      return null
    }
  }

  return {
    isInstalled: () => saved !== null,
    view: () => saved,
    write(next: Saved) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error(strings().platform.connection.keychainUnavailable)
      fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify(next)), { mode: 0o600 })
      saved = next
    },
    /** 卸载：文件没了，插件就没了。 */
    remove() {
      fs.rmSync(file, { force: true })
      saved = null
    },
  }
}

export type PlatformStore = ReturnType<typeof createPlatformStore>
export type PlatformSaved = Saved
