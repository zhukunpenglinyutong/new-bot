import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { eq, inArray, sql } from 'drizzle-orm'
import type { Db } from '../db/db'
import { file } from '../db/schema'
import { HttpError, iso } from '../httputil'

/** 附件：内容在文件卷，库里只存元数据。存储路径服务端生成（fileId），绝不信任客户端文件名。 */

interface FileRow {
  id: string
  orgId: string
  uploaderUserId: string
  name: string
  size: number
  type: string
  sha256: string
  storedPath: string
  createdAt: string
}

const toFile = (row: typeof file.$inferSelect): FileRow => ({
  id: row.id,
  orgId: row.orgId,
  uploaderUserId: row.uploaderUserId,
  name: row.name,
  size: row.size,
  type: row.type,
  sha256: row.sha256,
  storedPath: row.storedPath,
  createdAt: iso(row.createdAt),
})

/** 可执行与脚本默认禁止：外来附件不该在成员电脑上长出手脚。 */
const BLACKLIST = new Set([
  'exe',
  'dll',
  'bat',
  'cmd',
  'com',
  'scr',
  'ps1',
  'psm1',
  'vbs',
  'vbe',
  'js',
  'jse',
  'wsf',
  'wsh',
  'msi',
  'msp',
  'mst',
  'jar',
  'sh',
  'bash',
  'app',
  'deb',
  'rpm',
  'apk',
  'bin',
  'reg',
  'hta',
  'cpl',
  'inf',
])

export const extensionOf = (rawName: string) => {
  // Windows 保存时会剥掉名字末尾的点与空格：「invoice.pdf.exe.」落盘就是可执行文件，黑名单按剥完的名字算
  const name = rawName.replace(/[. ]+$/, '')
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
}

const checkExtension = (name: string) => {
  const type = extensionOf(name)
  if (BLACKLIST.has(type)) throw new HttpError(400, `不允许的文件类型：${type}`)
  return type
}

export async function saveFile(
  db: Db,
  filesDir: string,
  fields: { id: string; orgId: string; uploaderUserId: string; name: string; data: Buffer },
) {
  const type = checkExtension(fields.name)
  const storedPath = path.join(fields.id.slice(0, 2), fields.id)
  const target = path.join(filesDir, storedPath)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, fields.data)
  const [row] = await db
    .insert(file)
    .values({
      id: fields.id,
      orgId: fields.orgId,
      uploaderUserId: fields.uploaderUserId,
      name: fields.name,
      size: fields.data.byteLength,
      type,
      sha256: createHash('sha256').update(fields.data).digest('hex'),
      storedPath,
    })
    .returning()
  return toFile(row)
}

export async function fileById(db: Db, id: string) {
  const [row] = await db.select().from(file).where(eq(file.id, id))
  return row && toFile(row)
}

export async function filesByIds(db: Db, ids: string[]) {
  if (!ids.length) return []
  const rows = await db.select().from(file).where(inArray(file.id, ids))
  return rows.map(toFile)
}

export async function orgFileBytes(db: Db, orgId: string) {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${file.size}), 0)` })
    .from(file)
    .where(eq(file.orgId, orgId))
  return Number(row?.total ?? 0)
}

/** 下载校验「委派双方用户」在这里做不了：路由层拿着委派来查。异步读，别为一个附件停住整个事件循环。 */
export const openStored = (filesDir: string, row: { storedPath: string }) =>
  fs.promises.readFile(path.join(filesDir, row.storedPath))
