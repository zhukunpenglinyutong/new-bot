import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import type { Db } from './db/db'
import { delegation, delegationAttachment } from './db/schema'
import { HttpError, rateLimit } from './httputil'
import { authenticate, uploadRateLimit } from './auth'
import { fileById, openStored, orgFileBytes, saveFile } from './store/files'
import { recordAudit } from './store/audit'
import { newId } from '../../shared/newId'

/** 附件：上传（multipart）与下载（校验委派双方用户或上传者本人）。 */

export function fileRoutes(db: Db, filesDir: string) {
  const quotaHit = rateLimit(60_000, 30, '上传')
  // 同一组织的上传串行：配额是「先查总量再写」的检查，并发上传会一起过线（单进程里一个链子就够了）
  const orgQueue = new Map<string, Promise<unknown>>()
  const serialize = <T>(orgId: string, run: () => Promise<T>): Promise<T> => {
    const tail = orgQueue.get(orgId) ?? Promise.resolve()
    const next = tail.then(run, run)
    orgQueue.set(orgId, next)
    return next
  }
  return new Hono()
    .post('/v1/files', async (c) => {
      const auth = await authenticate(db, c)
      uploadRateLimit(auth.userId)
      // content-length 在解析 multipart 前就拒：bodyLimit 兜不住运行时改过的组织上限
      const declared = Number(c.req.header('content-length') ?? '0')
      if (declared > auth.org.settings.fileMegabytes * 1_000_000 + 1000)
        throw new HttpError(413, `文件超过 ${auth.org.settings.fileMegabytes} MB`)
      const form = await c.req.formData()
      const upload = form.get('file')
      if (!(upload instanceof File)) throw new HttpError(400, '表单里没有 file 字段')
      const maxBytes = auth.org.settings.fileMegabytes * 1_000_000
      if (upload.size > maxBytes) throw new HttpError(413, `文件超过 ${auth.org.settings.fileMegabytes} MB`)
      quotaHit(auth.userId)
      const saved = await serialize(auth.orgId, async () => {
        const bytes = Buffer.from(await upload.arrayBuffer())
        const used = await orgFileBytes(db, auth.orgId)
        if (used + bytes.byteLength > auth.org.settings.quotaGigabytes * 1_000_000_000)
          throw new HttpError(507, '组织文件配额已满，联系管理员')
        return saveFile(db, filesDir, {
          id: newId('f'),
          orgId: auth.orgId,
          uploaderUserId: auth.userId,
          name: upload.name,
          data: bytes,
        })
      })
      await recordAudit(db, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        actorName: auth.user.name,
        action: 'file.uploaded',
        target: saved.id,
        detail: { name: saved.name, size: saved.size },
      })
      return c.json({ fileId: saved.id, name: saved.name, size: saved.size, type: saved.type })
    })
    .get('/v1/files/:id', async (c) => {
      const auth = await authenticate(db, c)
      const row = await fileById(db, c.req.param('id'))
      if (!row || row.orgId !== auth.orgId) throw new HttpError(404, '查无此文件')
      if (row.uploaderUserId !== auth.userId && !(await isDelegationParty(db, row.id, auth.userId)))
        throw new HttpError(403, '只有委派双方能下载这个文件')
      return c.body(await openStored(filesDir, row), 200, {
        'content-type': 'application/octet-stream',
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(row.name)}`,
      })
    })
}

/** 下载权：上传者本人，或任何一条把这个文件当附件的委派的双方。 */
async function isDelegationParty(db: Db, fileId: string, userId: string) {
  const rows = await db.select().from(delegationAttachment).where(eq(delegationAttachment.fileId, fileId))
  if (!rows.length) return false
  for (const row of rows) {
    const [parent] = await db.select().from(delegation).where(eq(delegation.id, row.delegationId))
    if (parent && (parent.fromUserId === userId || parent.toUserId === userId)) return true
  }
  return false
}
