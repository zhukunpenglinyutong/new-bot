import { spawn } from 'node:child_process'
import path from 'node:path'
import { strings } from '../shared/strings'

export const IS_WINDOWS = process.platform === 'win32'
const GRACE_MS = 5000
export const STOP_TIMEOUT_MS = 8000

export class ProcessStopError extends Error {
  constructor(
    readonly exited: Promise<void>,
    cause?: unknown,
  ) {
    super(strings().harness.tasks.stopFailed, { cause })
  }
}

/** Own the process tree until the command exits and its output closes, even if the task stops first. */
export function spawnTaskProcess(
  file: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  const launch = IS_WINDOWS ? windowsJob(file, args) : { command: file, args, options: {} }
  const child = spawn(launch.command, launch.args, {
    cwd,
    env,
    stdio: 'pipe',
    detached: !IS_WINDOWS,
    windowsHide: true,
    ...launch.options,
  })
  const closed = new Promise<{ code: number | null; killedBy: NodeJS.Signals | null }>((resolve, reject) => {
    let force: NodeJS.Timeout | undefined
    let deadline: NodeJS.Timeout | undefined
    let pending: PromiseWithResolvers<void> | undefined
    let isGroupGone = IS_WINDOWS
    let denied: unknown

    function cleanup() {
      clearTimeout(force)
      clearTimeout(deadline)
      signal.removeEventListener('abort', stop)
    }

    function discardOutput() {
      child.stdin.destroy()
      child.stdout.destroy()
      child.stderr.destroy()
    }

    function unconfirmed() {
      if (pending) return
      cleanup()
      pending = Promise.withResolvers<void>()
      child.unref()
      discardOutput()
      if (!child.pid) pending.resolve()
      reject(new ProcessStopError(pending.promise, denied))
    }

    function signalGroup(kind: NodeJS.Signals | 0) {
      if (isGroupGone || !child.pid) return false
      try {
        process.kill(-child.pid, kind)
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ESRCH') {
          isGroupGone = true
          return false
        }
        // macOS can report EPERM while the last member of a terminated group is being reaped.
        denied = error
      }
      return true
    }

    function stop() {
      deadline ??= setTimeout(unconfirmed, STOP_TIMEOUT_MS)
      discardOutput()
      if (child.exitCode !== null || child.signalCode !== null) return
      if (IS_WINDOWS) child.kill()
      else if (signalGroup('SIGTERM')) force = setTimeout(() => signalGroup('SIGKILL'), GRACE_MS)
    }

    signal.addEventListener('abort', stop, { once: true })
    child.once('exit', () => {
      // A shell can exit on SIGTERM while the command it was waiting for is still saving its work.
      if (!signal.aborted && !pending && signalGroup('SIGKILL')) deadline = setTimeout(unconfirmed, STOP_TIMEOUT_MS)
    })
    child.on('error', (error) => {
      if (child.pid) {
        denied = error
        unconfirmed()
        return
      }
      cleanup()
      reject(error)
    })
    child.once('close', (code, killedBy) => {
      function verifyExit() {
        if (signalGroup(0)) {
          if (pending) setTimeout(verifyExit, 1000).unref()
          else setTimeout(verifyExit, 50)
          return
        }
        cleanup()
        pending?.resolve()
        resolve({ code, killedBy })
      }
      verifyExit()
    })
  })
  return { child, closed }
}

function windowsJob(file: string, args: string[]) {
  const verbatim = path.basename(file).toLowerCase() === 'cmd.exe'
  const folder = path
    .join(__dirname, '..', 'dist-electron')
    .replace(/\\app\.asar\\dist-electron$/, '\\app.asar.unpacked\\dist-electron')
  return {
    command: path.join(folder, 'windowsJob.exe'),
    args: [verbatim ? `"${file}"` : file, ...args],
    options: { argv0: 'windowsJob', windowsVerbatimArguments: verbatim },
  }
}
