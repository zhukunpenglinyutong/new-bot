import { AnimatePresence } from 'motion/react'
import { Suspense, useState } from 'react'
import type { LibraryFile, LibraryItem } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import { type Loaded, settle } from '../ipcErrorMessage'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { FileView, type LibraryReader } from './FileView'
import type { LibraryRequest } from './useLibraryFile'

interface Props {
  botName: string
  library: LibraryItem[] // the bot's panel lists them; kept up to date by the harness's events
  initial: LibraryRequest
  reader: LibraryReader
  onAsk: (text: string) => void // closes the dialog and puts the text in the bot's message box
  onClose: () => void
}

/** The file being shown: `loads` counts its reads, `knownAt` is the newest write of it the view has caught up with. */
interface Opened {
  path: string
  loads: number
  knownAt: number
}

/** A bot's library in the app: its files on the left, the open one on the right to look at, edit and compare. */
export function LibraryDialog({ botName, library, initial, reader, onAsk, onClose }: Props) {
  const words = strings().library
  const path = initial.file?.kind === 'loaded' ? initial.file.value.path : ''
  const writtenAtOf = (file: string, items = library) => items.find((item) => item.path === file)?.writtenAt ?? 0
  const [{ selected, draft }, setView] = useState<{ selected?: Opened; draft: string | null }>({ draft: null })
  const opened = selected ?? { path, loads: 0, knownAt: writtenAtOf(path, initial.library) }
  const setDraft = (text: string | null) => setView((current) => ({ ...current, draft: text }))
  const [pending, setPending] = useState<(() => void) | null>(null) // what waits for the user to drop their draft
  // a read per load, kept so a render again (StrictMode's too) suspends on the same one
  const [reads] = useState(() => new Map<string, Promise<Loaded<LibraryFile>>>())
  const listedAt = writtenAtOf(opened.path)
  const open = (file: string) =>
    setView({ selected: { path: file, loads: opened.loads + 1, knownAt: writtenAtOf(file) }, draft: null })
  if (draft === null && listedAt > opened.knownAt) open(opened.path)
  const key = `${opened.loads}:${opened.path}`
  const read =
    reads.get(key) ??
    (opened.loads === 0 ? initial.file && Promise.resolve(initial.file) : settle(reader.readLibraryFile(opened.path)))
  if (read) reads.set(key, read)

  const loading = <p className="flex-1 p-6 text-sm text-muted">{words.loading}</p>
  const guard = (action: () => void) => (draft === null ? action() : setPending(() => action))

  return (
    <Dialog
      labelledBy="library-title"
      onClose={() => guard(onClose)}
      className="flex h-[min(760px,90vh)] w-[min(1100px,94vw)] overflow-hidden rounded-2xl bg-surface"
    >
      <nav aria-labelledby="library-title" className="flex w-[240px] shrink-0 flex-col border-r border-line bg-canvas">
        <h2 id="library-title" className="truncate px-5 pt-5 pb-3 text-md font-semibold">
          {words.title(botName)}
        </h2>
        <FileList
          library={library}
          openPath={opened.path}
          onOpen={(file) => file !== opened.path && guard(() => open(file))}
        />
      </nav>
      <Suspense key={key} fallback={loading}>
        {read ? (
          <FileView
            file={read}
            botId={initial.botId}
            botName={botName}
            reader={reader}
            draft={draft}
            isChangedOnDisk={listedAt > opened.knownAt}
            onDraft={setDraft}
            onSaved={(writtenAt, content) => {
              setView((current) => {
                if (current.selected !== selected) return current
                return {
                  selected: { ...opened, knownAt: Math.max(opened.knownAt, writtenAt) },
                  draft: current.draft === content ? null : current.draft,
                }
              })
            }}
            onReload={() => open(opened.path)}
            onAsk={(text) => guard(() => onAsk(text))}
          />
        ) : (
          loading
        )}
      </Suspense>
      <IconButton
        icon="close"
        label={words.close}
        onClick={() => guard(onClose)}
        className="absolute top-3.5 right-3.5"
      />
      <AnimatePresence>
        {pending && (
          <ConfirmDialog
            title={words.confirm.title}
            body={words.confirm.body}
            confirmLabel={words.confirm.discard}
            onConfirm={() => {
              setDraft(null)
              pending()
            }}
            onClose={() => setPending(null)}
          />
        )}
      </AnimatePresence>
    </Dialog>
  )
}

/** The files under their folders, each folder named once above its files. */
function FileList({
  library,
  openPath,
  onOpen,
}: {
  library: LibraryItem[]
  openPath: string
  onOpen: (path: string) => void
}) {
  const files = library.toSorted((a, b) => a.path.localeCompare(b.path))
  return (
    <ul aria-label={strings().library.list} className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
      {files.map((file, index) => {
        const folder = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : ''
        const isNewFolder = folder !== '' && !(files[index - 1]?.path ?? '').startsWith(`${folder}/`)
        return (
          <li key={file.path}>
            {isNewFolder && (
              <span className="flex h-7 items-center gap-1.5 px-2 text-xs text-muted">
                <Icon name="folder" size={14} />
                <span className="truncate">{folder}</span>
              </span>
            )}
            <button
              type="button"
              title={file.path}
              aria-current={file.path === openPath}
              onClick={() => onOpen(file.path)}
              data-nested={folder !== '' || undefined}
              className="flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left text-sm aria-current:bg-hover data-nested:pl-6"
            >
              <Icon name={file.kind === 'media' ? 'eye' : file.kind} size={15} />
              <span className="min-w-0 flex-1 truncate">{file.path.slice(folder ? folder.length + 1 : 0)}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
