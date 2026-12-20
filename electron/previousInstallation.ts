import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { app, shell } from 'electron'
import { APP_ID, APP_NAME, PREVIOUS_NAME } from '../shared/appIdentity'

const run = promisify(execFile)

export async function findPreviousInstallation() {
  if (os.platform() !== 'darwin' || !app.isPackaged) return null
  const exe = app.getPath('exe')
  const current = ['/Applications', path.join(os.homedir(), 'Applications')]
    .map((folder) => path.join(folder, APP_NAME + '.app'))
    .find((bundle) => exe === path.join(bundle, 'Contents', 'MacOS', APP_NAME))
  if (!current || fs.realpathSync(exe) !== exe) return null
  const previous = path.join(path.dirname(current), PREVIOUS_NAME + '.app')
  const identity = bundleIdentity(previous)
  if (!identity) return null

  const canTrash = async () => {
    if (bundleIdentity(previous) !== identity) return false
    if (!(await matchesInstallation(previous, current))) return false
    const processes = await executablePaths()
    return !processes.some((file) => file.startsWith(previous + path.sep)) && bundleIdentity(previous) === identity
  }

  if (!(await canTrash())) return null
  return {
    path: previous,
    async trash() {
      if (!(await canTrash())) throw new Error('Previous installation changed or in use')
      await shell.trashItem(previous)
    },
  }
}

export async function isPreviousRunning() {
  if (os.platform() !== 'darwin') return false
  try {
    const processes = await executablePaths()
    return processes.some((file) => file.endsWith(`/${PREVIOUS_NAME}.app/Contents/MacOS/${PREVIOUS_NAME}`))
  } catch {
    // A failed process query cannot identify the owner of Electron's single-instance lock.
    return false
  }
}

function bundleIdentity(bundle: string) {
  const stat = fs.lstatSync(bundle, { throwIfNoEntry: false, bigint: true })
  if (!stat?.isDirectory()) return null
  const exe = path.join(bundle, 'Contents', 'MacOS', PREVIOUS_NAME)
  if (!fs.lstatSync(exe, { throwIfNoEntry: false })?.isFile() || fs.realpathSync(exe) !== exe) return null
  return `${stat.dev}:${stat.ino}:${stat.ctimeNs}`
}

async function matchesInstallation(previous: string, current: string) {
  try {
    const [oldTeam, newTeam] = await Promise.all([signer(previous), signer(current)])
    if (!oldTeam || oldTeam !== newTeam) return false
    // Squirrel can install New Bot under the former filename. A strict seal also rejects user data added to the bundle.
    const requirement = [
      `identifier "${APP_ID}"`,
      `info[CFBundleExecutable] = "${PREVIOUS_NAME}"`,
      `info[CFBundleName] = "${PREVIOUS_NAME}"`,
    ]
    if (oldTeam !== 'adhoc') requirement.push('anchor apple generic', `certificate leaf[subject.OU] = "${oldTeam}"`)
    await run('/usr/bin/codesign', ['--verify', '--strict', '--deep', '-R=' + requirement.join(' and '), previous], {
      timeout: 15_000,
    })
    return true
  } catch (error) {
    if (error instanceof Error && 'code' in error && typeof error.code === 'number') return false
    throw error
  }
}

async function signer(bundle: string) {
  const { stderr } = await run('/usr/bin/codesign', ['--display', '--verbose=2', bundle], { timeout: 5_000 })
  if (/^Signature=adhoc$/m.test(stderr)) return 'adhoc'
  return /^TeamIdentifier=([A-Z0-9]+)$/m.exec(stderr)?.[1]
}

async function executablePaths() {
  const { stdout } = await run('/bin/ps', ['-axww', '-o', 'comm='], { timeout: 3_000 })
  return stdout.split('\n')
}
