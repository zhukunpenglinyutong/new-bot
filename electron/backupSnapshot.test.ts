// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { createStore, type Store } from '../harness/store'
import { BACKUP_KEEP_DAYS } from '../shared/backup'
import { newDataKey, PLAIN_CODEC, sealedCodec } from './backupCodec'
import {
  collectFiles,
  dayOf,
  restoreSnapshot,
  snapshotsOf,
  writeSnapshot,
  type BackupPlace,
  type HashCache,
} from './backupSnapshot'
import { createFolderStore } from './backupStore'
import { DATABASE_FILE, LIBRARY_DIR, SKILLS_DIR } from './dataDir'
import oldSnapshot from './fixtures/backup-beta.8.json'

const DAY_MS = 86_400_000
const AT = Date.parse('2026-12-01T09:00:00+08:00')
const nothing = () => {}
const COMPUTER = { id: 'pc-one', name: 'MacBook' }
const idOf = (at: number) => `${dayOf(at)}_${COMPUTER.id}`

let dataDir: string
let store: Store
let place: BackupPlace
let hashes: HashCache
beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-'))
  store = createStore(path.join(dataDir, DATABASE_FILE))
  store.append('chief', { kind: 'user', text: '你好' })
  fs.mkdirSync(path.join(dataDir, LIBRARY_DIR, 'notes'), { recursive: true })
  fs.writeFileSync(path.join(dataDir, LIBRARY_DIR, 'notes', '周报.md'), '# 周报')
  fs.mkdirSync(path.join(dataDir, SKILLS_DIR, 'chief', 'pdf'), { recursive: true })
  fs.writeFileSync(path.join(dataDir, SKILLS_DIR, 'chief', 'pdf', 'SKILL.md'), '# PDF')
  place = { store: createFolderStore(fs.mkdtempSync(path.join(os.tmpdir(), 'backups-'))), codec: PLAIN_CODEC }
  hashes = new Map()
})

const workDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'work-'))
const backUp = async (at: number, computer = COMPUTER) =>
  writeSnapshot(place, await collectFiles(store, dataDir, workDir(), hashes), at, computer, nothing)
const restored = async (day: string) => {
  const toDir = workDir()
  await restoreSnapshot(place, day, toDir, nothing)
  return toDir
}

it('lists and restores a sealed v1.0.0-beta.8 snapshot using its original data key', async () => {
  place = { store: place.store, codec: sealedCodec(Buffer.alloc(32, 7)) }
  await place.store.write(`snapshots/${idOf(AT)}`, Buffer.from(oldSnapshot.manifest, 'base64'))
  await place.store.write(`blobs/${oldSnapshot.blob}`, Buffer.from(oldSnapshot.content, 'base64'))
  expect(await snapshotsOf(place, COMPUTER.id)).toMatchObject([{ id: idOf(AT), at: AT, computer: null }])
  const toDir = await restored(idOf(AT))
  expect(fs.readdirSync(toDir)).toEqual(['app.db'])
  const restoredStore = createStore(path.join(toDir, DATABASE_FILE))
  expect(restoredStore.history('chief')).toMatchObject([{ text: 'Old chat' }])
  restoredStore.close()
})

it('keeps the v1 database name on the wire for older computers sharing this backup location', async () => {
  await backUp(AT)
  const sealed = await place.store.read(`snapshots/${idOf(AT)}`)
  if (!sealed) throw new Error('Missing manifest')
  expect(JSON.parse((await place.codec.open(sealed)).toString())).toMatchObject({
    version: 1,
    files: expect.arrayContaining([expect.objectContaining({ path: 'nengyongbot.db' })]),
  })
})

it('restores the database, the library and the skills as they were on the day', async () => {
  await backUp(AT)
  fs.writeFileSync(path.join(dataDir, LIBRARY_DIR, 'notes', '周报.md'), '# 改过的周报')
  const toDir = await restored(idOf(AT))
  expect(createStore(path.join(toDir, DATABASE_FILE)).history('chief')).toMatchObject([{ text: '你好' }])
  expect(fs.readFileSync(path.join(toDir, LIBRARY_DIR, 'notes', '周报.md'), 'utf8')).toBe('# 周报')
  expect(fs.readFileSync(path.join(toDir, SKILLS_DIR, 'chief', 'pdf', 'SKILL.md'), 'utf8')).toBe('# PDF')
})

it('stores a file that did not change between two days only once', async () => {
  await backUp(AT)
  const before = await place.store.list('blobs')
  store.append('chief', { kind: 'user', text: '第二天' })
  await backUp(AT + DAY_MS)
  const after = await place.store.list('blobs')
  // the library and the skill file are shared; only the database is new
  expect(after.length).toBe(before.length + 1)
})

it('backs up a same-size edit even when the original modification time is preserved', async () => {
  const note = path.join(dataDir, LIBRARY_DIR, 'notes', '周报.md')
  fs.writeFileSync(note, 'first')
  fs.utimesSync(note, AT / 1000, AT / 1000)
  await backUp(AT)
  fs.writeFileSync(note, 'later')
  fs.utimesSync(note, AT / 1000, AT / 1000)
  await backUp(AT + DAY_MS)
  const toDir = await restored(idOf(AT + DAY_MS))
  expect(fs.readFileSync(path.join(toDir, LIBRARY_DIR, 'notes', '周报.md'), 'utf8')).toBe('later')
})

it('keeps the last BACKUP_KEEP_DAYS days and the contents only older days needed go with them', async () => {
  for (let day = 0; day < BACKUP_KEEP_DAYS + 2; day += 1) {
    fs.writeFileSync(path.join(dataDir, LIBRARY_DIR, 'today.txt'), `day ${day}`)
    store.append('chief', { kind: 'user', text: `day ${day}` })
    await backUp(AT + day * DAY_MS)
  }
  const days = (await snapshotsOf(place, COMPUTER.id)).map((snapshot) => snapshot.id)
  expect(days).toHaveLength(BACKUP_KEEP_DAYS)
  expect(days[0]).toBe(idOf(AT + (BACKUP_KEEP_DAYS + 1) * DAY_MS))
  // per kept day: its database and its today.txt; the note and the skill are shared by all
  expect(await place.store.list('blobs')).toHaveLength(BACKUP_KEEP_DAYS * 2 + 2)
  const oldest = await restored(days[BACKUP_KEEP_DAYS - 1] ?? '')
  expect(fs.readFileSync(path.join(oldest, LIBRARY_DIR, 'today.txt'), 'utf8')).toBe('day 2')
})

it('replaces the backup of the same day instead of adding one', async () => {
  await backUp(AT)
  await backUp(AT + 60_000)
  expect(await snapshotsOf(place, COMPUTER.id)).toMatchObject([{ id: idOf(AT), at: AT + 60_000, computer: null }])
})

it('deletes only expired references, leaving unrelated files and another computer’s pending uploads intact', async () => {
  const pending = 'a'.repeat(64)
  await place.store.write('blobs/notes.txt', Buffer.from('unrelated'))
  await place.store.write(`blobs/${pending}`, Buffer.from('upload'))
  for (let day = 0; day <= BACKUP_KEEP_DAYS; day++) await backUp(AT + day * DAY_MS)
  expect(await place.store.list('blobs')).toEqual(expect.arrayContaining(['notes.txt', pending]))
  expect(await place.store.list('snapshots')).toHaveLength(BACKUP_KEEP_DAYS)
})

it.each(['expired', 'retained', 'missing', 'stale'] as const)(
  'preserves every snapshot and blob if cleanup cannot verify a manifest (%s)',
  async (problem) => {
    for (let day = 0; day < BACKUP_KEEP_DAYS; day++) await backUp(AT + day * DAY_MS)
    const next = AT + BACKUP_KEEP_DAYS * DAY_MS
    if (problem === 'expired' || problem === 'retained')
      await place.store.write(`snapshots/${idOf(problem === 'expired' ? AT : AT + DAY_MS)}`, Buffer.from('corrupt'))
    const { list, read } = place.store
    if (problem === 'missing')
      place.store.list = async (folder) => (await list(folder)).filter((name) => name !== idOf(next))
    if (problem === 'stale')
      place.store.read = (name) => read(name === `snapshots/${idOf(next)}` ? `snapshots/${idOf(AT)}` : name)
    store.append('chief', { kind: 'user', text: '今天' })
    await backUp(next)
    place.store.read = read
    expect(await list('snapshots')).toHaveLength(BACKUP_KEEP_DAYS + 1)
    const restoredStore = createStore(path.join(await restored(idOf(next)), DATABASE_FILE))
    expect(restoredStore.history('chief').at(-1)).toMatchObject({ text: '今天' })
    restoredStore.close()
  },
)

it('rejects an invalid path before replacing the day’s readable backup', async () => {
  await backUp(AT)
  const files = await collectFiles(store, dataDir, workDir(), hashes)
  files[0].path = 'library/invalid\\name.md'
  await expect(writeSnapshot(place, files, AT + 60_000, COMPUTER, nothing)).rejects.toThrow()
  expect(await snapshotsOf(place, COMPUTER.id)).toMatchObject([{ at: AT }])
})

it('keeps the previous backup when a file changes between scanning and uploading', async () => {
  await backUp(AT)
  const note = path.join(dataDir, LIBRARY_DIR, 'notes', '周报.md')
  fs.writeFileSync(note, 'first')
  const files = await collectFiles(store, dataDir, workDir(), hashes)
  fs.writeFileSync(note, 'later')
  await expect(writeSnapshot(place, files, AT + 60_000, COMPUTER, nothing)).rejects.toThrow('周报.md')
  expect(fs.readFileSync(path.join(await restored(idOf(AT)), LIBRARY_DIR, 'notes', '周报.md'), 'utf8')).toBe('# 周报')
  fs.writeFileSync(note, 'first')
  await backUp(AT + 120_000)
  expect(fs.readFileSync(path.join(await restored(idOf(AT)), LIBRARY_DIR, 'notes', '周报.md'), 'utf8')).toBe('first')
})

it('keeps the backups of another computer of the same day apart, and names that computer', async () => {
  await backUp(AT)
  await backUp(AT + 60_000, { id: 'pc-two', name: 'ThinkPad' })
  const snapshots = await snapshotsOf(place, COMPUTER.id)
  expect(snapshots.map((snapshot) => snapshot.computer)).toEqual(['ThinkPad', null])
})

it('seals what goes to the cloud: neither file names nor contents can be read there', async () => {
  const { dataKey } = await newDataKey('backup-password')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-'))
  place = { store: createFolderStore(root), codec: sealedCodec(dataKey) }
  await backUp(AT)
  const stored = fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.name}\n${fs.readFileSync(path.join(entry.parentPath, entry.name), 'latin1')}`)
  expect(stored.join('\n')).not.toContain('周报')
  expect(stored.join('\n')).not.toContain('SKILL')
  const toDir = await restored(idOf(AT))
  expect(fs.readFileSync(path.join(toDir, LIBRARY_DIR, 'notes', '周报.md'), 'utf8')).toBe('# 周报')
})

it('refuses a backup whose list of files would write outside the folder restored into', async () => {
  await backUp(AT)
  const manifest = {
    version: 1,
    at: AT,
    computer: COMPUTER,
    files: [{ path: '../../escape.txt', hash: 'a'.repeat(64), bytes: 1 }],
  }
  await place.store.write('snapshots/2026-12-02_pc-one', await PLAIN_CODEC.seal(Buffer.from(JSON.stringify(manifest))))
  await expect(restored('2026-12-02_pc-one')).rejects.toThrow('读不出来')
})

it('refuses to restore a file whose content no longer matches its hash', async () => {
  await backUp(AT)
  const damaged = path.join(workDir(), 'damaged')
  fs.writeFileSync(damaged, '')
  await PLAIN_CODEC.encode(fs.createReadStream(damaged), `${damaged}.gz`)
  for (const name of await place.store.list('blobs')) await place.store.upload(`blobs/${name}`, `${damaged}.gz`)
  await expect(restored(idOf(AT))).rejects.toThrow('已经损坏')
})

it('refuses a filename collision on the destination volume without overwriting the first restored file', async () => {
  const files = await collectFiles(store, dataDir, workDir(), hashes)
  const toDir = workDir()
  const names = path.join(toDir, LIBRARY_DIR)
  fs.mkdirSync(names)
  fs.writeFileSync(path.join(names, 'a.txt'), 'probe')
  const second = fs.existsSync(path.join(names, 'A.txt')) ? 'A.txt' : 'a.txt'
  fs.unlinkSync(path.join(names, 'a.txt'))
  files.push({ ...files[1], path: 'library/a.txt' }, { ...files[2], path: `library/${second}` })
  await writeSnapshot(place, files, AT, COMPUTER, nothing)
  await expect(restoreSnapshot(place, idOf(AT), toDir, nothing)).rejects.toThrow()
  expect(fs.readFileSync(path.join(names, 'a.txt'), 'utf8')).toBe('# 周报')
})
