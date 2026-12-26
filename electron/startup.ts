import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, dialog } from 'electron'
import { APP_NAME, APP_SLUG } from '../shared/appIdentity'
import { currentLanguage, setLanguage } from '../shared/language'
import { strings } from '../shared/strings'
import { savedLanguage } from './language'
import { homePaths, prepareHome } from './prepareHome'
import { runningPreviousName } from './previousInstallation'

const LEGACY_PROFILE = 'nengyong-bot'
const PROGRESS_DELAY_MS = 400

export function configureProfile(isDev: boolean) {
  // Electron 45 selects the macOS/Linux encryption identity from the app name before ready.
  app.setName(LEGACY_PROFILE)
  if (app.commandLine.hasSwitch('user-data-dir')) return
  const suffix = isDev ? '-dev' : ''
  const previous = path.join(app.getPath('appData'), LEGACY_PROFILE + suffix)
  const profile = fs.existsSync(previous) ? previous : path.join(app.getPath('appData'), APP_SLUG + suffix)
  fs.mkdirSync(profile, { recursive: true })
  app.setPath('userData', profile)
  app.setPath('sessionData', profile)
}

// A second instance may never reach ready. Only showErrorBox works this early.
export async function warnIfPreviousRunning() {
  const name = await runningPreviousName()
  if (!name) return
  startupLanguage()
  const words = strings().main.migration
  dialog.showErrorBox(words.stillRunning(name), words.quitPrevious(name))
}

function startupLanguage() {
  const paths = homePaths()
  const locale = app.getPreferredSystemLanguages()[0] ?? Intl.DateTimeFormat().resolvedOptions().locale
  const source = paths.previous && !fs.existsSync(paths.home) ? paths.previous : paths.home
  setLanguage(savedLanguage(source, locale))
  return { paths, locale }
}

export async function startup() {
  app.setName(APP_NAME)
  const { paths, locale } = startupLanguage()
  for (;;) {
    const words = strings().main.migration
    let progress: BrowserWindow | undefined
    let timer: NodeJS.Timeout | undefined
    const stop = () => {
      clearTimeout(timer)
      progress?.destroy()
    }
    try {
      const ready = await prepareHome(paths, {
        choose(home, previous) {
          const choice = dialog.showMessageBoxSync({
            type: 'question',
            message: words.title,
            detail: words.conflict(home, previous),
            buttons: [words.current, words.previous, words.quit],
            defaultId: 2,
            cancelId: 2,
          })
          if (choice === 0) return 'current'
          if (choice === 1) return 'previous'
          return 'cancel'
        },
        onMigration() {
          timer = setTimeout(() => {
            progress = showProgress()
          }, PROGRESS_DELAY_MS)
        },
      })
      stop()
      if (!ready) return null
      setLanguage(savedLanguage(ready.home, locale))
      return { ...ready, hasMigrated: timer !== undefined }
    } catch (error) {
      stop()
      const choice = dialog.showMessageBoxSync({
        type: 'error',
        message: strings().main.cannotOpenData,
        detail: error instanceof Error ? error.message : String(error),
        buttons: [words.retry, words.quit],
        defaultId: 0,
        cancelId: 1,
      })
      if (choice !== 0) return null
    }
  }
}

function showProgress() {
  const progress = new BrowserWindow({
    width: 440,
    height: 250,
    show: false,
    resizable: false,
    closable: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  progress.once('ready-to-show', () => progress.show())
  void loadPage(progress, 'migration-' + currentLanguage()).catch((error) => {
    if (!progress.isDestroyed()) console.error(error)
  })
  return progress
}

export function loadPage(window: BrowserWindow, hash = '') {
  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (!devUrl) return window.loadFile(path.join(__dirname, '../dist/index.html'), { hash })
  const url = new URL(devUrl)
  url.hash = hash
  return window.loadURL(url.href)
}
