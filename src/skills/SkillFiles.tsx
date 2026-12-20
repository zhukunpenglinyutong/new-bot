import { Suspense, use, useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import { type SkillFileView, type SkillRef, splitFrontmatter } from '../../shared/skill'
import { strings } from '../../shared/strings'
import { type Loaded, settle } from '../ipcErrorMessage'
import { BackButton } from '../ui/BackButton'
import { DocumentMarkdown } from '../ui/DocumentMarkdown'
import { Icon } from '../ui/Icon'
import { Segmented } from '../ui/Segmented'

export type SkillReader = Pick<AppBridge, 'skillFiles' | 'skillFile'>

interface Props {
  skill: SkillRef
  reader: SkillReader
}

/** Every file of a skill, read only: the tree on the left, the open file on the right, SKILL.md first; on a phone the tree, then a file. */
export function SkillFiles({ skill, reader }: Props) {
  // read once per skill shown; the files of an installed skill change only when it is installed again
  const [listing] = useState(() => settle(reader.skillFiles(skill)))
  return (
    <Suspense fallback={<p className="p-5 text-sm text-muted">{strings().skills.files.loading}</p>}>
      <Files listing={listing} skill={skill} reader={reader} />
    </Suspense>
  )
}

interface FilesProps extends Props {
  listing: Promise<Loaded<SkillFileView[]>>
}

function Files({ listing, skill, reader }: FilesProps) {
  const words = strings().skills.files
  const loaded = use(listing)
  const files = loaded.kind === 'loaded' ? loaded.value : []
  const load = (path: string) => ({ path, text: settle(reader.skillFile(skill, path)) })
  const [open, setOpen] = useState(() => (files[0] ? load(files[0].path) : null))
  const [isFileShown, setIsFileShown] = useState(false) // on a phone, the open file in place of the tree
  if (loaded.kind === 'failed') return <p className="p-5 text-sm text-danger">{words.failed(loaded.message)}</p>
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1">
      <nav
        aria-label={words.list}
        data-shown={!isFileShown}
        className="w-[230px] shrink-0 overflow-y-auto border-r border-line p-1.5 max-sm:w-full max-sm:border-0 max-sm:px-3 max-sm:data-[shown=false]:hidden"
      >
        <FileTree
          files={files}
          openPath={open?.path}
          onOpen={(path) => {
            setOpen(load(path))
            setIsFileShown(true)
          }}
        />
      </nav>
      {open && (
        <Suspense key={open.path} fallback={<p className="p-5 text-sm text-muted">{words.loading}</p>}>
          <Preview
            path={open.path}
            text={open.text}
            file={files.find((file) => file.path === open.path)}
            isShown={isFileShown}
            onBack={() => setIsFileShown(false)}
          />
        </Suspense>
      )}
    </div>
  )
}

/** The files under their folders, each folder named once above the files in it. */
function FileTree({
  files,
  openPath,
  onOpen,
}: {
  files: SkillFileView[]
  openPath?: string
  onOpen: (path: string) => void
}) {
  return (
    <ul>
      {files.map((file, index) => {
        const folder = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : ''
        const previous = files[index - 1]?.path ?? ''
        const isNewFolder = folder !== '' && !previous.startsWith(`${folder}/`)
        const depth = folder ? folder.split('/').length : 0
        return (
          <li key={file.path}>
            {isNewFolder && (
              <span className="flex h-7 items-center gap-1.5 px-2 text-sm text-muted">
                <Icon name="folder" size={15} />
                <span className="truncate">{folder}</span>
              </span>
            )}
            <button
              type="button"
              title={file.path}
              aria-current={file.path === openPath}
              onClick={() => onOpen(file.path)}
              style={{ paddingLeft: 8 + depth * 14 }}
              className="flex h-7 w-full items-center gap-1.5 rounded-sm pr-2 text-left text-sm aria-current:bg-hover max-sm:h-10 max-sm:text-md max-sm:aria-current:bg-transparent"
            >
              <Icon name={file.isScript ? 'terminal' : 'file'} size={15} />
              <span className="min-w-0 flex-1 truncate">{file.path.slice(folder ? folder.length + 1 : 0)}</span>
              {file.isScript && <span className="size-1.5 shrink-0 rounded-full bg-warning" />}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

interface PreviewProps {
  path: string
  text: Promise<Loaded<string | null>>
  file?: SkillFileView
  isShown: boolean // on a phone: else the tree is
  onBack: () => void // on a phone, back to the tree
}

function Preview({ path, text, file, isShown, onBack }: PreviewProps) {
  const words = strings().skills.files
  const loaded = use(text)
  const isMarkdown = path.toLowerCase().endsWith('.md')
  const [view, setView] = useState<'preview' | 'source'>('preview')
  const views = [
    { id: 'preview', label: words.preview, icon: 'eye' },
    { id: 'source', label: words.source, icon: 'braces' },
  ] as const
  return (
    <section data-shown={isShown} className="flex min-w-0 flex-1 flex-col max-sm:data-[shown=false]:hidden">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line pr-2 pl-4">
        <span className="text-soft sm:hidden">
          <BackButton label={words.back} onClick={onBack}>
            {words.list}
          </BackButton>
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted">{path}</span>
        {isMarkdown && <Segmented label={words.view} options={views} value={view} onChange={setView} />}
      </header>
      {file?.isScript && (
        <p className="flex items-start gap-2 border-b border-line bg-warning/10 px-4 py-2.5 text-sm text-soft">
          <span className="mt-0.5 text-warning">
            <Icon name="warning" size={15} />
          </span>
          {words.scriptNote}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
        {loaded.kind === 'failed' && <p className="text-sm text-danger">{words.failed(loaded.message)}</p>}
        {loaded.kind === 'loaded' && loaded.value === null && <p className="text-sm text-muted">{words.notText}</p>}
        {loaded.kind === 'loaded' &&
          loaded.value !== null &&
          (isMarkdown && view === 'preview' ? (
            <MarkdownPreview text={loaded.value} />
          ) : (
            <pre className="font-mono text-xs leading-relaxed whitespace-pre-wrap text-ink">{loaded.value}</pre>
          ))}
      </div>
    </section>
  )
}

/** A Markdown file as a document; its front matter (SKILL.md's name and description) stays as written above it. */
function MarkdownPreview({ text }: { text: string }) {
  const { head, body } = splitFrontmatter(text)
  return (
    <>
      {head && (
        <pre className="mb-4 rounded-md bg-bubble px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap text-soft">
          {head}
        </pre>
      )}
      <DocumentMarkdown text={body} />
    </>
  )
}
