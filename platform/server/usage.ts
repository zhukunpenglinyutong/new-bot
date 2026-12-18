import { Hono } from 'hono'
import type { Db } from './db/db'
import { authenticate } from './auth'
import { parseBody } from './httputil'
import { addUsageRows } from './store/usage'
import { UsageInput } from '../../shared/platform/requests'

/** 用量汇总（自愿上报，默认不上报）：本地明细永不离开成员电脑。 */

export function usageRoutes(db: Db) {
  return new Hono().post('/v1/usage', async (c) => {
    const auth = await authenticate(db, c)
    const input = await parseBody(c, UsageInput)
    await addUsageRows(db, auth.orgId, auth.userId, input)
    return c.json({ ok: true })
  })
}
