import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AnimatePresence } from 'motion/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { BackupTargetView, BackupView } from '../../shared/backup'
import { BackupSection } from './BackupSection'
import { RestoreDialog } from './RestoreDialog'

afterEach(cleanup)

const HOUR_MS = 3_600_000
const JIANGUOYUN: BackupTargetView = {
  id: 'backup-1',
  provider: 'jianguoyun',
  connection: {
    kind: 'webdav',
    url: 'https://dav.jianguoyun.com/dav/',
    username: 'me@example.com',
    folder: 'NengyongBot',
  },
  isPaused: false,
  status: { lastAt: Date.now() - HOUR_MS, failure: null },
}
const BACKUP: BackupView = {
  localDir: '/Users/me/.new-bot/backups',
  local: { lastAt: Date.now() - HOUR_MS, failure: null },
  targets: [],
  hasPassword: false,
  progress: null,
}

function renderSection(backup = BACKUP) {
  const bridge = {
    runBackup: vi.fn(async () => {}),
    openBackupDir: vi.fn(async () => {}),
    moveBackupDir: vi.fn(async () => null),
    saveBackupTarget: vi
      .fn()
      .mockResolvedValueOnce({ kind: 'needs-password', isNew: true })
      .mockResolvedValue({ kind: 'saved', backup }),
    removeBackupTarget: vi.fn(async () => backup),
    pauseBackupTarget: vi.fn(async () => backup),
    changeBackupPassword: vi.fn(async () => {}),
  }
  render(
    <AnimatePresence>
      <BackupSection bridge={bridge} backup={backup} />
    </AnimatePresence>,
  )
  return { bridge, user: userEvent.setup() }
}

it('connects Jianguoyun with an app password, then sets the backup password the first time', async () => {
  const { bridge, user } = renderSection()
  await user.click(screen.getByRole('button', { name: '添加云端备份' }))
  await user.click(screen.getByRole('button', { name: /坚果云/ }))
  await user.type(screen.getByLabelText('账号'), 'me@example.com')
  await user.type(screen.getByLabelText('应用密码'), 'app-password')
  await user.click(screen.getByRole('button', { name: '连接' }))
  await user.type(await screen.findByLabelText('备份密码'), 'correct horse')
  await user.type(screen.getByLabelText('再输一次'), 'correct horse')
  await user.click(screen.getByRole('button', { name: '开始备份' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('先确认你记下了')
  await user.click(screen.getByRole('checkbox'))
  await user.click(screen.getByRole('button', { name: '开始备份' }))
  expect(bridge.saveBackupTarget).toHaveBeenLastCalledWith(
    {
      id: null,
      provider: 'jianguoyun',
      secret: 'app-password',
      connection: {
        kind: 'webdav',
        url: 'https://dav.jianguoyun.com/dav/',
        username: 'me@example.com',
        folder: 'new-bot',
      },
    },
    'correct horse',
  )
})

it('keeps the existing folder when editing a backup target saved before the rename', async () => {
  const { user } = renderSection({ ...BACKUP, targets: [JIANGUOYUN] })
  await user.click(screen.getByRole('button', { name: /坚果云/ }))
  expect(screen.getByLabelText('存到哪个文件夹')).toHaveValue('NengyongBot')
})

it('keeps a failed backup visible instead of flashing success when the backup command finishes', async () => {
  const failure = { since: Date.now(), at: Date.now(), message: 'ENOSPC' }
  const { user } = renderSection({ ...BACKUP, local: { lastAt: null, failure } })
  await user.click(screen.getByRole('button', { name: '立即备份' }))
  expect(screen.getByText(/本机没有备份成功/)).toBeInTheDocument()
  expect(screen.queryByText('备份好了')).not.toBeInTheDocument()
})

it('says why a cloud place has not backed up, on its row and above', () => {
  const failure = { since: Date.now() - 2 * HOUR_MS, at: Date.now(), message: '账号或密码不对' }
  renderSection({ ...BACKUP, hasPassword: true, targets: [{ ...JIANGUOYUN, status: { lastAt: null, failure } }] })
  expect(screen.getByText(/坚果云没有备份成功/)).toBeInTheDocument()
  expect(screen.getByText(/起没备份成功：账号或密码不对/)).toBeInTheDocument()
})

it('shows each place waiting its turn while a backup runs', () => {
  renderSection({
    ...BACKUP,
    targets: [JIANGUOYUN],
    progress: { kind: 'backup', percents: { local: 100, 'backup-1': 0 } },
  })
  expect(screen.getByText('正在备份 · 已完成 1 / 2 个位置')).toBeInTheDocument()
  expect(screen.getByText('排队中')).toBeInTheDocument()
  expect(screen.getByText('刚刚备份好')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '立即备份' })).toBeDisabled()
})

it('shows a failed place while the remaining backups are still running', () => {
  const failure = { since: Date.now(), at: Date.now(), message: 'ENOSPC' }
  renderSection({
    ...BACKUP,
    local: { lastAt: null, failure },
    targets: [JIANGUOYUN],
    progress: { kind: 'backup', percents: { local: 100, 'backup-1': 40 } },
  })
  expect(screen.queryByText('刚刚备份好')).not.toBeInTheDocument()
  expect(screen.getByText(/ENOSPC/)).toBeInTheDocument()
})

it('restores the day picked, from the place picked', async () => {
  const day = { id: '2026-12-01_pc-one', at: Date.now() - HOUR_MS, bytes: 86_400_000, computer: null }
  const bridge = { backupSnapshots: vi.fn(async () => [day]), restoreBackup: vi.fn(async () => {}) }
  render(
    <AnimatePresence>
      <RestoreDialog backup={{ ...BACKUP, targets: [JIANGUOYUN] }} bridge={bridge} onClose={() => {}} />
    </AnimatePresence>,
  )
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: '坚果云' }))
  await user.click(await screen.findByRole('button', { name: /86\.4 MB/ }))
  expect(screen.getByText(/API Key 不在备份里/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '恢复并重启' }))
  expect(bridge.backupSnapshots).toHaveBeenLastCalledWith('backup-1')
  expect(bridge.restoreBackup).toHaveBeenCalledWith('backup-1', '2026-12-01_pc-one')
})
