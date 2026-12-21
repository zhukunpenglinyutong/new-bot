import { type ReactNode, useRef, useState } from 'react'
import { type Connector, serverConfigOf } from '../../shared/connectors'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { Button, PrimaryButton } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useCopy, COPIED_LABEL } from '../ui/useCopy'
import { Abilities } from './Abilities'
import { ConnectorBlock } from './ConnectorBlock'
import { ConnectorLogo } from './ConnectorLogo'
import { Facts } from './Facts'
import { connectServers } from './connectServers'
import { isAdded, keyOf } from './connectorEntries'
import { FormField } from './FormField'
import { KindTag } from './KindTag'
import { SheetHeader } from './SheetHeader'
import { SheetFooter } from './SheetFooter'
import type { Connectors } from './useConnectors'

interface Props {
  connectors: Connectors
  connector: Connector
  token: string
  onTokenChange: (token: string) => void
  onBack: () => void
  onManage: (key: string) => void
  onDone: (keys: string[]) => void
  onClose: () => void
}

type Busy = { kind: 'working'; text: string } | { kind: 'loggingIn'; text: string }

/** One connector of the directory: what it lets bots do and how it connects, then adding it. */
export function ConnectorDetail({
  connectors,
  connector,
  token,
  onTokenChange,
  onBack,
  onManage,
  onDone,
  onClose,
}: Props) {
  const words = strings().connectors.detail
  const item = strings().connectors.items[connector.id]
  const program =
    connector.kind === 'mcp' ? undefined : connectors.programs(connector.kind)?.find((one) => one.id === connector.id)
  const how = connector.kind === 'mcp' ? connector.how.kind : program?.kind === 'installed' ? 'installed' : 'missing'
  const [busy, setBusy] = useState<Busy | null>(null)
  const [error, setError] = useState('')
  const isCancelled = useRef(false)

  const run = async (text: string, action: () => Promise<void>) => {
    isCancelled.current = false
    setBusy({ kind: 'working', text })
    setError('')
    try {
      await action()
    } catch (failure) {
      if (!isCancelled.current) setError(ipcErrorMessage(failure))
    }
    setBusy(null)
  }

  const connect = () => {
    if (connector.kind !== 'mcp')
      return how === 'installed'
        ? run(words.connecting, async () => {
            await connectors.setProgramAdded(connector.kind, connector.id, true)
            onDone([keyOf(connector)])
          })
        : run(words.checking, async () => {
            const found = await connectors.lookFor(connector.kind)
            if (!found.some((one) => one.id === connector.id && one.kind === 'installed'))
              throw new Error(words.stillMissing(connector.name))
          })
    if (connector.how.kind === 'token' && !token.trim())
      return setError(words.needsToken(item.tokenLabel ?? connector.name))
    return run(words.connecting, async () => {
      const onLogin = (name: string) => setBusy({ kind: 'loggingIn', text: words.loggingIn(name) })
      await connectServers(connectors, serverConfigOf(connector, token), [connector.id], onLogin)
      onDone([keyOf(connector)])
    })
  }
  const cancel = () => {
    isCancelled.current = true
    void connectors.cancelLogin()
  }

  const subtitle = {
    installed: words.installed,
    missing: words.notInstalled,
    login: words.viaLogin(connector.name),
    token: words.viaToken,
    local: words.viaLocal,
    app: words.viaApp(connector.name),
  }[how]
  // while connecting, a server is already in the config before its login: it is not added until that is through
  const isConnected = busy === null && isAdded(connector, connectors)
  const action = {
    installed: words.add,
    missing: words.recheck,
    login: words.loginButton,
    token: words.connect,
    local: words.add,
    app: words.connect,
  }[how]

  return (
    <div className="flex flex-col">
      <SheetHeader titleId="connector-dialog-title" title={connector.name} onBack={onBack} onClose={onClose} />
      <div className="max-h-[min(460px,60vh)] overflow-y-auto px-5 pb-5">
        <div className="flex items-center gap-3.5 pt-2">
          <ConnectorLogo id={connector.id} name={connector.name} size={52} />
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-lg font-semibold">
              {connector.name}
              <KindTag kind={connector.kind} />
            </p>
            <p className="text-sm text-muted">{subtitle}</p>
          </div>
        </div>
        <ConnectorBlock title={words.can}>
          <Abilities lines={item.can ?? strings().connectors.cliCan} />
        </ConnectorBlock>
        {!isConnected && (
          <ConnectorBlock title={words.how}>
            {how === 'installed' && program?.kind === 'installed' && (
              <>
                <Facts
                  facts={[
                    [words.path, program.path],
                    [words.version, program.version],
                  ]}
                />
                <Tip>{item.tip ?? words.cliTip}</Tip>
              </>
            )}
            {how === 'missing' && <Tip>{item.installTip ?? words.installTip}</Tip>}
            {how === 'missing' && connector.kind === 'cliTool' && (
              <a
                href={connector.download}
                target="_blank"
                rel="noreferrer"
                className="mt-2.5 inline-block text-sm text-accent hover:underline"
              >
                {words.download(connector.name)}
              </a>
            )}
            {how === 'login' && <Tip>{words.loginTip(connector.name)}</Tip>}
            {how === 'app' && <Tip>{item.tip}</Tip>}
            {how === 'local' && connector.kind === 'mcp' && connector.how.kind === 'local' && (
              <>
                <Tip>{words.localTip}</Tip>
                <Command text={[connector.how.command, ...connector.how.args].join(' ')} />
              </>
            )}
            {how === 'token' && (
              <>
                <FormField
                  id="connector-token"
                  label={item.tokenLabel ?? ''}
                  type="password"
                  autoComplete="off"
                  value={token}
                  onChange={(event) => onTokenChange(event.target.value)}
                  autoFocus
                />
                <Tip>
                  {item.tip} {words.tokenTip}
                </Tip>
              </>
            )}
          </ConnectorBlock>
        )}
      </div>
      <SheetFooter busy={busy?.text ?? null} error={error}>
        {isConnected ? (
          <>
            <span className="flex items-center gap-1 text-sm text-muted">
              <Icon name="check" size={14} />
              {words.alreadyAdded}
            </span>
            <Button onClick={() => onManage(keyOf(connector))}>{words.manage}</Button>
          </>
        ) : busy?.kind === 'loggingIn' ? (
          <Button onClick={cancel}>{words.cancel}</Button>
        ) : (
          <PrimaryButton disabled={busy !== null} onClick={connect}>
            {action}
          </PrimaryButton>
        )}
      </SheetFooter>
    </div>
  )
}

function Tip({ children }: { children: ReactNode }) {
  return <p className="mt-2.5 text-xs leading-relaxed text-soft">{children}</p>
}

function Command({ text }: { text: string }) {
  const [copied, copy] = useCopy()
  return (
    <div className="mt-2 flex items-center gap-2 rounded-md bg-bubble py-1.5 pr-1.5 pl-3">
      <code className="min-w-0 flex-1 truncate font-mono text-xs">{text}</code>
      <Button onClick={() => copy(text)}>{copied ? COPIED_LABEL[copied] : strings().connectors.detail.copy}</Button>
    </div>
  )
}
