// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BrowserWindow, dialog } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { findPreviousInstallation } from './previousInstallation'
import { offerPreviousCleanup } from './upgradePrompt'
import { retireHome } from './upgradeRecord'

vi.mock('electron', () => ({
  BrowserWindow: vi.fn(
    class {
      isDestroyed = vi.fn(() => false)
    },
  ),
  dialog: { showMessageBox: vi.fn(), showErrorBox: vi.fn() },
}))
vi.mock('./previousInstallation', () => ({ findPreviousInstallation: vi.fn() }))

const installation = { path: '/Applications/Nengyong Bot.app', trash: vi.fn() }
let root: string
let home: string
let previous: string
let window: BrowserWindow
const offer = () => offerPreviousCleanup(window, home)

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanup-'))
  vi.spyOn(os, 'homedir').mockReturnValue(root)
  vi.stubEnv('NEW_BOT_HOME', undefined)
  vi.stubEnv('NENGYONGBOT_HOME', undefined)
  home = path.join(root, '.new-bot')
  previous = path.join(root, '.nengyongbot')
  fs.mkdirSync(home)
  retireHome(previous)
  window = new BrowserWindow()
  vi.mocked(findPreviousInstallation).mockResolvedValue(installation)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
  fs.rmSync(root, { recursive: true, force: true })
})

it('shows the exact old app and Dock instructions once, with keeping it as the default', async () => {
  vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({ response: 0, checkboxChecked: false })
  await offer()
  await offer()
  expect(dialog.showMessageBox).toHaveBeenCalledOnce()
  expect(dialog.showMessageBox).toHaveBeenCalledWith(
    window,
    expect.objectContaining({
      defaultId: 0,
      cancelId: 0,
      detail: expect.stringContaining(installation.path),
    }),
  )
  expect(dialog.showMessageBox).toHaveBeenCalledWith(
    window,
    expect.objectContaining({ detail: expect.stringContaining('Dock') }),
  )
  expect(installation.trash).not.toHaveBeenCalled()
})

it('only moves the verified bundle when explicitly requested', async () => {
  vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({ response: 1, checkboxChecked: false })
  await offer()
  expect(installation.trash).toHaveBeenCalledOnce()
  expect(fs.statSync(previous).isFile()).toBe(true)
  expect(dialog.showErrorBox).not.toHaveBeenCalled()
})

it('explains a failed move without preventing startup or suppressing a retry', async () => {
  installation.trash.mockRejectedValueOnce(new Error('changed'))
  vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({ response: 1, checkboxChecked: false })
  await offer()
  expect(dialog.showErrorBox).toHaveBeenCalledOnce()
  vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({ response: 0, checkboxChecked: false })
  await offer()
  expect(dialog.showMessageBox).toHaveBeenCalledTimes(2)
})

it('does not offer cleanup in a custom home, a conflict, or when the bundle cannot be verified', async () => {
  vi.stubEnv('NEW_BOT_HOME', home)
  await offer()
  vi.stubEnv('NEW_BOT_HOME', undefined)
  vi.mocked(findPreviousInstallation).mockResolvedValueOnce(null)
  await offer()
  fs.unlinkSync(previous)
  fs.mkdirSync(previous)
  await offer()
  expect(findPreviousInstallation).toHaveBeenCalledOnce()
  expect(dialog.showMessageBox).not.toHaveBeenCalled()
})

it('never initiates a move if the window closes before the response', async () => {
  vi.mocked(dialog.showMessageBox).mockImplementationOnce(async () => {
    vi.mocked(window.isDestroyed).mockReturnValue(true)
    return { response: 1, checkboxChecked: false }
  })
  await offer()
  expect(installation.trash).not.toHaveBeenCalled()
})
