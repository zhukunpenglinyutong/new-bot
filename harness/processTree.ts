import { spawn } from 'node:child_process'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export const IS_WINDOWS = process.platform === 'win32'
const GRACE_MS = 5000
const STOP_TIMEOUT_MS = 8000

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
    let denied: Error | undefined
    let force: NodeJS.Timeout | undefined
    let deadline: NodeJS.Timeout | undefined
    function cleanup() {
      clearTimeout(force)
      clearTimeout(deadline)
      signal.removeEventListener('abort', stop)
    }
    function fail(error: unknown) {
      cleanup()
      child.unref()
      child.stdin.destroy()
      child.stdout.destroy()
      child.stderr.destroy()
      reject(error)
    }
    function killGroup(kind: NodeJS.Signals) {
      if (child.pid === undefined) return
      try {
        process.kill(-child.pid, kind)
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return
        if (error instanceof Error && 'code' in error && error.code === 'EPERM') denied = error
        else fail(error)
      }
    }
    function stop() {
      deadline = setTimeout(() => fail(new Error('无法确认命令已停止，请检查仍在运行的进程')), STOP_TIMEOUT_MS)
      child.stdin.destroy()
      child.stdout.destroy()
      child.stderr.destroy()
      if (child.exitCode !== null || child.signalCode !== null) return
      if (IS_WINDOWS) child.kill()
      else {
        force = setTimeout(() => killGroup('SIGKILL'), GRACE_MS)
        killGroup('SIGTERM')
      }
    }
    signal.addEventListener('abort', stop, { once: true })
    if (!IS_WINDOWS)
      child.once('exit', () => {
        clearTimeout(force)
        killGroup('SIGKILL')
      })
    child.on('error', fail)
    child.once('close', (code, killedBy) => {
      cleanup()
      if (denied && child.pid) resolve(verifyExit(child.pid, denied).then(() => ({ code, killedBy })))
      else resolve({ code, killedBy })
    })
  })
  return { child, closed }
}

// macOS can report EPERM while the last member of a terminated group is being reaped.
async function verifyExit(pid: number, denied: Error) {
  await delay(50)
  try {
    process.kill(-pid, 0)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return
  }
  throw denied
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
