import { type FormEvent, useRef, useState } from 'react'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { Button, PrimaryButton } from '../ui/Button'
import { Segmented } from '../ui/Segmented'
import { connectServers } from './connectServers'
import { type CustomFields, type CustomMode, customServerConfig } from './customServerConfig'
import { FormField } from './FormField'
import { SheetFooter } from './SheetFooter'
import { SheetHeader } from './SheetHeader'
import type { Connectors } from './useConnectors'

export interface CustomDraft {
  mode: CustomMode
  fields: CustomFields
}

interface Props {
  connectors: Connectors
  draft: CustomDraft | undefined
  onDraftChange: (draft: CustomDraft) => void
  onDone: (keys: string[]) => void
  onClose: () => void
}

const EXAMPLE = '{\n  "mcpServers": {\n    "my-crm": { "url": "https://example.com/mcp" }\n  }\n}'
const EMPTY: CustomDraft = { mode: 'json', fields: { name: '', url: '', header: '', command: '', env: '', config: '' } }

/** Adding an MCP server the directory does not have: by its URL, the command that starts it, or a pasted config. */
export function CustomConnector({ connectors, draft = EMPTY, onDraftChange, onDone, onClose }: Props) {
  const words = strings().connectors.custom
  const { mode, fields } = draft
  const [restored] = useState(fields)
  const [busy, setBusy] = useState<{ text: string; isLoggingIn: boolean } | null>(null)
  const [error, setError] = useState('')
  const isCancelled = useRef(false)
  const field = (key: keyof CustomFields) => ({
    value: fields[key],
    onChange: (event: { target: { value: string } }) => {
      const next = { ...fields, [key]: event.target.value }
      if (key === 'url' && fields.header === restored.header) next.header = ''
      if (key === 'command' && fields.env === restored.env) next.env = ''
      onDraftChange({ mode, fields: next })
    },
  })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const built = customServerConfig(mode, fields)
    if (built.kind === 'invalid') return setError(built.message)
    isCancelled.current = false
    setBusy({ text: strings().connectors.detail.connecting, isLoggingIn: false })
    setError('')
    try {
      const onLogin = (name: string) =>
        setBusy({ text: strings().connectors.detail.loggingIn(name), isLoggingIn: true })
      const added = await connectServers(connectors, built.config, built.names, onLogin)
      onDone(added.map((server) => `mcp:${server.name}`))
    } catch (failure) {
      if (!isCancelled.current) setError(ipcErrorMessage(failure))
    }
    setBusy(null)
  }

  return (
    <form onSubmit={submit} className="flex flex-col">
      <SheetHeader titleId="connector-dialog-title" title={words.title} onClose={onClose} />
      <div className="flex flex-col gap-3.5 px-5 pt-2 pb-5">
        <Segmented
          label={words.modes}
          value={mode}
          onChange={(next) => {
            onDraftChange({ mode: next, fields })
            setError('')
          }}
          options={[
            { id: 'json', label: words.json },
            { id: 'remote', label: words.remote },
            { id: 'local', label: words.local },
          ]}
        />
        {mode !== 'json' && (
          <FormField id="custom-name" label={words.name} placeholder="my-crm" autoFocus {...field('name')} />
        )}
        {mode === 'remote' && (
          <>
            <FormField id="custom-url" label={words.url} placeholder="https://example.com/mcp" {...field('url')} />
            <FormField
              id="custom-header"
              label={words.header}
              placeholder="Authorization: Bearer …"
              autoComplete="off"
              {...field('header')}
            />
            <p className="text-xs leading-relaxed text-soft">{words.remoteTip}</p>
          </>
        )}
        {mode === 'local' && (
          <>
            <FormField
              id="custom-command"
              label={words.command}
              placeholder="npx -y obsidian-mcp ~/Notes"
              {...field('command')}
            />
            <TextArea id="custom-env" label={words.env} placeholder={words.envPlaceholder} rows={3} {...field('env')} />
            <p className="text-xs leading-relaxed text-soft">{words.localTip}</p>
          </>
        )}
        {mode === 'json' && (
          <>
            <TextArea
              id="custom-config"
              label={words.config}
              placeholder={EXAMPLE}
              rows={10}
              autoFocus
              {...field('config')}
            />
            <p className="text-xs leading-relaxed text-soft">{words.jsonTip}</p>
          </>
        )}
      </div>
      <SheetFooter busy={busy?.text ?? null} error={error}>
        {busy?.isLoggingIn ? (
          <Button
            onClick={() => {
              isCancelled.current = true
              void connectors.cancelLogin()
            }}
          >
            {strings().connectors.detail.cancel}
          </Button>
        ) : (
          <PrimaryButton type="submit" disabled={busy !== null}>
            {words.connect}
          </PrimaryButton>
        )}
      </SheetFooter>
    </form>
  )
}

interface TextAreaProps {
  id: string
  label: string
  value: string
  onChange: (event: { target: { value: string } }) => void
  rows: number
  placeholder?: string
  autoFocus?: boolean
}

function TextArea({ id, label, ...area }: TextAreaProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm text-soft">
        {label}
      </label>
      <textarea
        id={id}
        spellCheck={false}
        {...area}
        className="resize-none rounded-md border border-line bg-surface px-3 py-2 font-mono text-sm text-ink outline-none placeholder:font-sans placeholder:text-muted/70 focus:border-ink/20 focus:ring-3 focus:ring-ink/5"
      />
    </div>
  )
}
