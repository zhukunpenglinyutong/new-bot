import { z } from 'zod'
import { APP_SLUG } from './appIdentity'

/** How many days of backups each place keeps: one backup a day, the newest of the day. */
export const BACKUP_KEEP_DAYS = 7

/** The source of the backups on this computer, beside the ids of the cloud places. */
export const LOCAL_BACKUP = 'local'

export const BackupProviderId = z.enum([
  'jianguoyun',
  'synology',
  'qnap',
  'ugreen',
  'zspace',
  'fnos',
  'webdav',
  'aliyun',
  'tencent',
  'volcengine',
])
export type BackupProviderId = z.infer<typeof BackupProviderId>

/** A cloud place backups can go: a WebDAV folder (cloud drives and NAS), or a bucket of S3-compatible object storage. */
type BackupProvider =
  | { kind: 'webdav'; url: string; folder: string } // url '' when the user fills in their own, like a NAS's address
  | { kind: 'object-storage'; regions: readonly string[]; host: (region: string) => string }

export const BACKUP_PROVIDERS: Record<BackupProviderId, BackupProvider> = {
  jianguoyun: { kind: 'webdav', url: 'https://dav.jianguoyun.com/dav/', folder: APP_SLUG },
  synology: { kind: 'webdav', url: '', folder: APP_SLUG },
  qnap: { kind: 'webdav', url: '', folder: APP_SLUG },
  ugreen: { kind: 'webdav', url: '', folder: `home/${APP_SLUG}` }, // its WebDAV top takes no new folder; home is the personal folder
  zspace: { kind: 'webdav', url: '', folder: APP_SLUG },
  fnos: { kind: 'webdav', url: '', folder: APP_SLUG },
  webdav: { kind: 'webdav', url: '', folder: APP_SLUG },
  aliyun: {
    kind: 'object-storage',
    regions: [
      'cn-hangzhou',
      'cn-shanghai',
      'cn-qingdao',
      'cn-beijing',
      'cn-zhangjiakou',
      'cn-shenzhen',
      'cn-guangzhou',
      'cn-chengdu',
      'cn-hongkong',
    ],
    host: (region) => `s3.oss-${region}.aliyuncs.com`,
  },
  tencent: {
    kind: 'object-storage',
    regions: ['ap-beijing', 'ap-nanjing', 'ap-shanghai', 'ap-guangzhou', 'ap-chengdu', 'ap-chongqing', 'ap-hongkong'],
    host: (region) => `cos.${region}.myqcloud.com`,
  },
  volcengine: {
    kind: 'object-storage',
    regions: ['cn-beijing', 'cn-shanghai', 'cn-guangzhou'],
    host: (region) => `tos-s3-${region}.volces.com`,
  },
}

/** Only the suggested folder has a previous default to look for. Custom locations are never redirected. */
export function previousBackupFolder(provider: BackupProviderId, folder: string): string | null {
  const known = BACKUP_PROVIDERS[provider]
  const current = known.kind === 'webdav' ? known.folder : APP_SLUG
  if (folder.split('/').filter(Boolean).join('/') !== current) return null
  if (known.kind === 'object-storage') return 'nengyongbot'
  return provider === 'ugreen' ? 'home/NengyongBot' : 'NengyongBot'
}

const Folder = z
  .string()
  .trim()
  .max(200)
  .regex(/^[^\\:*?"<>|]*$/)

const WebdavConnection = z.object({
  kind: z.literal('webdav'),
  url: z.string().trim().url().max(500),
  username: z.string().trim().min(1).max(200),
  folder: Folder, // under the address; '' is the address itself
})

const ObjectStorageConnection = z.object({
  kind: z.literal('object-storage'),
  region: z.string().min(1).max(50),
  bucket: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
  accessKeyId: z.string().trim().min(1).max(200),
  folder: Folder, // a prefix inside the bucket; '' is its top
})

/** How to reach a cloud place, without its password or secret key. */
export const BackupConnection = z.discriminatedUnion('kind', [WebdavConnection, ObjectStorageConnection])
export type BackupConnection = z.infer<typeof BackupConnection>

/** A cloud place as the settings send it: a new one (id null) or a change to one; secret '' keeps the saved one. */
export const BackupTargetInput = z
  .object({
    id: z.string().min(1).max(100).nullable(),
    provider: BackupProviderId,
    connection: BackupConnection,
    secret: z.string().max(500),
  })
  .refine(({ provider, connection }) => {
    const known = BACKUP_PROVIDERS[provider]
    if (known.kind !== connection.kind) return false
    return (
      connection.kind === 'webdav' || (known.kind === 'object-storage' && known.regions.includes(connection.region))
    )
  })
export type BackupTargetInput = z.infer<typeof BackupTargetInput>

export const BackupPassword = z.string().min(8).max(200)

/** How backups to one place have gone. */
export interface BackupStatus {
  lastAt: number | null // the newest backup that went through
  failure: { since: number; at: number; message: string } | null // failing since `since`; `message` says why the last try did not
}

export interface BackupTargetView {
  id: string
  provider: BackupProviderId
  connection: BackupConnection
  isPaused: boolean
  status: BackupStatus
}

/** What the 数据 page shows of the backups. Passwords and secret keys never leave the main process. */
export interface BackupView {
  localDir: string
  local: BackupStatus
  targets: BackupTargetView[]
  hasPassword: boolean // the key cloud backups are sealed with is on this computer
  progress: BackupProgress | null // a backup or a restore running now
}

/** A run under way: per place in this backup (LOCAL_BACKUP or a target id), how far it is, 0 waiting to 100 done. */
export type BackupProgress =
  | { kind: 'backup'; percents: Record<string, number> }
  | { kind: 'restore'; step: 'download' | 'replace'; percent: number }

/** One day's backup of one computer, in one place. */
export interface BackupSnapshotView {
  id: string
  at: number
  bytes: number // of the data it holds, before compression
  computer: string | null // the name of the computer it came from; null: this one
}

/** After a cloud place connects: saved, or a password is needed first, a new one or the one its backups have. */
export type SavedBackupTarget = { kind: 'saved'; backup: BackupView } | { kind: 'needs-password'; isNew: boolean }
