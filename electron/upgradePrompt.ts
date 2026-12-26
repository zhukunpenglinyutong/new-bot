import fs from 'node:fs'
import path from 'node:path'
import { type BrowserWindow, dialog } from 'electron'
import { LEGACY_NAME } from '../shared/appIdentity'
import { strings } from '../shared/strings'
import { homePaths } from './prepareHome'
import { findPreviousInstallation } from './previousInstallation'
import { exists, isRetiredHome } from './upgradeRecord'

export async function offerPreviousCleanup(window: BrowserWindow, home: string) {
  const paths = homePaths()
  const kept = path.join(home, 'keep-previous-app')
  try {
    if (!paths.previous || paths.home !== home || exists(kept)) return
    const retired = isRetiredHome(paths.previous)
    if (!retired && exists(paths.previous)) return
    const previous = await findPreviousInstallation()
    if (!previous || window.isDestroyed() || (previous.name === LEGACY_NAME && !retired)) return
    const words = strings().main.migration
    const { response } = await dialog.showMessageBox(window, {
      type: 'question',
      message: words.cleanup(previous.name),
      detail: words.cleanupDetail(previous.path),
      buttons: [words.keep, words.trash],
      defaultId: 0,
      cancelId: 0,
    })
    if (window.isDestroyed()) return
    if (response === 0) fs.writeFileSync(kept, '', { flag: 'wx' })
    if (response !== 1) return
    try {
      await previous.trash()
    } catch {
      dialog.showErrorBox(words.cleanupFailed, words.cleanupHelp)
    }
  } catch (error) {
    // An optional check for the old application must not interrupt a successful data upgrade.
    console.error(error)
  }
}
