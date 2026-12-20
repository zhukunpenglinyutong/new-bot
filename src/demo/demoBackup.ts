import { APP_SLUG } from '../../shared/appIdentity'
import { BACKUP_KEEP_DAYS, type BackupView, LOCAL_BACKUP } from '../../shared/backup'
import type { HarnessEvent, AppBridge } from '../../shared/bridge'
import { strings } from '../../shared/strings'

const DAY_MS = 86_400_000
const STEP_MS = 120
const STEP_PERCENT = 12
const REFUSED_SECRET = 'bad' // a password or secret that the demo's cloud turns away, to show how that looks

type BackupMethods = Pick<
  AppBridge,
  | 'getBackup'
  | 'runBackup'
  | 'openBackupDir'
  | 'moveBackupDir'
  | 'saveBackupTarget'
  | 'removeBackupTarget'
  | 'pauseBackupTarget'
  | 'changeBackupPassword'
  | 'backupSnapshots'
  | 'restoreBackup'
>

/** The automatic backups of the browser demo: kept in memory, a backup runs through its progress, nothing is stored. */
export function demoBackup(emit: (event: HarnessEvent) => void, webOnly: () => Promise<never>): BackupMethods {
  const yesterday = Date.now() - DAY_MS
  let backup: BackupView = {
    localDir: `~/.${APP_SLUG}/backups`,
    local: { lastAt: yesterday, failure: null },
    targets: [
      {
        id: 'demo-jianguoyun',
        provider: 'jianguoyun',
        connection: {
          kind: 'webdav',
          url: 'https://dav.jianguoyun.com/dav/',
          username: 'me@example.com',
          folder: APP_SLUG,
        },
        isPaused: false,
        status: { lastAt: yesterday, failure: null },
      },
    ],
    hasPassword: true,
    progress: null,
  }
  const publish = (next: BackupView) => {
    backup = next
    emit({ kind: 'backup', backup })
  }

  const run = (ids: string[]) =>
    new Promise<void>((resolve) => {
      let percents = Object.fromEntries(ids.map((id) => [id, 0]))
      const timer = window.setInterval(() => {
        const current = ids.find((id) => (percents[id] ?? 100) < 100)
        if (current === undefined) {
          window.clearInterval(timer)
          const now = Date.now()
          const done = { lastAt: now, failure: null }
          publish({
            ...backup,
            local: ids.includes(LOCAL_BACKUP) ? done : backup.local,
            targets: backup.targets.map((target) => (ids.includes(target.id) ? { ...target, status: done } : target)),
            progress: null,
          })
          return resolve()
        }
        percents = { ...percents, [current]: Math.min(100, (percents[current] ?? 0) + STEP_PERCENT) }
        publish({ ...backup, progress: { kind: 'backup', percents } })
      }, STEP_MS)
    })

  return {
    getBackup: async () => backup,
    runBackup: () =>
      run([LOCAL_BACKUP, ...backup.targets.filter((target) => !target.isPaused).map((target) => target.id)]),
    openBackupDir: webOnly,
    moveBackupDir: webOnly,
    async saveBackupTarget(input, password) {
      if (input.secret === REFUSED_SECRET) throw new Error(strings().backup.errors.webdavAuth)
      if (!backup.hasPassword && password === null) return { kind: 'needs-password', isNew: true }
      const id = input.id ?? `demo-${Date.now()}`
      const target = {
        id,
        provider: input.provider,
        connection: input.connection,
        isPaused: false,
        status: { lastAt: null, failure: null },
      }
      const others = backup.targets.filter((item) => item.id !== id)
      publish({ ...backup, hasPassword: true, targets: [...others, target] })
      void run([id])
      return { kind: 'saved', backup }
    },
    async removeBackupTarget(id) {
      publish({ ...backup, targets: backup.targets.filter((target) => target.id !== id) })
      return backup
    },
    async pauseBackupTarget(id, isPaused) {
      publish({
        ...backup,
        targets: backup.targets.map((target) => (target.id === id ? { ...target, isPaused } : target)),
      })
      return backup
    },
    async changeBackupPassword(current) {
      if (current === REFUSED_SECRET) throw new Error(strings().backup.errors.wrongPassword)
    },
    backupSnapshots: async () =>
      Array.from({ length: BACKUP_KEEP_DAYS }, (_, index) => {
        const at = Date.now() - (index + 1) * DAY_MS
        return { id: `demo-${index}`, at, bytes: 86_400_000 - index * 1_300_000, computer: null }
      }),
    restoreBackup: webOnly,
  }
}
