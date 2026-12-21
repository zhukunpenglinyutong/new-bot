import { AnimatePresence } from 'motion/react'
import { type ReactNode, useState } from 'react'
import { type ConnectorCategory, type ConnectorTag, tagOf } from '../../shared/connectors'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { Button, PrimaryButton } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Segmented } from '../ui/Segmented'
import { AddConnectorDialog, type ConnectorDrafts, type Opening } from './AddConnectorDialog'
import { ConnectorLogo } from './ConnectorLogo'
import { type ConnectorEntry, connectorOf, entriesOf, foundPrograms, statusOf } from './connectorEntries'
import { KindTag } from './KindTag'
import { ManageConnectorDialog } from './ManageConnectorDialog'
import { SettingsPage } from './SettingsSection'
import { useConnectors } from './useConnectors'

type Bridge = Parameters<typeof useConnectors>[0]
type Open = { kind: 'add'; opening: Opening } | { kind: 'manage'; key: string }

const SHOWCASE = ['figma', 'notion', 'claude', 'playwright', 'github']

/** The 连接器 page: the connectors the user added, each with how it is doing; adding one opens the directory. */
export function ConnectorsSettings({ bridge }: { bridge: Bridge }) {
  const words = strings().connectors.page
  const connectors = useConnectors(bridge)
  const [open, setOpen] = useState<Open | null>(null)
  const [drafts, setDrafts] = useState<ConnectorDrafts>({})
  const [tab, setTab] = useState<ConnectorTag | 'all'>('all')
  const [fixing, setFixing] = useState<string | null>(null) // the key of the row whose login or reconnect is running
  const [failure, setFailure] = useState('')

  const entries = entriesOf(connectors)
  const found = foundPrograms(connectors.agents)
  const [foundTool] = foundPrograms(connectors.tools)
  const managed = open?.kind === 'manage' ? entries.find((entry) => entry.key === open.key) : undefined
  const openAdd = (category: ConnectorCategory | 'all' = 'all') =>
    setOpen({ kind: 'add', opening: { kind: 'directory', category } })
  const openCustom = () => setOpen({ kind: 'add', opening: { kind: 'custom' } })

  const fix = async (entry: ConnectorEntry) => {
    if (entry.kind !== 'mcp') return
    if (fixing === entry.key) return connectors.cancelLogin()
    setFixing(entry.key)
    setFailure('')
    try {
      await (entry.server.kind === 'needsLogin'
        ? connectors.logInToServer(entry.id)
        : connectors.reconnectServer(entry.id))
    } catch (error) {
      setFailure(ipcErrorMessage(error))
    }
    setFixing(null)
  }

  const foundLine = (
    <>
      {found.length > 0 && (
        <p className="mt-3 px-1 text-sm text-muted">
          {words.found(words.names(found.slice(0, 2).map((agent) => agent.name)), found.length)}{' '}
          <button type="button" onClick={() => openAdd('code')} className="rounded-sm text-ink underline">
            {words.foundLook}
          </button>
        </p>
      )}
      {foundTool && (
        <p className="mt-3 px-1 text-sm text-muted">
          {words.foundTool(foundTool.name)}{' '}
          <button
            type="button"
            onClick={() => openAdd(connectorOf(foundTool.id)?.category)}
            className="rounded-sm text-ink underline"
          >
            {words.foundLook}
          </button>
        </p>
      )}
    </>
  )
  const problem = connectors.failure ?? (connectors.mcp?.problem ? words.brokenFile(connectors.mcp.problem) : failure)

  return (
    <SettingsPage title={words.title} intro={words.intro}>
      {problem && (
        <p role="alert" className="mt-5 px-1 text-sm text-danger">
          {problem}
        </p>
      )}
      {connectors.agents !== null && connectors.tools !== null && connectors.mcp !== null && entries.length === 0 ? (
        <Empty onAdd={() => openAdd()} onAddMcp={openCustom}>
          {foundLine}
        </Empty>
      ) : (
        <section className="mt-7">
          <div className="mb-2.5 flex min-h-8 items-center justify-between gap-4 pl-1">
            <KindFilter entries={entries} tab={tab} onChange={setTab} />
            <AddButtons onAdd={() => openAdd()} onAddMcp={openCustom} />
          </div>
          {entries.length > 0 && (
            <div className="divide-y divide-line rounded-xl border border-line bg-surface">
              {entries
                .filter((entry) => tab === 'all' || tagOf(entry.kind) === tab)
                .map((entry) => (
                  <ConnectorRow
                    key={entry.key}
                    entry={entry}
                    isFixing={fixing === entry.key}
                    onOpen={() => setOpen({ kind: 'manage', key: entry.key })}
                    onFix={() => fix(entry)}
                  />
                ))}
            </div>
          )}
          {connectors.mcp === null && <p className="mt-3 px-1 text-sm text-muted">{words.connecting}</p>}
          {tab !== 'mcp' && foundLine}
        </section>
      )}
      <AnimatePresence>
        {open?.kind === 'add' && (
          <AddConnectorDialog
            connectors={connectors}
            opening={open.opening}
            drafts={drafts}
            onDraftsChange={setDrafts}
            onManage={(key) => setOpen({ kind: 'manage', key })}
            onClose={() => setOpen(null)}
          />
        )}
        {managed && <ManageConnectorDialog connectors={connectors} entry={managed} onClose={() => setOpen(null)} />}
      </AnimatePresence>
    </SettingsPage>
  )
}

function KindFilter({
  entries,
  tab,
  onChange,
}: {
  entries: ConnectorEntry[]
  tab: ConnectorTag | 'all'
  onChange: (tab: ConnectorTag | 'all') => void
}) {
  const words = strings().connectors
  const countOf = (tag: ConnectorTag) => entries.filter((entry) => tagOf(entry.kind) === tag).length
  const kinds = (['cli', 'mcp'] as const).filter((kind) => countOf(kind) > 0)
  if (kinds.length < 2) return <h3 className="text-sm text-muted">{words.page.added(entries.length)}</h3>
  return (
    <Segmented
      label={words.page.kinds}
      value={tab}
      onChange={onChange}
      options={[
        { id: 'all', label: `${words.page.all} ${entries.length}` },
        ...kinds.map((kind) => ({ id: kind, label: `${words.kinds[kind]} ${countOf(kind)}` })),
      ]}
    />
  )
}

function ConnectorRow({
  entry,
  isFixing,
  onOpen,
  onFix,
}: {
  entry: ConnectorEntry
  isFixing: boolean
  onOpen: () => void
  onFix: () => void
}) {
  const words = strings().connectors.page
  const status = statusOf(entry)
  const fixLabel =
    isFixing && status === 'needsLogin'
      ? strings().connectors.detail.cancel
      : status === 'needsLogin'
        ? words.login
        : words.reconnect
  return (
    <div className="flex items-center gap-2 p-1.5 pr-4">
      <button
        type="button"
        aria-label={words.open(entry.name)}
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-2.5 py-1.5 text-left"
      >
        <ConnectorLogo id={entry.id} name={entry.name} size={36} status={status} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-md">
            <span className="truncate">{entry.name}</span>
            <KindTag kind={entry.kind} />
          </span>
          <span
            data-problem={status !== 'ready' || undefined}
            className="mt-0.5 block truncate text-xs text-muted data-problem:text-danger"
          >
            {hintOf(entry)}
          </span>
        </span>
        {status === 'ready' && (
          <span className="text-muted">
            <Icon name="chevron" size={16} />
          </span>
        )}
      </button>
      {status !== 'ready' && (
        <Button disabled={isFixing && status !== 'needsLogin'} onClick={onFix}>
          {fixLabel}
        </Button>
      )}
    </div>
  )
}

function hintOf(entry: ConnectorEntry): string {
  const words = strings().connectors.page
  if (entry.kind !== 'mcp') {
    const version = entry.program.version || entry.program.path
    return entry.kind === 'cli' ? words.cliHint(version) : words.cliToolHint(version)
  }
  const { server } = entry
  switch (server.kind) {
    case 'ready':
      return words.toolsHint(server.tools.length, server.bots.length > 0 ? words.names(server.bots) : words.noBot)
    case 'needsLogin':
      return words.needsLogin
    case 'failed':
      return server.message
    default:
      return server satisfies never
  }
}

/** Adding: from the directory, or an MCP server by hand, which many come here for. */
function AddButtons({ onAdd, onAddMcp }: { onAdd: () => void; onAddMcp: () => void }) {
  const words = strings().connectors
  return (
    <div className="flex shrink-0 items-center gap-2">
      <Button onClick={onAddMcp} className="px-3.5">
        <span className="flex items-center gap-1.5">
          <Icon name="plus" size={14} />
          {words.custom.title}
        </span>
      </Button>
      <PrimaryButton onClick={onAdd}>
        <span className="flex items-center gap-1.5">
          <Icon name="plus" size={14} />
          {words.page.add}
        </span>
      </PrimaryButton>
    </div>
  )
}

function Empty({ onAdd, onAddMcp, children }: { onAdd: () => void; onAddMcp: () => void; children: ReactNode }) {
  const words = strings().connectors.page
  return (
    <>
      <div className="mt-7 flex flex-col items-center rounded-xl border border-line bg-surface px-8 py-10 text-center">
        <div className="flex gap-2">
          {SHOWCASE.map((id) => (
            <ConnectorLogo key={id} id={id} name={id} size={40} />
          ))}
        </div>
        <h3 className="mt-5 text-lg font-semibold">{words.emptyTitle}</h3>
        <p className="mt-1.5 max-w-[400px] text-sm text-balance text-muted">{words.emptyText}</p>
        <div className="mt-5">
          <AddButtons onAdd={onAdd} onAddMcp={onAddMcp} />
        </div>
      </div>
      {children}
    </>
  )
}
