import type { Context } from 'hono'
import { HttpError, clientIp, isVersionAtLeast, rateLimit } from './httputil'
import { licenseByHash, sha256, touchLicense, userById, theOrg } from './store/users'
import type { Db } from './db/db'
import type { OrgRow } from './store/users'
import type { UserRow } from './store/users'

/** 认证与授权：凭据只有许可一种（Bearer）；org 作用域从许可解析出来，绝不信请求体。 */

export interface Auth {
  orgId: string
  org: OrgRow
  userId: string
  role: 'admin' | 'user'
  licenseId: string
  clientVersion: string
  ip: string
  user: UserRow
}

export const applyRateLimit = rateLimit(3_600_000, 10, '准入申请')
export const pollRateLimit = rateLimit(60_000, 60, '申请状态轮询')
export const uploadRateLimit = rateLimit(3_600_000, 120, '上传')
export const delegationRateLimit = rateLimit(3_600_000, 240, '委派创建')

const TOKEN_PREFIX = 'Bearer '

/** Bearer 许可 → sha256 → license 行（未撤销）→ 用户与 org。每次请求都查库：停用即刻生效。 */
export async function authenticate(db: Db, c: Context): Promise<Auth> {
  const header = c.req.header('authorization') ?? ''
  if (!header.startsWith(TOKEN_PREFIX)) throw new HttpError(401, '缺少许可：先用平台地址和用户名申请准入')
  const [row] = [await licenseByHash(db, sha256(header.slice(TOKEN_PREFIX.length).trim()))]
  if (!row) throw new HttpError(401, '许可无效或已撤销')
  const account = await userById(db, row.userId)
  if (!account) throw new HttpError(401, '许可无效或已撤销')
  if (account.status === 'disabled') throw new HttpError(403, '账号已被管理员停用')
  const orgRow = await theOrg(db)
  if (!orgRow) throw new HttpError(500, '平台尚未初始化')
  const clientVersion = c.req.header('x-client-version') ?? ''
  if (!isVersionAtLeast(clientVersion, orgRow.settings.minClientVersion))
    throw new HttpError(
      426,
      `客户端版本过低（${clientVersion}），平台要求至少 ${orgRow.settings.minClientVersion}，请升级 New Bot`,
    )
  // lastSeenAt 只是「最近在线」的参考值，写失败不影响这次请求
  void touchLicense(db, row.id).catch(() => undefined)
  return {
    orgId: orgRow.id,
    org: orgRow,
    userId: account.id,
    role: roleOf(account.role),
    licenseId: row.id,
    clientVersion,
    ip: clientIp(c),
    user: account,
  }
}

/** 角色列就是 'admin' | 'user' 两个值：列里存了别的就拒绝服务，而不是硬转。 */
const roleOf = (value: string): Auth['role'] =>
  value === 'admin' || value === 'user'
    ? value
    : (() => {
        throw new Error(`未知角色：${value}`)
      })()

export function requireAdmin(auth: Auth) {
  if (auth.role !== 'admin') throw new HttpError(403, '只有管理员能做这件事')
}
