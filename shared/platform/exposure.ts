import { z } from 'zod'
import { BotId } from '../bot'

/** 平台协作插件的本地侧：用户暴露给平台的 bot 清单，和只有本机知道的路由偏好。 */

export const BIO_MAX = 80

/** 委派到达后怎么接待：butler = 接收方的平台管家接待，由它定执行者（默认）；direct = 直达接收 bot。
 * 早期的安装存的是 main（那时由主 Bot 接待）：platformStore 读进来时换成 butler。 */
/** 委派到达后怎么接待：butler = 接收方的平台管家接待，由它定执行者（默认）；direct = 直达接收 bot。
 * 早期的安装存的是 main（那时由主 Bot 接待）：platformStore 读进来时换成 butler。 */
export const RoutingMode = z.enum(['butler', 'direct'])
export type RoutingMode = z.infer<typeof RoutingMode>

/** 清单里一个 bot：随准入上报，此后在平台菜单里增删维护；allowTaskCommands 是对组织开关的按 bot 覆盖。 */
export const ExposureItem = z.object({
  localBotId: BotId,
  bio: z.string().trim().max(BIO_MAX),
  isDefaultReceiving: z.boolean(),
  allowTaskCommands: z.boolean().optional(), // absent: follow the org's switch
})
export type ExposureItem = z.infer<typeof ExposureItem>
