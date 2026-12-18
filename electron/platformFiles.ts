import path from 'node:path'
import { safeName } from '../shared/attachment'
import type { Delegation } from '../shared/platform/delegation'
import { UPLOADS_DIR } from '../harness/attachments'
import type { Workspace } from '../harness/workspace'
import type { PlatformClient } from './platformClient'

/** 平台附件的上下行：发出前先把附件传上去；收到的请求附件和结论附件落进资料库的 uploads/platform/<委派 id>/。 */

export function createPlatformFiles(client: PlatformClient, workspace: Pick<Workspace, 'write'>) {
  /** 附件先传；离线/失败时抛可读错误，界面原样显示。 */
  const upload = async (files: { name: string; data: Uint8Array }[]) => {
    const attachmentIds: string[] = []
    for (const file of files) attachmentIds.push((await client.upload(file.name, file.data)).fileId)
    return attachmentIds
  }

  /** 接收方下载请求附件到资料库。 */
  const downloadAttachments = async (delegationId: string, attachments: { fileId: string; name: string }[]) => {
    const dir = path.join(UPLOADS_DIR, 'platform', safeName(delegationId))
    return Promise.all(
      attachments.map(async (file) =>
        workspace.write(path.join(dir, safeName(file.name)), await client.download(file.fileId)),
      ),
    )
  }

  /** 发起方顺手把结果附件拉回资料库，任务板上能直接打开。 */
  const downloadResultFiles = (delegation: Delegation) => {
    for (const file of delegation.resultAttachments ?? [])
      void client
        .download(file.fileId)
        .then((data) =>
          workspace.write(path.join(UPLOADS_DIR, 'platform', safeName(delegation.id), safeName(file.name)), data),
        )
        .catch(() => undefined)
  }

  return { upload, downloadAttachments, downloadResultFiles }
}
