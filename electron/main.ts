import path from 'node:path'
import { app, autoUpdater, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell, Tray } from 'electron'
import { scheduleRoutines } from '../harness/routines'
import { createStore, type Store } from '../harness/store'
import type { Workspace } from '../harness/workspace'
import type { HarnessEvent } from '../shared/bridge'
import { APP_ID, APP_NAME } from '../shared/appIdentity'
import { isPdf } from '../shared/attachment'
import { strings } from '../shared/strings'
import { DATABASE_FILE, installationDir, LIBRARY_DIR, moveOutOfApp } from './dataDir'
import { createBackups } from './backups'
import { createDataDirHandlers } from './dataDirHandlers'
import { createShutdown } from './shutdown'
import { createHandlers, type Handler } from './handlers'
import { configureProfile, loadPage, startup, warnIfPreviousRunning } from './startup'
import { offerPreviousCleanup } from './upgradePrompt'
import { createMobileAccess } from './mobileAccess'
import { lanAddresses } from './lanAddresses'
import { createLanAccess, type LanAccess } from './lanAccess'
import { imageResponse, miniAppResponse, pdfResponse } from './libraryResponses'

const DEV_URL = process.env.VITE_DEV_SERVER_URL
const ATTACHMENT_SCHEME = 'new-bot-attachment' // preload.ts builds the URLs
const MINI_APP_SCHEME = 'new-bot-app' // preload.ts builds the URLs
// set by scripts/dev.mjs, which starts Electron again when it exits with this code
const DEV_RESTART_CODE = process.env.NEW_BOT_DEV_RESTART_CODE
const APP_DIR = installationDir(app.getPath('exe'))

// the installed app holds the profile's localStorage lock while it runs; a dev app sharing it silently keeps localStorage in memory
configureProfile(Boolean(DEV_URL))
// a second copy in the same profile hands over to the running one; one with another profile needs lockHome, taken below
if (app.requestSingleInstanceLock()) void app.whenReady().then(start)
else void warnIfPreviousRunning().finally(() => app.exit(0))

let win: BrowserWindow | null = null
let tray: Tray | null = null // an unreferenced Tray is garbage-collected and its icon disappears
let lan: LanAccess | null = null // set once the handlers it serves to devices exist
let isQuitting = false
let releaseHome: (() => void) | null = null

const emit = (event: HarnessEvent) => {
  win?.webContents.send('app:event', event)
  lan?.broadcast(event)
}

function restart() {
  // free the home now: the copy this one relaunches takes it as soon as this process ends
  releaseHome?.()
  // app.relaunch() would outlive the dev server that scripts/dev.mjs stops when Electron exits
  if (DEV_RESTART_CODE) return app.exit(Number(DEV_RESTART_CODE))
  app.relaunch()
  app.exit(0)
}

function registerIpc(home: string, dataDir: string, store: Store, previousLibrary?: string) {
  const onLanguageChange = () => {
    buildMenu(dataDir)
    tray?.setContextMenu(trayMenu())
  }
  const core = createHandlers({ home, dataDir, previousLibrary, store, emit, window: () => win, onLanguageChange })
  const access = createLanAccess({
    home,
    handlers: core.handlers,
    store,
    workspace: core.workspace,
    limits: core.limits,
    emit,
    devUrl: DEV_URL,
  })
  const mobile = createMobileAccess({
    home,
    port: 4318,
    session: core.harness.mobile,
    recipient: core.mobileRecipient,
    host: () => lanAddresses().find((address) => /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(address)),
    bots: () => store.sidebar()?.bots.map(({ id, name }) => ({ id, name })) ?? [],
    changed: (view) => win?.webContents.send('mobile:changed', view),
  })
  const shutdown = createShutdown({
    closeAccess: () => {
      mobile.close()
      access.close()
    },
    stopTasks: core.harness.stopAllTasks,
    restart,
  })
  const data = { home, dataDir, appDir: APP_DIR, store, window: () => win, changeData: shutdown.changeData }
  const backups = createBackups({ ...data, emit })
  backups.start()
  const handlers: Record<string, Handler> = {
    ...core.handlers,
    ...access.handlers,
    ...(process.platform === 'darwin'
      ? {
          mobileRead: mobile.view,
          mobileEnable: mobile.setEnabled,
          mobileInvite: mobile.invite,
          mobileCancel: mobile.cancel,
          mobileAnswer: mobile.answer,
          mobileRevoke: mobile.revoke,
        }
      : {}),
    ...createDataDirHandlers(data),
    ...backups.handlers,
  }
  for (const [name, handle] of Object.entries(handlers))
    ipcMain.handle(`app:${name}`, (_e, ...args: unknown[]) => handle(...args))
  serveAttachments(core.workspace)
  serveMiniApps(store, core.workspace)
  scheduleRoutines(store, emit, core.harness.startRoutine)
  lan = access
  app.on('will-quit', shutdown.onQuit)
  void access.start()
}

function serveAttachments(workspace: Workspace) {
  protocol.handle(ATTACHMENT_SCHEME, (request) => {
    const file = new URL(request.url).pathname.slice(1)
    return isPdf(file) ? pdfResponse(workspace, file) : imageResponse(workspace, file)
  })
}

// new-bot-app://page/<botId>/<miniAppId>/<version>
function serveMiniApps(store: Store, workspace: Workspace) {
  protocol.handle(MINI_APP_SCHEME, (request) =>
    miniAppResponse(store, workspace, new URL(request.url).pathname.slice(1)),
  )
}

function moveDataOutOfApp(home: string, dataDir: string) {
  let target: string | null
  try {
    target = moveOutOfApp(home, dataDir, APP_DIR)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    dialog.showErrorBox(strings().main.dataInApp.title, strings().main.dataInApp.detail(dataDir, reason))
    return false
  }
  if (target === null) return false
  const { title, detail } = strings().main.dataLeftApp
  dialog.showMessageBoxSync({ type: 'info', message: title, detail: detail(dataDir, target) })
  return true
}

function buildMenu(dataDir: string) {
  if (process.platform !== 'darwin') return Menu.setApplicationMenu(null)
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        role: 'appMenu',
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { label: strings().main.menu.settings, click: () => emit({ kind: 'open-settings' }) },
          {
            label: strings().main.menu.openLibrary,
            click: () => shell.openPath(path.join(dataDir, LIBRARY_DIR)),
          },
          { label: strings().main.menu.openDataDir, click: () => shell.openPath(dataDir) },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' },
    ]),
  )
}

// a name ending in Template makes macOS tint it for a light or dark menu bar; electron-builder.yml packs build/tray*
function createTray() {
  tray = new Tray(path.join(__dirname, '../build', process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png'))
  tray.setToolTip(APP_NAME)
  tray.setContextMenu(trayMenu())
  tray.on('click', showWindow)
}

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: strings().main.menu.openApp, click: showWindow },
    { type: 'separator' },
    { label: strings().main.menu.quit, click: () => app.quit() },
  ])
}

function showWindow() {
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

const openOutside = (url: string) => {
  if (/^https?:\/\//.test(url)) void shell.openExternal(url)
}

// Chromium's PDF viewer opens the document stream in a child frame on its own extension origin.
const PDF_VIEWER = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/'

function isPdfNavigation({ url, frame, initiator }: Electron.WebContentsWillFrameNavigateEventParams) {
  if (!initiator || initiator !== frame?.parent) return false
  if (initiator === win?.webContents.mainFrame)
    return url.startsWith(`${ATTACHMENT_SCHEME}://library/`) && isPdf(new URL(url).pathname)
  return initiator.url === `${PDF_VIEWER}index.html` && url.startsWith(PDF_VIEWER)
}

function createWindow(hasMigrated = false) {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 16, y: 23 }, // y centres the buttons in the 60px top bar; the system default (y 11) sits too high
    backgroundColor: '#fafafa',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  win.once('ready-to-show', () => win?.show())
  // closing only hides the window: bots keep replying and running routines until the user quits from the menu or tray
  win.on('close', (e) => {
    if (isQuitting || !win) return
    e.preventDefault()
    if (!win.isFullScreen()) return win.hide()
    // hiding a full-screen window on macOS leaves a black space behind
    win.once('leave-full-screen', () => win?.hide())
    win.setFullScreen(false)
  })
  win.on('closed', () => (win = null))
  // links in bot replies open in the browser, never inside the app window
  win.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url)
    return { action: 'deny' }
  })
  // a mini app's page stays its own: a link in it opens in the browser instead of replacing it. Any other frame (a
  // library page previewed from srcdoc) just stays put: its script could otherwise open the browser unasked, again and again
  win.webContents.on('will-frame-navigate', (e) => {
    if (e.isMainFrame || e.url.startsWith(`${MINI_APP_SCHEME}:`) || isPdfNavigation(e)) return
    e.preventDefault()
    if (e.frame?.url.startsWith(`${MINI_APP_SCHEME}:`)) openOutside(e.url)
  })
  win.webContents.on('will-navigate', (e, url) => {
    // Vite's full reload is a navigation to the dev server itself; blocking it would open the app in a browser tab
    if (DEV_URL && new URL(url).origin === new URL(DEV_URL).origin) return
    e.preventDefault()
    openOutside(url)
  })
  void loadPage(win, hasMigrated ? 'migrated' : '')
  return win
}

protocol.registerSchemesAsPrivileged([
  { scheme: ATTACHMENT_SCHEME, privileges: { standard: true, secure: true } },
  { scheme: MINI_APP_SCHEME, privileges: { standard: true, secure: true } },
])

async function start() {
  app.setAppUserModelId(APP_ID)
  const ready = await startup()
  if (!ready) return app.exit(0)
  const { home, dataDir, previousLibrary, hasMigrated } = ready
  releaseHome = ready.release
  app.on('quit', releaseHome)
  try {
    if (moveDataOutOfApp(home, dataDir)) return restart()
    const store = createStore(path.join(dataDir, DATABASE_FILE))
    // Only frames inside the window can request permissions, including sandboxed mini apps.
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback, details) =>
      callback(details.isMainFrame),
    )
    session.defaultSession.setPermissionCheckHandler((_contents, _permission, _origin, details) => details.isMainFrame)
    registerIpc(home, dataDir, store, previousLibrary)
  } catch (error) {
    // nothing is opened on an unreadable database: an empty start would look like lost data
    dialog.showErrorBox(strings().main.cannotOpenData, error instanceof Error ? error.message : String(error))
    releaseHome()
    return app.exit(1)
  }
  buildMenu(dataDir)
  const window = createWindow(hasMigrated)
  window.once('show', () => void offerPreviousCleanup(window, home))
  createTray()
  app.on('activate', showWindow)
  app.on('second-instance', showWindow)
}

app.on('before-quit', () => {
  isQuitting = true
})
// quitAndInstall closes the windows before before-quit comes: hiding the window instead would call off the update
autoUpdater.on('before-quit-for-update', () => {
  isQuitting = true
})
// without a listener Electron quits once the window is gone; only quitting from the menu or tray ends the app
app.on('window-all-closed', () => {})
