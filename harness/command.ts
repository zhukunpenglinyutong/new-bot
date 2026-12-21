import { commandShell } from './commandShell'
import { IS_WINDOWS, spawnTaskProcess } from './processTree'
import { loginShellPath } from './loginShellEnv'
import { clip } from './textWindow'

const ENV_NAMES = ['PATH', 'HOME', 'LANG', 'TMPDIR', 'USER']
// Windows programs fail to start or find their own files without these
const WINDOWS_ENV_NAMES = [
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'PATHEXT',
  'USERPROFILE',
  'USERNAME',
  'TEMP',
  'TMP',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMDATA',
]

/** Runs a shell command in `cwd` and returns what it printed, stdout and stderr interleaved as a terminal shows them; a non-zero exit or running past `timeoutMs` throws. On Windows it runs bash when Git for Windows is installed, cmd.exe otherwise. */
export async function runCommand(
  command: string,
  cwd: string,
  maxChars: number,
  timeoutMs: number,
  abortSignal?: AbortSignal,
  shell = commandShell(),
): Promise<string> {
  const shellPath = await loginShellPath()
  abortSignal?.throwIfAborted()
  const timeout = AbortSignal.timeout(timeoutMs)
  const signal = abortSignal ? AbortSignal.any([abortSignal, timeout]) : timeout
  const env = { ...commandEnv(), ...(shellPath ? { PATH: shellPath } : {}) }
  const { child, closed } = spawnTaskProcess(shell.file, shell.args(command), cwd, env, signal)
  child.stdin.on('error', () => {}).end() // the command may exit before reading stdin
  let output = ''
  const collect = (chunk: string) => {
    if (output.length <= maxChars) output += chunk
  }
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', collect)
  const { code } = await closed
  const text =
    output.length > maxChars ? `${clip(output, maxChars)}\n…（输出超过 ${maxChars} 字，后面的没有保留）` : output
  if (code === 0 && !signal.aborted) {
    return text || '（命令执行成功，没有输出）'
  }
  const reason =
    timeout.aborted && signal.reason === timeout.reason
      ? `命令运行超过 ${timeoutMs / 1000} 秒仍未结束，已中止：可能在等输入、等网络，或者它启动的程序没有退出`
      : code === null || signal.aborted
        ? '命令被中止'
        : `命令失败，退出码 ${code}`
  throw new Error(text ? `${reason}：\n${text}` : reason)
}

/** Only what programs need to run: keys and tokens in the app's environment (GITHUB_TOKEN…) stay out of the command's reach. */
function commandEnv(): Record<string, string> {
  const names = IS_WINDOWS ? [...ENV_NAMES, ...WINDOWS_ENV_NAMES] : ENV_NAMES
  return Object.fromEntries(
    names.flatMap((name) => {
      const value = process.env[name]
      return value === undefined ? [] : [[name, value]]
    }),
  )
}
