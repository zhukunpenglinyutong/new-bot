// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { dialog } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEVICE_METHODS } from '../shared/devices'
import { BYTES_PER_MB } from '../shared/limits'
import { pickChatImage } from './pickChatImage'

vi.mock('electron', () => ({ dialog: { showOpenDialog: vi.fn() } }))

const FOREIGN_IMAGE =
  process.platform === 'win32' ? '/Users/me/图 1.png' : 'E:/project/-AI-/生图专用/generated-images/20261222-220234.png'

let directory: string
let hint: string
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-image-'))
  hint = path.join(directory, '-AI-', '生图专用', '图 1.png')
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
  fs.rmSync(directory, { recursive: true, force: true })
})

it('uses the reply only to suggest a location and returns the image the user actually selected', async () => {
  const file = path.join(directory, '确认过的图.WEBP')
  const data = new Uint8Array([82, 73, 70, 70, 0, 255])
  fs.writeFileSync(file, data)
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [file] })
  await expect(pickChatImage(null, hint.replaceAll('\\', '/'), 1)).resolves.toEqual({
    name: path.basename(file),
    data,
  })
  expect(dialog.showOpenDialog).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: hint }))
})

it('does not inspect the suggested file when the user cancels', async () => {
  const inspect = vi.spyOn(fs.promises, 'lstat')
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: true, filePaths: [hint] })
  await expect(pickChatImage(null, hint, 1)).resolves.toBeNull()
  expect(inspect).not.toHaveBeenCalled()
})

it('lets the user choose a local image without passing a foreign path to the picker', async () => {
  const local = path.join(directory, '图片.png')
  fs.writeFileSync(local, 'image')
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [local] })
  await expect(pickChatImage(null, FOREIGN_IMAGE, 1)).resolves.toMatchObject({ name: '图片.png' })
  expect(vi.mocked(dialog.showOpenDialog).mock.calls[0][0]).not.toHaveProperty('defaultPath')
})

it('refuses a foreign path returned by the picker', async () => {
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [FOREIGN_IMAGE] })
  await expect(pickChatImage(null, hint, 1)).rejects.toThrow(/本机/)
})

it.each([
  '\\\\host\\share\\a.png',
  '\\\\?\\C:\\a.png',
  'C:/data/CON.png',
  'C:/data/file:stream.png',
  'C:/data/../a.png',
  'relative.png',
  'https://example.org/picture.png',
  '//host/share/a.png',
  '/dev/fd/file.png',
  '/./dev/fd/file.png',
  '/home/../a.png',
  '/home/a\n.png',
  '/home/a.svg',
  null,
])('keeps unsafe hints like %s out of the system picker', async (file) => {
  await expect(pickChatImage(null, file, 1)).rejects.toThrow(/本机/)
  expect(dialog.showOpenDialog).not.toHaveBeenCalled()
})

it('refuses unsupported files even when returned by the system picker', async () => {
  const file = path.join(directory, 'script.svg')
  fs.writeFileSync(file, '<svg />')
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [file] })
  await expect(pickChatImage(null, hint, 1)).rejects.toThrow(/本机/)
})

it('rejects a directory with an image extension', async () => {
  fs.mkdirSync(hint, { recursive: true })
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [hint] })
  await expect(pickChatImage(null, hint, 1)).rejects.toThrow(/图片/)
})

it('does not follow a selected image link to a different file', async () => {
  const target = path.join(directory, 'private.txt')
  const link = path.join(directory, 'link.png')
  fs.writeFileSync(target, 'private')
  fs.symlinkSync(target, link)
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [link] })
  await expect(pickChatImage(null, hint, 1)).rejects.toThrow(/图片/)
})

it('enforces the attachment size limit on the chosen image', async () => {
  const file = path.join(directory, 'large.jpg')
  fs.writeFileSync(file, Buffer.alloc(BYTES_PER_MB + 1))
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [file] })
  await expect(pickChatImage(null, hint, 1)).rejects.toThrow(/1 MB/)
})

it('does not offer the desktop image picker to paired devices', () => {
  expect(DEVICE_METHODS).not.toContain('pickChatImage')
})
