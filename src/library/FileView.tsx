import { AnimatePresence } from 'motion/react'
import { type KeyboardEvent, type MouseEvent, Suspense, use, useState } from 'react'
import { mediaType } from '../../shared/attachment'
import type { LibraryFile, LibraryVersion, AppBridge } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import { ipcErrorMessage, type Loaded, settle } from '../ipcErrorMessage'
import { timeLabel } from '../timeLabel'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Segmented } from '../ui/Segmented'
import { useFlash } from '../ui/useFlash'
import { FilePreview, jsonProblem } from './FilePreview'
import { type FileType, fileTypeOf, hasTextPreview } from './fileType'
import { SourceEditor } from './SourceEditor'
import { VersionHistory } from './VersionHistory'

export type LibraryReader = Pick<
  AppBridge,
  'readLibraryFile' | 'saveLibraryFile' | 'libraryVersions' | 'revealLibraryItem' | 'openLibraryItem' | 'attachmentUrl'
>

interface Props {
  file: Promise<Loaded<LibraryFile>>
  botId: string
  botName: string
  reader: LibraryReader
  draft: string | null // the user's edit, not saved yet
  isChangedOnDisk: boolean // the bot wrote the file since it was read
  onDraft: (draft: string | null) => void
  onSaved: (writtenAt: number, content: string) => void
  onReload: () => void // drops the draft and reads the file again
  onAsk: (text: string) => void // the selected part goes to the message box, for the bot to change
}

/** One file of the library: its preview, its source to edit, its versions. */
export function FileView({ file, ...rest }: Props) {
  const loaded = use(file)
  if (loaded.kind === 'failed')
    return (
      <p role="alert" className="min-w-0 overflow-y-auto p-6 pr-14 text-sm wrap-anywhere text-danger">
        {strings().library.failed(loaded.message)}
      </p>
    )
  return <OpenFile initial={loaded.value} {...rest} />
}

interface Ask {
  text: string
  at: { x: number; y: number } | null // where the mouse let go; null for a selection made with the keyboard
}

function OpenFile({
  initial,
  botId,
  botName,
  reader,
  draft,
  isChangedOnDisk,
  onDraft,
  onSaved,
  onReload,
  onAsk,
}: Omit<Props, 'file'> & { initial: LibraryFile }) {
  const words = strings().library
  const [file, setFile] = useState(initial)
  const type = fileTypeOf(file.path)
  const [view, setView] = useState<'preview' | 'source'>(hasTextPreview(type) ? 'preview' : 'source')
  const [versions, setVersions] = useState<Promise<Loaded<LibraryVersion[]>> | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isRefused, setIsRefused] = useState(false) // the last save found the file changed on disk
  const [restoring, setRestoring] = useState<string | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [notice, showNotice] = useFlash<{ isFailure: boolean; text: string }>()
  const text = draft ?? file.text
  const problem = type === 'json' && draft !== null ? jsonProblem(draft) : null
  const isConflict = draft !== null && !isSaving && (isRefused || isChangedOnDisk)
  const fail = (error: unknown) => showNotice({ isFailure: true, text: words.actionFailed(ipcErrorMessage(error)) })

  async function save(modifiedAt: number | null) {
    if (draft === null || problem !== null || isSaving) return
    setIsSaving(true)
    try {
      const saved = await reader.saveLibraryFile(botId, file.path, draft, modifiedAt)
      if (saved.kind === 'changed') return setIsRefused(true)
      setFile(saved.file)
      setIsRefused(false)
      onSaved(saved.writtenAt, draft)
      showNotice({ isFailure: false, text: words.saved(botName) })
    } catch (error) {
      showNotice({ isFailure: true, text: words.saveFailed(ipcErrorMessage(error)) })
    } finally {
      setIsSaving(false)
    }
  }

  const showVersions = () => setVersions(settle(reader.libraryVersions(botId, file.path)))
  const restore = (content: string) => {
    onDraft(content === file.text ? null : content)
    setVersions(null)
  }

  function pickSelection(event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) {
    if (event.target instanceof Element && event.target.closest('button')) return // the ask button itself
    const area = event.currentTarget
    const picked = selectionIn(area, event.target)
    if (!picked) return setAsk(null)
    const box = area.getBoundingClientRect()
    const x = Math.min(
      Math.max(('clientX' in event ? event.clientX : 0) - box.left, ASK_HALF_PX),
      box.width - ASK_HALF_PX,
    )
    const at = 'clientX' in event ? { x, y: event.clientY - box.top } : null
    setAsk({ text: words.askAbout(file.path, picked.lines, picked.excerpt), at })
  }

  return (
    <section aria-label={file.path} className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-2 border-b border-line pr-14 pl-6">
        <span className="min-w-0 flex-1">
          <h3 className="truncate text-md font-semibold">{file.path.split(/[\\/]/).at(-1)}</h3>
          <p
            data-problem={problem !== null || undefined}
            className="truncate text-xs text-muted data-problem:text-danger"
          >
            {problem ?? (draft === null ? words.modifiedAt(timeLabel(file.modifiedAt)) : words.unsaved)}
          </p>
        </span>
        {notice && (
          <span
            role="status"
            data-failure={notice.isFailure || undefined}
            className="max-w-[300px] truncate text-sm text-muted data-failure:text-danger"
          >
            {notice.text}
          </span>
        )}
        {draft !== null && (
          <>
            <button onClick={() => onDraft(null)} className="h-8 shrink-0 rounded-full px-3 text-sm text-soft">
              {words.discard}
            </button>
            <button
              disabled={isSaving || problem !== null}
              onClick={() => void save(file.modifiedAt)}
              className="h-8 shrink-0 rounded-full bg-ink px-3.5 text-sm text-canvas disabled:opacity-40"
            >
              {words.save}
            </button>
          </>
        )}
        {text !== null && hasTextPreview(type) && !versions && (
          <Segmented
            label={words.view}
            options={[
              { id: 'preview', label: words.preview, icon: 'eye' },
              { id: 'source', label: words.source, icon: 'braces' },
            ]}
            value={view}
            onChange={setView}
          />
        )}
        {text !== null && (
          <IconButton
            icon="clock"
            label={words.history}
            onClick={() => (versions ? setVersions(null) : showVersions())}
          />
        )}
        <IconButton
          icon="folder"
          label={words.reveal}
          onClick={() => reader.revealLibraryItem(file.path).catch(fail)}
        />
      </header>
      {isConflict && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-warning/10 px-6 py-2.5 text-sm"
        >
          <span className="text-warning">
            <Icon name="warning" size={15} />
          </span>
          <span className="min-w-0 flex-1">{words.conflict.title}</span>
          <button onClick={showVersions} className="h-7 rounded-full bg-surface px-3 text-sm">
            {words.conflict.look}
          </button>
          <button onClick={() => void save(null)} className="h-7 rounded-full bg-surface px-3 text-sm">
            {words.conflict.overwrite}
          </button>
          <button
            onClick={() => {
              setIsRefused(false)
              onReload()
            }}
            className="h-7 rounded-full bg-surface px-3 text-sm"
          >
            {words.conflict.drop}
          </button>
        </div>
      )}
      {versions ? (
        <Suspense fallback={<p className="p-5 text-sm text-muted">{words.loading}</p>}>
          <VersionHistory
            versions={versions}
            botName={botName}
            onRestore={(content) => (draft !== null && draft !== content ? setRestoring(content) : restore(content))}
          />
        </Suspense>
      ) : (
        <article
          onMouseDown={() => setAsk(null)}
          onMouseUp={pickSelection}
          onKeyUp={pickSelection}
          className="relative flex min-h-0 flex-1 flex-col"
        >
          {text === null ? (
            <NotText file={file} type={type} reader={reader} onFailure={fail} />
          ) : view === 'preview' && hasTextPreview(type) ? (
            <FilePreview type={type} path={file.path} text={text} />
          ) : (
            <SourceEditor
              path={file.path}
              value={text}
              onChange={(next) => onDraft(next === file.text ? null : next)}
              onSave={() => void save(file.modifiedAt)}
            />
          )}
          {ask && (
            <button
              onMouseDown={(event) => {
                event.preventDefault() // keeps the selection
                event.stopPropagation()
              }}
              onClick={() => onAsk(ask.text)}
              style={ask.at ? { left: ask.at.x, top: ask.at.y + 14 } : { left: '50%', bottom: 20 }}
              className="absolute z-10 flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full bg-ink px-3.5 text-sm whitespace-nowrap text-canvas shadow-card"
            >
              <Icon name="chat" size={14} />
              {words.ask}
            </button>
          )}
        </article>
      )}
      <AnimatePresence>
        {restoring !== null && (
          <ConfirmDialog
            title={words.confirm.title}
            body={words.confirm.body}
            confirmLabel={words.confirm.discard}
            onConfirm={() => restore(restoring)}
            onClose={() => setRestoring(null)}
          />
        )}
      </AnimatePresence>
    </section>
  )
}

/** What the user selected inside `area`: in the source, with its line numbers. */
function selectionIn(area: HTMLElement, target: EventTarget) {
  if (target instanceof HTMLTextAreaElement) {
    const { selectionStart, selectionEnd, value } = target
    const selected = value.slice(selectionStart, selectionEnd)
    const excerpt = selected.trim()
    if (!excerpt) return null
    const from = selectionStart + selected.length - selected.trimStart().length
    return { excerpt, lines: strings().library.lines(lineAt(value, from), lineAt(value, from + excerpt.length - 1)) }
  }
  const selection = window.getSelection()
  const excerpt = selection?.toString().trim()
  if (!excerpt || !selection?.anchorNode || !area.contains(selection.anchorNode)) return null
  return { excerpt, lines: '' }
}

const lineAt = (text: string, at: number) => text.slice(0, at).split('\n').length

const ASK_HALF_PX = 80 // half the ask button's width: it is centred where the mouse let go, kept inside the file

interface NotTextProps {
  file: LibraryFile
  type: FileType
  reader: LibraryReader
  onFailure: (error: unknown) => void
}

function NotText({ file, type, reader, onFailure }: NotTextProps) {
  const words = strings().library
  if (type === 'pdf')
    return (
      <iframe
        title={file.path}
        src={`${reader.attachmentUrl(file.path)}#navpanes=0&view=FitH`}
        className="min-h-0 flex-1"
      />
    )
  if (type === 'image')
    return (
      <div className="grid min-h-0 flex-1 place-items-center overflow-auto p-6">
        <img
          src={reader.attachmentUrl(file.path)}
          alt={file.path}
          className="max-h-full max-w-full rounded-md object-contain"
        />
      </div>
    )
  return (
    <div className="grid min-h-0 flex-1 place-items-center p-6">
      <div className="flex max-w-[360px] flex-col items-center gap-3 text-center">
        <span className="grid size-12 place-items-center rounded-lg bg-bubble text-soft">
          <Icon name="file" />
        </span>
        <p className="text-sm text-muted">{words.notText}</p>
        <div className="flex gap-2">
          <button
            onClick={() => reader.revealLibraryItem(file.path).catch(onFailure)}
            className="h-8 rounded-full bg-bubble px-3.5 text-sm"
          >
            {words.reveal}
          </button>
          {mediaType(file.path) && (
            <button
              onClick={() => reader.openLibraryItem(file.path).catch(onFailure)}
              className="h-8 rounded-full bg-bubble px-3.5 text-sm"
            >
              {words.openDefault}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
