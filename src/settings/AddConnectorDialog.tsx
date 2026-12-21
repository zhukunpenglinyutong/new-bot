import { useState } from 'react'
import type { Connector, ConnectorCategory, ConnectorId } from '../../shared/connectors'
import { Dialog } from '../ui/Dialog'
import { ConnectorDetail } from './ConnectorDetail'
import { type DirectoryFilter, ConnectorDirectory } from './ConnectorDirectory'
import { ConnectorDone } from './ConnectorDone'
import { CustomConnector, type CustomDraft } from './CustomConnector'
import { DialogPages } from './DialogPages'
import type { Connectors } from './useConnectors'

/** Where the dialog opens: the directory on a category, or straight on adding an MCP server by hand. */
export type Opening = { kind: 'directory'; category: ConnectorCategory | 'all' } | { kind: 'custom' }

export interface ConnectorDrafts extends Partial<Record<ConnectorId, string>> {
  custom?: CustomDraft
}

type Step =
  | { kind: 'directory' }
  | { kind: 'detail'; connector: Connector }
  | { kind: 'custom' }
  | { kind: 'done'; keys: string[] } // the entries just added

interface Props {
  connectors: Connectors
  opening: Opening
  drafts: ConnectorDrafts
  onDraftsChange: (change: (current: ConnectorDrafts) => ConnectorDrafts) => void
  onManage: (key: string) => void // an added one was picked: its own dialog opens instead
  onClose: () => void
}

/** Adding a connector: pick one from the directory, or add an MCP server by hand; connect it, see what it brought. */
export function AddConnectorDialog({ connectors, opening, drafts, onDraftsChange, onManage, onClose }: Props) {
  const [{ step, side }, setPage] = useState<{ step: Step; side: 'left' | 'right' }>({
    step: opening.kind === 'custom' ? opening : { kind: 'directory' },
    side: 'right',
  })
  const [filter, setFilter] = useState<DirectoryFilter>({
    category: opening.kind === 'directory' ? opening.category : 'all',
    query: '',
  })
  const goOn = (next: Step) => setPage((current) => (current.step === step ? { step: next, side: 'right' } : current))
  const goBack = () => setPage({ step: { kind: 'directory' }, side: 'left' })
  // a login still waiting in the browser would keep a port open for minutes
  const close = () => {
    void connectors.cancelLogin()
    onClose()
  }
  const discard = () => {
    if (step.kind !== 'custom' && step.kind !== 'detail') return
    const key = step.kind === 'custom' ? 'custom' : step.connector.id
    onDraftsChange((current) => (current[key] === drafts[key] ? { ...current, [key]: undefined } : current))
  }
  const cancel = () => {
    discard()
    close()
  }
  const done = (keys: string[]) => {
    discard()
    goOn({ kind: 'done', keys })
  }

  return (
    <Dialog labelledBy="connector-dialog-title" onClose={close} className="w-[600px] rounded-2xl bg-canvas">
      <DialogPages page={step.kind === 'detail' ? `detail-${step.connector.id}` : step.kind} side={side}>
        {step.kind === 'directory' && (
          <ConnectorDirectory
            connectors={connectors}
            filter={filter}
            onFilter={setFilter}
            onPick={(connector) => goOn({ kind: 'detail', connector })}
            onClose={close}
          />
        )}
        {step.kind === 'detail' && (
          <ConnectorDetail
            connectors={connectors}
            connector={step.connector}
            token={drafts[step.connector.id] ?? ''}
            onTokenChange={(token) => onDraftsChange((current) => ({ ...current, [step.connector.id]: token }))}
            onBack={goBack}
            onManage={onManage}
            onDone={done}
            onClose={cancel}
          />
        )}
        {step.kind === 'custom' && (
          <CustomConnector
            connectors={connectors}
            draft={drafts.custom}
            onDraftChange={(custom) => onDraftsChange((current) => ({ ...current, custom }))}
            onDone={done}
            onClose={cancel}
          />
        )}
        {step.kind === 'done' && <ConnectorDone connectors={connectors} keys={step.keys} onClose={onClose} />}
      </DialogPages>
    </Dialog>
  )
}
