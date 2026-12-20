import { useState } from 'react'
import type { BackupView } from '../../shared/backup'
import type { AppBridge } from '../../shared/bridge'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { useReadOnMount } from '../ui/useReadOnMount'
import { useSubscription } from '../ui/useSubscription'

/** The automatic backups as the main process last reported them; null until the first read lands. */
export function useBackup(bridge: Pick<AppBridge, 'getBackup' | 'onEvent'>) {
  const [backup, setBackup] = useState<BackupView | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  // an event that came while the first read was on its way is newer than what the read answers
  useReadOnMount(
    () => bridge.getBackup(),
    (view) => setBackup((current) => current ?? view),
    (error) => setFailure(ipcErrorMessage(error)),
  )
  useSubscription(bridge.onEvent, (event) => {
    if (event.kind === 'backup') setBackup(event.backup)
  })

  return { backup, failure, setBackup }
}
