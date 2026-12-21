import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { isPdf, mediaType } from '../shared/attachment'
import type { Entry, HarnessEvent, LibraryFile, LibraryItem, LibrarySave, LibraryVersion } from '../shared/bridge'
import { BYTES_PER_MB } from '../shared/limits'
import { strings } from '../shared/strings'
import type { Store } from './store'
import type { Workspace } from './workspace'

const DOC_EXTENSIONS = new Set(['.md', '.markdown', '.txt'])
export const LIBRARY_TEXT_MAX_BYTES = 1_000_000 // a bigger file is not opened as text in the library dialog
// fatal: a text in another encoding (a GBK export, say) would come out garbled, and saving it would keep it so
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

const WriteInput = z.object({ content: z.string() })
const EditInput = z.object({ oldText: z.string(), newText: z.string() })

export function libraryItems(store: Store, workspace: Workspace, botId: string): LibraryItem[] {
  const writtenAt = new Map(store.libraryWrites(botId).map(({ file, at }) => [file, at]))
  return [...writtenAt]
    .filter(([file]) => workspace.has(file))
    .map(([file, at]) => ({ kind: kindOf(file), path: file, writtenAt: at }))
    .sort((a, b) => b.writtenAt - a.writtenAt)
}

/** Any file in the library, not only those listed: a bot's command can copy one in, and its replies link to it. */
export function libraryFile(workspace: Workspace, wanted: string) {
  if (!workspace.has(wanted)) throw new Error(strings().harness.library.missing(wanted))
  const absolute = workspace.resolve(wanted)
  return { absolute, kind: kindOf(absolute) }
}

export function readLibraryFile(workspace: Workspace, wanted: string): LibraryFile {
  const { absolute } = libraryFile(workspace, wanted)
  const { size, mtimeMs } = fs.statSync(absolute)
  const data = isPdf(absolute) || size > LIBRARY_TEXT_MAX_BYTES ? null : fs.readFileSync(absolute)
  return {
    // paths recorded in the library go to the model, the panel and links: separators stay `/` on every platform
    path: path.relative(workspace.root, absolute).split(path.sep).join('/'),
    text: data === null ? null : textOf(data),
    modifiedAt: mtimeMs,
  }
}

// line ends as a text field gives them back: \r\n would make every line of a Windows file look changed
function textOf(data: Buffer): string | null {
  if (data.subarray(0, 8000).includes(0)) return null
  try {
    return UTF8.decode(data).replaceAll('\r\n', '\n')
  } catch {
    return null // not UTF-8: shown as a file to open elsewhere
  }
}

interface SaveContext {
  store: Store
  workspace: Workspace
  emit: (event: HarnessEvent) => void
}

/** The user's edit; the bot's chat records it, which is how the bot learns of it, and its panel lists the file as new. */
export function saveLibraryFile(
  { store, workspace, emit }: SaveContext,
  botId: string,
  wanted: string,
  content: string,
  modifiedAt: number | null,
): LibrarySave {
  const { absolute } = libraryFile(workspace, wanted)
  const { mtimeMs, size } = fs.statSync(absolute)
  if (modifiedAt !== null && mtimeMs !== modifiedAt) return { kind: 'changed' }
  const isWindowsText = size <= LIBRARY_TEXT_MAX_BYTES && fs.readFileSync(absolute, 'utf8').includes('\r\n')
  const written = isWindowsText ? content.replace(/\r?\n/g, '\r\n') : content
  if (Buffer.byteLength(written) > LIBRARY_TEXT_MAX_BYTES)
    throw new Error(strings().harness.library.tooBig(LIBRARY_TEXT_MAX_BYTES / BYTES_PER_MB))
  fs.writeFileSync(absolute, written)
  const file = readLibraryFile(workspace, absolute)
  const entry = store.append(botId, { kind: 'file-edit', path: file.path, content })
  emit({ kind: 'entry', botId, entry: { seq: entry.seq, at: entry.at, kind: 'file-edit', path: file.path } }) // as history reads it
  emit({ kind: 'library', botId, library: libraryItems(store, workspace, botId) })
  return { kind: 'saved', file, writtenAt: entry.at }
}

/**
 * The texts a file had, oldest first, as far as the records tell: an edit is replayed on the text before it, and once
 * one cannot be (something unrecorded changed the file), nothing is known until the next whole write. Edits replay on
 * the text as written; each version comes with plain line ends, as the file itself is shown.
 */
export function libraryVersions(store: Store, botId: string, file: string): LibraryVersion[] {
  const versions: (LibraryVersion & { transcriptId: string })[] = []
  let known: string | undefined
  for (const { transcriptId, entry } of store.libraryChanges(botId, file)) {
    known = contentAfter(entry, known)
    if (known === undefined) continue
    const version = { at: entry.at, isByUser: entry.kind === 'file-edit', content: known, transcriptId }
    const last = versions.at(-1)
    // a task writing a long file in parts makes one version, not one per part
    if (last && !last.isByUser && !version.isByUser && last.transcriptId === transcriptId) versions.pop()
    versions.push(version)
  }
  return versions.map(({ at, isByUser, content }) => ({ at, isByUser, content: content.replaceAll('\r\n', '\n') }))
}

function contentAfter(entry: Entry, before: string | undefined): string | undefined {
  if (entry.kind === 'file-edit') return entry.content
  if (entry.kind !== 'tool') return undefined
  if (entry.name === 'write_file') return WriteInput.safeParse(entry.input).data?.content
  const edit = EditInput.safeParse(entry.input).data
  const at = edit && before !== undefined ? before.indexOf(edit.oldText) : -1
  // as edit_file itself: the text must be there exactly once, or the text before is not what the file had
  if (!edit || before === undefined || at === -1 || before.includes(edit.oldText, at + 1)) return undefined
  return before.slice(0, at) + edit.newText + before.slice(at + edit.oldText.length)
}

function kindOf(file: string): LibraryItem['kind'] {
  if (DOC_EXTENSIONS.has(path.extname(file).toLowerCase())) return 'doc'
  return mediaType(file) ? 'media' : 'file'
}
