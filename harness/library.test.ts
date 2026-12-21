// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { HarnessEvent } from '../shared/bridge'
import { libraryFile, libraryItems, libraryVersions, readLibraryFile, saveLibraryFile } from './library'
import { createStore, type Store } from './store'
import { createWorkspace, type Workspace } from './workspace'

let dir: string
let store: Store
let workspace: Workspace
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-'))
  store = createStore(path.join(dir, 'app.db'))
  workspace = createWorkspace(path.join(dir, 'library'))
  // every record a millisecond apart: the library orders the records of a bot's transcripts by when they were made
  let clock = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => ++clock)
})

afterEach(() => {
  vi.restoreAllMocks()
})

function recordWrite(botId: string, written: string) {
  store.append(botId, { kind: 'tool', name: 'write_file', input: { path: written }, output: { written } })
}

function write(botId: string, file: string) {
  workspace.write(file, 'x')
  recordWrite(botId, file)
}

const paths = (botId = 'chief') => libraryItems(store, workspace, botId).map((item) => item.path)

it('lists each written file once, newest write first', async () => {
  write('chief', 'a.md')
  await new Promise((resolve) => setTimeout(resolve, 5))
  write('chief', 'b.md')
  await new Promise((resolve) => setTimeout(resolve, 5))
  write('chief', 'a.md')
  expect(paths()).toEqual(['a.md', 'b.md'])
})

it('skips files deleted since, failed writes, and files written outside the library', () => {
  write('chief', 'gone.md')
  fs.rmSync(path.join(workspace.root, 'gone.md'))
  store.append('chief', { kind: 'tool', name: 'write_file', output: { error: '没有写入权限' } })
  recordWrite('chief', workspace.write(path.join(dir, 'outside.md'), 'x'))
  write('chief', 'kept.md')
  expect(paths()).toEqual(['kept.md'])
})

it('tells documents and media from other files by extension', () => {
  write('chief', 'page.html')
  write('chief', 'shot.png')
  write('chief', 'notes/周报.MD')
  const kindByPath = Object.fromEntries(libraryItems(store, workspace, 'chief').map((item) => [item.path, item.kind]))
  expect(kindByPath).toEqual({ 'page.html': 'file', 'shot.png': 'media', 'notes/周报.MD': 'doc' })
})

it('opens a file in the library that no bot wrote with write_file, by its relative or absolute path', () => {
  workspace.write('copied/shot.png', 'x')
  expect(libraryFile(workspace, 'copied/shot.png').kind).toBe('media')
  expect(libraryFile(workspace, path.join(workspace.root, 'copied/shot.png')).kind).toBe('media')
})

it('opens the file URL in an old reply from the migrated library after the old home is retired', () => {
  const home = path.join(dir, 'old')
  const previous = path.join(home, 'data', 'library')
  fs.writeFileSync(home, 'retired')
  const migrated = createWorkspace(workspace.root, previous)
  // the library's own separator, not the platform's: paths read back out of it keep `/` on every platform
  const relative = 'notes/周报 1.md'
  migrated.write(relative, '迁移后的周报')
  const link = pathToFileURL(path.join(previous, relative))
  const file = readLibraryFile(migrated, decodeURIComponent(link.pathname))
  expect(file).toMatchObject({ path: relative, text: '迁移后的周报' })
})

it('refuses to open a file outside the library or one that is not there', () => {
  fs.writeFileSync(path.join(dir, 'outside.md'), 'x')
  expect(() => libraryFile(workspace, path.join(dir, 'outside.md'))).toThrow('资料库里没有这个文件')
  expect(() => libraryFile(workspace, 'missing.md')).toThrow('资料库里没有这个文件')
})

it('judges a symlinked file by its target, so a .md link to a .command is not opened', () => {
  workspace.write('run.command', 'echo hi')
  fs.symlinkSync('run.command', path.join(workspace.root, 'notes.md'))
  expect(libraryFile(workspace, 'notes.md').kind).toBe('file')
})

// a task of chief's, whose writes the library counts
function startTask(id: string) {
  store.saveTask({
    id,
    botId: 'chief',
    requestedBy: 'chief',
    source: { kind: 'chat' },
    title: id,
    status: 'running',
    statusText: '',
    createdAt: 1,
  })
}

function writeWith(transcriptId: string, file: string, content: string) {
  if (!store.task(transcriptId)) startTask(transcriptId)
  const written = workspace.write(file, content)
  store.append(transcriptId, { kind: 'tool', name: 'write_file', input: { path: file, content }, output: { written } })
}

function editWith(transcriptId: string, file: string, oldText: string, newText: string) {
  store.append(transcriptId, {
    kind: 'tool',
    name: 'edit_file',
    input: { path: file, oldText, newText },
    output: { edited: file },
  })
}

function save(file: string, content: string, modifiedAt: number | null) {
  const events: HarnessEvent[] = []
  const result = saveLibraryFile(
    { store, workspace, emit: (event) => events.push(event) },
    'chief',
    file,
    content,
    modifiedAt,
  )
  return { result, events }
}

it('keeps a PDF out of the text editor even when all its bytes are ASCII', () => {
  workspace.write('proposal.PDF', '%PDF-1.4\n%%EOF')
  expect(readLibraryFile(workspace, 'proposal.PDF').text).toBeNull()
})

it('reads a text file with its modified time, and no text from a binary one', () => {
  workspace.write('notes/a.md', '# 标题')
  workspace.write('shot.png', new Uint8Array([137, 80, 0, 71]))
  expect(readLibraryFile(workspace, 'notes/a.md')).toMatchObject({ path: 'notes/a.md', text: '# 标题' })
  expect(readLibraryFile(workspace, path.join(workspace.root, 'shot.png'))).toMatchObject({
    path: 'shot.png',
    text: null,
  })
})

it("saves the user's edit and records it in the bot's chat, which lists the file as just written", () => {
  workspace.write('plan.md', '旧')
  const { result, events } = save('plan.md', '新', readLibraryFile(workspace, 'plan.md').modifiedAt)
  expect(result).toMatchObject({ kind: 'saved', file: { text: '新' } })
  expect(fs.readFileSync(path.join(workspace.root, 'plan.md'), 'utf8')).toBe('新')
  expect(store.history('chief').at(-1)).toEqual(expect.objectContaining({ kind: 'file-edit', path: 'plan.md' }))
  expect(store.history('chief').at(-1)).not.toHaveProperty('content') // the chat is read every turn; the text is not
  expect(libraryVersions(store, 'chief', 'plan.md').at(-1)).toMatchObject({ isByUser: true, content: '新' })
  expect(events.map((event) => event.kind)).toEqual(['entry', 'library'])
  expect(paths()).toEqual(['plan.md'])
})

it('writes nothing when the file changed since it was read, unless told to overwrite', () => {
  workspace.write('plan.md', '旧')
  const stale = readLibraryFile(workspace, 'plan.md').modifiedAt - 1000
  expect(save('plan.md', '我的', stale).result).toEqual({ kind: 'changed' })
  expect(fs.readFileSync(path.join(workspace.root, 'plan.md'), 'utf8')).toBe('旧')
  expect(save('plan.md', '我的', null).result.kind).toBe('saved')
})

it('refuses to save a file outside the library', () => {
  fs.writeFileSync(path.join(dir, 'outside.md'), 'x')
  expect(() => save(path.join(dir, 'outside.md'), 'y', null)).toThrow('资料库里没有这个文件')
})

it("replays a run's edits into one version, and keeps the user's saves as their own", () => {
  writeWith('task-1', 'plan.md', '开头')
  editWith('task-1', 'plan.md', '开头', '开头\n第二段')
  save('plan.md', '开头\n第二段\n我加的', null)
  writeWith('task-2', 'plan.md', '重写')
  writeWith('task-1', 'other.md', '别的文件')
  expect(libraryVersions(store, 'chief', 'plan.md').map(({ isByUser, content }) => [isByUser, content])).toEqual([
    [false, '开头\n第二段'],
    [true, '开头\n第二段\n我加的'],
    [false, '重写'],
  ])
})

it('knows no version after an edit it cannot replay, until the next whole write', () => {
  writeWith('task-1', 'plan.md', '开头')
  editWith('task-2', 'plan.md', '别人改过的', '新')
  editWith('task-2', 'plan.md', '开头', '新开头')
  writeWith('task-3', 'plan.md', '重写')
  expect(libraryVersions(store, 'chief', 'plan.md').map((version) => version.content)).toEqual(['开头', '重写'])
})

it('does not replay an edit whose text the version before has twice, as edit_file would refuse it', () => {
  writeWith('task-1', 'plan.md', '同 同')
  editWith('task-2', 'plan.md', '同', '异')
  expect(libraryVersions(store, 'chief', 'plan.md').map((version) => version.content)).toEqual(['同 同'])
})

it('gives a Windows text with plain line ends, and saves it back with its own', () => {
  workspace.write('table.csv', 'a,b\r\n1,2\r\n')
  expect(readLibraryFile(workspace, 'table.csv').text).toBe('a,b\n1,2\n')
  save('table.csv', 'a,b\n1,3\n', null)
  expect(fs.readFileSync(path.join(workspace.root, 'table.csv'), 'utf8')).toBe('a,b\r\n1,3\r\n')
})

it('gives the versions a task wrote with Windows line ends in plain ones, as the file is shown', () => {
  writeWith('task-1', 'notes.txt', 'a\r\nb\r\n')
  expect(libraryVersions(store, 'chief', 'notes.txt').map((version) => version.content)).toEqual(['a\nb\n'])
})

it('saves a Windows text with one carriage return per line, whatever line ends it is given', () => {
  workspace.write('table.csv', 'a,b\r\n1,2\r\n')
  save('table.csv', 'a,b\r\n1,3\n', null)
  expect(fs.readFileSync(path.join(workspace.root, 'table.csv'), 'utf8')).toBe('a,b\r\n1,3\r\n')
})

it('refuses to save a Windows text that its own line ends would make too big to open again', () => {
  workspace.write('lines.txt', 'a\r\n')
  expect(() => save('lines.txt', '\n'.repeat(600_000), null)).toThrow('MB')
})

it('gives no text for a file that is not UTF-8, so saving cannot garble it', () => {
  workspace.write('gbk.csv', new Uint8Array([0xc3, 0xfb, 0xb3, 0xc6, 0x2c, 0x31])) // 名称,1 in GBK
  expect(readLibraryFile(workspace, 'gbk.csv').text).toBeNull()
})

it('refuses to save a text too big to open again', () => {
  workspace.write('big.md', 'x')
  expect(() => save('big.md', '字'.repeat(400_000), null)).toThrow('MB')
})

it('keeps Windows writes, user saves and edits in a single history across upgrades and restarts', () => {
  const old = 'notes\\周报 1.md'
  const current = 'notes/周报 1.md'
  function reopen() {
    store.close()
    const original = path.sep
    try {
      Object.defineProperty(path, 'sep', { value: '\\' })
      store = createStore(path.join(dir, 'app.db'))
    } finally {
      Object.defineProperty(path, 'sep', { value: original })
    }
  }
  reopen()
  workspace.write(current, '原文')
  startTask('task-1')
  store.append('task-1', {
    kind: 'tool',
    name: 'write_file',
    input: { path: old, content: '原文' },
    output: { written: old },
  })
  store.append('chief', { kind: 'file-edit', path: old, content: '草稿' })
  expect(paths()).toEqual([current])
  expect(libraryVersions(store, 'chief', current).map((version) => version.content)).toEqual(['原文', '草稿'])
  startTask('task-2')
  editWith('task-2', current, '草稿', '定稿')
  save(current, '发布', null)
  reopen()
  expect(paths()).toEqual([current])
  for (const file of [current, old]) {
    expect(libraryVersions(store, 'chief', file).map((version) => version.content)).toEqual([
      '原文',
      '草稿',
      '定稿',
      '发布',
    ])
  }
  expect(store.range('chief', 1, 1)[0]).toMatchObject({ path: old })
})

it.skipIf(process.platform === 'win32')('keeps a literal POSIX backslash distinct from a folder separator', () => {
  writeWith('task-1', 'notes\\file.md', '名字')
  writeWith('task-2', 'notes/file.md', '目录')
  expect(paths()).toHaveLength(2)
  expect(libraryVersions(store, 'chief', 'notes/file.md').map((version) => version.content)).toEqual(['目录'])
})
