import { AnimatePresence } from 'motion/react'
import { Suspense, use, useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import { ipcErrorMessage, type Loaded, settle } from '../ipcErrorMessage'
import { Button } from '../ui/Button'
import { BackupSection } from './BackupSection'
import { RestoreDialog } from './RestoreDialog'
import { SettingsPage, SettingsRow, SettingsSection } from './SettingsSection'
import { useBackup } from './useBackup'

interface Props {
  bridge: Pick<
    AppBridge,
    | 'getDataDir'
    | 'openDataDir'
    | 'moveDataDir'
    | 'exportData'
    | 'importData'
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
    | 'onEvent'
  >
}

type DataSection = 'location' | 'transfer'
type Status =
  | { kind: 'idle' | 'busy' }
  | { kind: 'done'; message: string }
  | { kind: 'error'; section: DataSection; message: string }

/** Where the data lives, its automatic backups, and restoring, exporting or importing it. Folders come from native dialogs. */
export function DataSettings({ bridge }: Props) {
  const words = strings().settings.data
  const [dataDir] = useState(() => settle(bridge.getDataDir()))
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [isRestoring, setIsRestoring] = useState(false)
  const { backup, failure } = useBackup(bridge)

  // importing or moving restarts the app when it goes through, so only a cancel or a failure comes back here
  const run = async (section: DataSection, action: () => Promise<unknown>) => {
    setStatus({ kind: 'busy' })
    try {
      const exported = await action()
      setStatus(typeof exported === 'string' ? { kind: 'done', message: words.exported(exported) } : { kind: 'idle' })
    } catch (error) {
      setStatus({ kind: 'error', section, message: ipcErrorMessage(error) })
    }
  }
  const errorFor = (section: DataSection) =>
    status.kind === 'error' &&
    status.section === section && (
      <p role="alert" ref={scrollToError} className="px-5 py-3 text-sm wrap-anywhere text-danger">
        {status.message}
      </p>
    )
  const busy = status.kind === 'busy'
  const backupWords = strings().backup.page

  return (
    <SettingsPage title={words.title} intro={words.intro}>
      <SettingsSection title={words.location}>
        <SettingsRow
          label={words.dataDir}
          hint={
            <Suspense>
              <DataDir loading={dataDir} />
            </Suspense>
          }
        >
          <div className="flex shrink-0 gap-2">
            <Button onClick={() => run('location', bridge.openDataDir)} disabled={busy}>
              {words.open}
            </Button>
            <Button onClick={() => run('location', bridge.moveDataDir)} disabled={busy}>
              {words.change}
            </Button>
          </div>
        </SettingsRow>
        {errorFor('location')}
      </SettingsSection>

      {backup && <BackupSection bridge={bridge} backup={backup} />}
      {failure && <p className="mt-4 px-1 text-sm text-danger">{failure}</p>}

      <SettingsSection title={backupWords.section}>
        <SettingsRow label={backupWords.restore} hint={backupWords.restoreHint}>
          <Button onClick={() => setIsRestoring(true)} disabled={busy || !backup}>
            {backupWords.restoreButton}
          </Button>
        </SettingsRow>
        <SettingsRow label={words.export} hint={words.exportHint}>
          <Button onClick={() => run('transfer', bridge.exportData)} disabled={busy}>
            {words.exportButton}
          </Button>
        </SettingsRow>
        <SettingsRow label={words.import} hint={words.importHint}>
          <Button onClick={() => run('transfer', bridge.importData)} disabled={busy}>
            {words.importButton}
          </Button>
        </SettingsRow>
        {errorFor('transfer')}
      </SettingsSection>

      <p role="status" className="mt-4 px-1 text-sm text-muted">
        {status.kind === 'done' ? status.message : ''}
      </p>
      <AnimatePresence>
        {isRestoring && backup && (
          <RestoreDialog backup={backup} bridge={bridge} onClose={() => setIsRestoring(false)} />
        )}
      </AnimatePresence>
    </SettingsPage>
  )
}

function scrollToError(element: HTMLParagraphElement | null) {
  element?.scrollIntoView({ block: 'nearest' })
}

function DataDir({ loading }: { loading: Promise<Loaded<string>> }) {
  const loaded = use(loading)
  if (loaded.kind === 'failed') return <span className="text-danger">{loaded.message}</span>
  return <span className="break-all font-mono">{loaded.value}</span>
}
