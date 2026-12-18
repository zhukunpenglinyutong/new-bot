import { z } from 'zod'
import { createHash, randomBytes } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/db'
import { application, license, org, user } from '../db/schema'
import { iso } from '../httputil'
import { OrgSettings, ORG_SETTINGS_DEFAULTS } from '../../../shared/platform/org'
import { checked } from './checked'
import { ExposureItem } from '../../../shared/platform/exposure'

/** 用户、许可、准入申请与组织。许可只落 sha256；token 本身只在签发的那一刻存在。 */

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

const newToken = () => randomBytes(32).toString('hex')

export interface OrgRow {
  id: string
  name: string
  settings: OrgSettings
}

export async function theOrg(db: Db): Promise<OrgRow | undefined> {
  const [row] = await db.select().from(org).limit(1)
  return (
    row && {
      id: row.id,
      name: row.name,
      settings: { ...ORG_SETTINGS_DEFAULTS, ...checked(OrgSettings.partial(), row.settings, '组织设置') },
    }
  )
}

export async function createOrg(db: Db, id: string, name: string, settings?: Partial<OrgSettings>): Promise<OrgRow> {
  const [row] = await db
    .insert(org)
    .values({ id, name, settings: { ...ORG_SETTINGS_DEFAULTS, ...settings } })
    .returning()
  return {
    id: row.id,
    name: row.name,
    settings: { ...ORG_SETTINGS_DEFAULTS, ...checked(OrgSettings.partial(), row.settings, '组织设置') },
  }
}

export async function saveOrgSettings(db: Db, orgId: string, settings: OrgSettings) {
  await db.update(org).set({ settings }).where(eq(org.id, orgId))
}

export type UserRow = typeof user.$inferSelect

export async function userById(db: Db, id: string) {
  const [row] = await db.select().from(user).where(eq(user.id, id))
  return row
}

export async function usersOfOrg(db: Db, orgId: string) {
  return db.select().from(user).where(eq(user.orgId, orgId)).orderBy(user.createdAt)
}

export async function createUser(db: Db, fields: { id: string; orgId: string; name: string; role: 'admin' | 'user' }) {
  const [row] = await db
    .insert(user)
    .values({ ...fields, status: 'active' })
    .returning()
  return row
}

export async function setUserStatus(db: Db, userId: string, isEnabled: boolean) {
  const [row] = await db
    .update(user)
    .set(isEnabled ? { status: 'active', disabledAt: null } : { status: 'disabled', disabledAt: new Date() })
    .where(eq(user.id, userId))
    .returning()
  return row
}

/** 签发一张许可：32B 随机，服务端只存哈希。 */
export async function issueLicense(db: Db, userId: string, deviceName: string) {
  const token = newToken()
  const [row] = await db
    .insert(license)
    .values({
      id: `l${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
      userId,
      tokenHash: sha256(token),
      deviceName,
    })
    .returning()
  return { token, row }
}

export async function licenseByHash(db: Db, tokenHash: string) {
  const [row] = await db.select().from(license).where(eq(license.tokenHash, tokenHash))
  return row && row.revokedAt === null ? row : undefined
}

export async function touchLicense(db: Db, id: string) {
  await db.update(license).set({ lastSeenAt: new Date() }).where(eq(license.id, id))
}

/** 停用即撤销：该用户的全部许可失效，已下发的 token 立刻变成废纸。 */
export async function revokeLicensesOf(db: Db, userId: string) {
  await db.update(license).set({ revokedAt: new Date() }).where(eq(license.userId, userId))
}

export interface ApplicationRow {
  id: string
  orgId: string
  username: string
  bots: ExposureItem[]
  sourceIp: string
  status: 'pending' | 'approved' | 'rejected'
  userId: string | null
  decidedBy: string | null
  decidedAt: string | null
  createdAt: string
}

const toApplication = (row: typeof application.$inferSelect): ApplicationRow => ({
  id: row.id,
  orgId: row.orgId,
  username: row.username,
  bots: checked(z.array(ExposureItem), row.bots, '申请清单'),
  sourceIp: row.sourceIp,
  status: checked(z.enum(['pending', 'approved', 'rejected']), row.status, '申请状态'),
  userId: row.userId,
  decidedBy: row.decidedBy,
  decidedAt: row.decidedAt ? iso(row.decidedAt) : null,
  createdAt: iso(row.createdAt),
})

export async function createApplication(
  db: Db,
  fields: { id: string; orgId: string; username: string; bots: ExposureItem[]; deviceCode: string; sourceIp: string },
) {
  const [row] = await db
    .insert(application)
    .values({
      id: fields.id,
      orgId: fields.orgId,
      username: fields.username,
      bots: fields.bots,
      deviceCodeHash: sha256(fields.deviceCode),
      sourceIp: fields.sourceIp,
      status: 'pending',
    })
    .returning()
  return toApplication(row)
}

export async function applicationById(db: Db, id: string) {
  const [row] = await db.select().from(application).where(eq(application.id, id))
  return row && toApplication(row)
}

/** The raw hash, for the double-factor check the route does with the caller's device code. */
export async function applicationHash(db: Db, id: string) {
  const [row] = await db.select().from(application).where(eq(application.id, id))
  return row
}

export async function applicationsOf(db: Db, orgId: string, status?: 'pending' | 'approved' | 'rejected') {
  const rows = await db
    .select()
    .from(application)
    .where(status ? and(eq(application.orgId, orgId), eq(application.status, status)) : eq(application.orgId, orgId))
    .orderBy(application.createdAt)
  return rows.map(toApplication)
}

/** 批准落地后把申请指到新建的用户；开放模式没有管理员，decidedBy 记申请人自己。 */
export async function setApplicationUser(db: Db, applicationId: string, userId: string) {
  await db.update(application).set({ userId }).where(eq(application.id, applicationId))
}

export async function decideApplication(
  db: Db,
  id: string,
  status: 'approved' | 'rejected',
  admin: { userId: string },
  newUserId?: string,
) {
  // 只从 pending 起改：并发的第二次批准（或批准一份已拒绝的申请）在这里落空，建不出第二个用户
  const [row] = await db
    .update(application)
    .set({ status, decidedBy: admin.userId, decidedAt: new Date(), ...(newUserId ? { userId: newUserId } : {}) })
    .where(and(eq(application.id, id), eq(application.status, 'pending')))
    .returning()
  return row && toApplication(row)
}
