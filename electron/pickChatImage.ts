import fs from 'node:fs'
import path from 'node:path'
import { type BrowserWindow, dialog, type OpenDialogOptions } from 'electron'
import { z } from 'zod'
import { type AttachmentFile, isAbsoluteImagePath, MODEL_IMAGE_EXTENSIONS } from '../shared/attachment'
import { BYTES_PER_MB } from '../shared/limits'
import { strings } from '../shared/strings'

const NATIVE_ROOT = process.platform === 'win32' ? /^[a-z]:[\\/]/i : /^\//
const ImagePath = z.string().max(4096).refine(isAbsoluteImagePath)

export async function pickChatImage(
  parent: BrowserWindow | null,
  hint: unknown,
  maxMegabytes: number,
): Promise<AttachmentFile | null> {
  const words = strings().main.chatImage
  const suggested = ImagePath.safeParse(hint)
  if (!suggested.success) throw new Error(words.invalid)
  const options: OpenDialogOptions = {
    title: words.title,
    buttonLabel: words.show,
    ...(NATIVE_ROOT.test(suggested.data) && { defaultPath: path.normalize(suggested.data) }),
    properties: ['openFile'],
    filters: [{ name: strings().chat.messages.image, extensions: [...MODEL_IMAGE_EXTENSIONS] }],
  }
  const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
  const [file] = result.filePaths
  if (result.canceled || !file) return null
  if (!NATIVE_ROOT.test(file) || !isAbsoluteImagePath(file)) throw new Error(words.invalid)
  const unreadable = () => {
    throw new Error(words.unreadable)
  }
  const stat = await fs.promises.lstat(file).catch(unreadable)
  if (!stat.isFile()) return unreadable()
  const image = await fs.openAsBlob(file).catch(unreadable)
  if (image.size > maxMegabytes * BYTES_PER_MB) throw new Error(words.tooLarge(maxMegabytes))
  return { name: path.basename(file), data: await image.bytes().catch(unreadable) }
}
