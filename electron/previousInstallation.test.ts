// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { app, shell } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { findPreviousInstallation, runningPreviousName } from './previousInstallation'

const run = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', async () => {
  const { promisify } = await import('node:util')
  return { execFile: Object.assign(vi.fn(), { [promisify.custom]: run }) }
})
vi.mock('electron', () => ({
  app: { isPackaged: true, getPath: vi.fn() },
  shell: { trashItem: vi.fn() },
}))

let root: string
let current: string
let previous: string
let running: string
let previousSigner: string
let currentSigner: string
let verified: boolean
const executable = (bundle: string, name: string) => path.join(bundle, 'Contents', 'MacOS', name)

function bundleAt(bundle: string, name: string) {
  const file = executable(bundle, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '')
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'previous-install-')))
  current = path.join(root, 'Applications', 'NewBot.app')
  previous = path.join(root, 'Applications', 'Nengyong Bot.app')
  bundleAt(current, 'NewBot')
  bundleAt(previous, 'Nengyong Bot')
  vi.spyOn(os, 'platform').mockReturnValue('darwin')
  vi.spyOn(os, 'homedir').mockReturnValue(root)
  vi.mocked(app.getPath).mockReturnValue(executable(current, 'NewBot'))
  running = ''
  previousSigner = 'TeamIdentifier=A123456789'
  currentSigner = previousSigner
  verified = true
  run.mockImplementation(async (file: string, args: string[]) => {
    if (file === '/bin/ps') return { stdout: running }
    if (file !== '/usr/bin/codesign') throw new Error(file)
    if (args.includes('--display')) return { stderr: args.includes(previous) ? previousSigner : currentSigner }
    if (!verified) throw Object.assign(new Error('invalid bundle'), { code: 1 })
    return {}
  })
})

afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
  fs.rmSync(root, { recursive: true, force: true })
})

it('offers only the verified old app next to this installation and waits for confirmation', async () => {
  const offer = await findPreviousInstallation()
  expect(offer?.path).toBe(previous)
  expect(shell.trashItem).not.toHaveBeenCalled()
  expect(run).toHaveBeenCalledWith(
    '/usr/bin/codesign',
    expect.arrayContaining([
      '--verify',
      '--strict',
      '--deep',
      previous,
      expect.stringMatching(/identifier "com\.nengyongbot\.app".*info\[CFBundleExecutable\] = "Nengyong Bot"/),
    ]),
    expect.anything(),
  )
  await offer?.trash()
  expect(shell.trashItem).toHaveBeenCalledExactlyOnceWith(previous)
})

it('supports a pair of local ad hoc builds', async () => {
  previousSigner = 'Signature=adhoc\nTeamIdentifier=not set'
  currentSigner = previousSigner
  expect((await findPreviousInstallation())?.path).toBe(previous)
})

it('checks the spaced bundle name and executable when upgrading from New Bot', async () => {
  previous = path.join(root, 'Applications', 'New Bot.app')
  bundleAt(previous, 'New Bot')
  const offer = await findPreviousInstallation()
  expect(offer?.path).toBe(previous)
  expect(run).toHaveBeenCalledWith(
    '/usr/bin/codesign',
    expect.arrayContaining([
      previous,
      expect.stringMatching(/info\[CFBundleExecutable\] = "New Bot".*info\[CFBundleName\] = "New Bot"/),
    ]),
    expect.anything(),
  )
  running = executable(previous, 'New Bot')
  await expect(offer?.trash()).rejects.toThrow()
  expect(shell.trashItem).not.toHaveBeenCalled()
})

it('does not offer an app signed by a different team', async () => {
  previousSigner = 'TeamIdentifier=B123456789'
  expect(await findPreviousInstallation()).toBeNull()
})

it('leaves a bundle with an invalid seal or user files alone', async () => {
  verified = false
  expect(await findPreviousInstallation()).toBeNull()
})

it('ignores an app on a mounted disk or in Downloads', async () => {
  vi.mocked(app.getPath).mockReturnValue(executable(path.join(root, 'Downloads', 'NewBot.app'), 'NewBot'))
  expect(await findPreviousInstallation()).toBeNull()
  expect(run).not.toHaveBeenCalled()
})

it('ignores another copy that retained the former bundle name', async () => {
  vi.mocked(app.getPath).mockReturnValue(executable(previous, 'NewBot'))
  expect(await findPreviousInstallation()).toBeNull()
})

it('never follows an application symlink', async () => {
  fs.renameSync(previous, previous + '.real')
  fs.symlinkSync(previous + '.real', previous, 'junction')
  expect(await findPreviousInstallation()).toBeNull()
})

it('never follows a symlink to another executable', async () => {
  const dir = path.join(previous, 'Contents', 'MacOS')
  fs.renameSync(dir, dir + '.real')
  fs.symlinkSync(dir + '.real', dir, 'junction')
  expect(await findPreviousInstallation()).toBeNull()
})

it('rejects a different app placed at the same path after the prompt opened', async () => {
  const offer = await findPreviousInstallation()
  fs.renameSync(previous, previous + '.real')
  bundleAt(previous, 'Nengyong Bot')
  await expect(offer?.trash()).rejects.toThrow()
  expect(shell.trashItem).not.toHaveBeenCalled()
})

it('checks the seal again at confirmation', async () => {
  const offer = await findPreviousInstallation()
  verified = false
  await expect(offer?.trash()).rejects.toThrow()
  expect(shell.trashItem).not.toHaveBeenCalled()
})

it('leaves the previous app in place if it is running at confirmation', async () => {
  const offer = await findPreviousInstallation()
  running = executable(previous, 'Nengyong Bot')
  await expect(offer?.trash()).rejects.toThrow()
  expect(shell.trashItem).not.toHaveBeenCalled()
})

it('detects only the full path of the old main executable', async () => {
  running = [executable(previous, 'NewBot'), executable(previous, 'Nengyong Bot Helper'), 'Nengyong Bot'].join('\n')
  expect(await runningPreviousName()).toBeUndefined()
  running += '\n/Applications/Nengyong Bot.app/Contents/MacOS/Nengyong Bot'
  expect(await runningPreviousName()).toBe('Nengyong Bot')
  running = '/Applications/New Bot.app/Contents/MacOS/New Bot'
  expect(await runningPreviousName()).toBe('New Bot')
})

it('does not claim the previous app is running when a process check fails', async () => {
  run.mockRejectedValueOnce(new Error('unavailable'))
  expect(await runningPreviousName()).toBeUndefined()
})

it('skips process and installation checks off macOS', async () => {
  vi.spyOn(os, 'platform').mockReturnValue('linux')
  expect(await runningPreviousName()).toBeUndefined()
  expect(await findPreviousInstallation()).toBeNull()
  expect(run).not.toHaveBeenCalled()
})

it.runIf(process.platform === 'darwin')(
  'checks the actual macOS seal before moving a bundle containing data',
  async () => {
    const { execFile } = await vi.importActual<typeof import('node:child_process')>('node:child_process')
    const execute = promisify(execFile)
    run.mockImplementation(execute)
    for (const bundle of [current, previous]) {
      const name = path.basename(bundle, '.app')
      fs.copyFileSync('/usr/bin/true', executable(bundle, name))
      fs.writeFileSync(
        path.join(bundle, 'Contents', 'Info.plist'),
        `<plist version="1.0"><dict>
      <key>CFBundleExecutable</key><string>${name}</string>
      <key>CFBundleName</key><string>${name}</string>
      <key>CFBundleIdentifier</key><string>com.nengyongbot.app</string>
      <key>CFBundlePackageType</key><string>APPL</string>
    </dict></plist>`,
      )
      await execute('/usr/bin/codesign', ['--force', '--sign', '-', bundle])
    }
    const offer = await findPreviousInstallation()
    expect(offer?.path).toBe(previous)
    fs.writeFileSync(path.join(previous, 'Contents', 'MacOS', 'nengyongbot.db'), 'work')
    await expect(offer?.trash()).rejects.toThrow()
    expect(shell.trashItem).not.toHaveBeenCalled()
  },
)
