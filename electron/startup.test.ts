// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { configureProfile, loadPage, startup, warnIfPreviousRunning } from './startup'
import { runningPreviousName } from './previousInstallation'
import { app, BrowserWindow, dialog } from 'electron'

vi.mock('electron', () => ({
  app: {
    setName: vi.fn(),
    commandLine: { hasSwitch: vi.fn(() => false) },
    getPath: vi.fn(),
    setPath: vi.fn(),
    getPreferredSystemLanguages: vi.fn(() => ['zh-CN']),
  },
  BrowserWindow: vi.fn(
    class {
      once = vi.fn()
      destroy = vi.fn()
      loadFile = vi.fn(async () => {})
      loadURL = vi.fn(async () => {})
    },
  ),
  dialog: { showMessageBoxSync: vi.fn(), showErrorBox: vi.fn() },
  safeStorage: {},
}))
vi.mock('./previousInstallation', () => ({ runningPreviousName: vi.fn() }))

let root: string
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'profiles-')))
  vi.stubEnv('NEW_BOT_HOME', undefined)
  vi.stubEnv('NENGYONGBOT_HOME', undefined)
  vi.stubEnv('VITE_DEV_SERVER_URL', undefined)
  vi.spyOn(os, 'homedir').mockReturnValue(root)
  vi.mocked(app.getPath).mockImplementation((name) => (name === 'appData' ? root : path.join(root, 'new-bot')))
})
afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  fs.rmSync(root, { recursive: true, force: true })
})

it.each(['Nengyong Bot', 'New Bot'] as const)(
  'identifies the running %s instance before trying again',
  async (name) => {
    vi.mocked(runningPreviousName).mockResolvedValueOnce(name)
    await warnIfPreviousRunning()
    expect(dialog.showErrorBox).toHaveBeenCalledWith(expect.stringContaining(name), expect.stringContaining('⌘Q'))
    expect(dialog.showMessageBoxSync).not.toHaveBeenCalled()
    expect(fs.readdirSync(root)).toEqual([])
  },
)

it('leaves an ordinary second launch to the running NewBot window', async () => {
  vi.mocked(runningPreviousName).mockResolvedValueOnce(undefined)
  await warnIfPreviousRunning()
  expect(dialog.showErrorBox).not.toHaveBeenCalled()
  expect(dialog.showMessageBoxSync).not.toHaveBeenCalled()
  expect(fs.readdirSync(root)).toEqual([])
})

it('can warn before ready even if macOS reports no preferred language', async () => {
  vi.mocked(app.getPreferredSystemLanguages).mockReturnValueOnce([])
  vi.mocked(runningPreviousName).mockResolvedValueOnce('Nengyong Bot')
  await warnIfPreviousRunning()
  expect(dialog.showErrorBox).toHaveBeenCalledOnce()
})

it.each(['nengyong-bot', 'new-bot'])('keeps the %s profile and its original encryption identity', async (name) => {
  const old = path.join(root, name)
  fs.mkdirSync(old)
  configureProfile(false)
  expect(app.setName).toHaveBeenCalledWith('nengyong-bot')
  expect(app.setPath).toHaveBeenCalledWith('userData', old)
  expect(app.setPath).toHaveBeenCalledWith('sessionData', old)
  const ready = await startup()
  expect(app.setName).toHaveBeenLastCalledWith('NewBot')
  expect(ready?.hasMigrated).toBe(false)
  ready?.release()
})

it('isolates development from the installed profile', () => {
  fs.mkdirSync(path.join(root, 'nengyong-bot'))
  configureProfile(true)
  expect(app.setPath).toHaveBeenCalledWith('userData', path.join(root, 'new-bot-dev'))
})

it('honors an explicit Electron user data directory', () => {
  vi.mocked(app.commandLine.hasSwitch).mockReturnValueOnce(true)
  configureProfile(false)
  expect(app.setPath).not.toHaveBeenCalled()
})

it('opens neither home if the person cancels a conflict', async () => {
  for (const name of ['.new-bot', '.nengyongbot']) {
    fs.mkdirSync(path.join(root, name))
    fs.writeFileSync(path.join(root, name, 'language.json'), '"zh"')
  }
  vi.mocked(dialog.showMessageBoxSync).mockReturnValueOnce(2)
  expect(await startup()).toBeNull()
  expect(dialog.showMessageBoxSync).toHaveBeenCalledOnce()
})

it('offers to retry without opening the app on a missing drive', async () => {
  fs.mkdirSync(path.join(root, '.new-bot'))
  fs.writeFileSync(path.join(root, '.new-bot', 'data-dir.txt'), path.join(root, 'offline'))
  vi.mocked(dialog.showMessageBoxSync).mockReturnValueOnce(0).mockReturnValueOnce(1)
  expect(await startup()).toBeNull()
  expect(dialog.showMessageBoxSync).toHaveBeenCalledTimes(2)
})

it('uses the same renderer for the progress window and the completion notice', async () => {
  const window = new BrowserWindow()
  await loadPage(window, 'migration-en')
  expect(window.loadFile).toHaveBeenCalledWith(expect.stringContaining('index.html'), { hash: 'migration-en' })
  vi.stubEnv('VITE_DEV_SERVER_URL', 'http://localhost:5199/')
  await loadPage(window, 'migrated')
  expect(window.loadURL).toHaveBeenCalledWith('http://localhost:5199/#migrated')
})
