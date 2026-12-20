import { useState } from 'react'
import type { BackupProviderId, BackupTargetInput, BackupTargetView } from '../../shared/backup'
import type { AppBridge } from '../../shared/bridge'
import { Dialog } from '../ui/Dialog'
import { BackupPasswordStep } from './BackupPasswordStep'
import { BackupProviderList } from './BackupProviderList'
import { BackupTargetForm } from './BackupTargetForm'
import { DialogPages } from './DialogPages'

type Step =
  | { kind: 'list' }
  | { kind: 'form'; provider: BackupProviderId; draft: BackupTargetInput | null }
  | { kind: 'password'; provider: BackupProviderId; input: BackupTargetInput; isNew: boolean }

interface Props {
  target: BackupTargetView | null // null: adding one
  bridge: Pick<AppBridge, 'saveBackupTarget' | 'removeBackupTarget' | 'pauseBackupTarget'>
  onClose: () => void
}

/** Adding a cloud place (pick one, fill in how to reach it, set or enter the backup password) or changing one. */
export function BackupTargetDialog({ target, bridge, onClose }: Props) {
  const [{ step, side }, setPage] = useState<{ step: Step; side: 'left' | 'right' }>({
    step: target ? { kind: 'form', provider: target.provider, draft: null } : { kind: 'list' },
    side: 'right',
  })
  const goOn = (next: Step) => setPage({ step: next, side: 'right' })
  const goBack = (next: Step) => setPage({ step: next, side: 'left' })

  return (
    <Dialog labelledBy="backup-target-title" onClose={onClose} className="w-[440px] rounded-2xl bg-canvas">
      <DialogPages page={step.kind} side={side}>
        {step.kind === 'list' && (
          <BackupProviderList onPick={(provider) => goOn({ kind: 'form', provider, draft: null })} onClose={onClose} />
        )}
        {step.kind === 'form' && (
          <BackupTargetForm
            provider={step.provider}
            target={target}
            draft={step.draft}
            bridge={bridge}
            onBack={target ? null : () => goBack({ kind: 'list' })}
            onNeedsPassword={(input, isNew) => goOn({ kind: 'password', provider: step.provider, input, isNew })}
            onDone={onClose}
            onClose={onClose}
          />
        )}
        {step.kind === 'password' && (
          <BackupPasswordStep
            input={step.input}
            isNew={step.isNew}
            bridge={bridge}
            onBack={() => goBack({ kind: 'form', provider: step.provider, draft: step.input })}
            onDone={onClose}
            onClose={onClose}
          />
        )}
      </DialogPages>
    </Dialog>
  )
}
