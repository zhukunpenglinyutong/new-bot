import type { CliEvent, CodingAgentCli, Effort } from './codingAgentCli'
import { IS_WINDOWS, spawnTaskProcess } from './processTree'
import { cmdArgs, windowsCmd } from './commandShell'
import { loginShellEnv } from './loginShellEnv'
import { clip } from './textWindow'

const STDERR_TAIL_CHARS = 2000
const EXIT_DRAIN_MS = 3000 // output still open this long after it exits is held by something it left behind
// what cmd.exe passes through unchanged: options, ids, model names (opus[1m], …@20251101) and `key="value"` settings
const SHIM_SAFE_ARG = /^[\w.:="/@[\]-]+$/
// the user's environment as their terminal has it, less what only describes this app's own process
const NOT_PASSED_ON = new Set(['PWD', 'OLDPWD', 'SHLVL', '_', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT'])

export interface CodingAgentRun {
  agentId: string
  prompt: string
  cwd: string
  sessionId: string | null // continues that session of the agent; null starts a new one
  model?: string // the agent's own default without one
  effort?: Effort // the agent's own default without one
  timeoutMs: number
  maxChars: number
  abortSignal?: AbortSignal
  onEvent: (event: CliEvent) => void // what it reports, as it comes
  onOutput: () => void // it printed something, which may carry no event: a sign it is alive
}

/** What the agent answered, and the session to continue it in. */
export interface CodingAgentOutcome {
  text: string
  sessionId: string | null
}

/** Runs one coding agent CLI headless to the end, reading its JSON lines as they come. */
export async function runCodingAgent(
  cli: CodingAgentCli,
  file: string,
  input: CodingAgentRun,
): Promise<CodingAgentOutcome> {
  const env = await codingAgentEnv()
  input.abortSignal?.throwIfAborted()
  const timeout = AbortSignal.timeout(input.timeoutMs)
  const signal = input.abortSignal ? AbortSignal.any([input.abortSignal, timeout]) : timeout
  // a prompt that starts like an option, a file reference or a slash command would be taken for one
  const prompt = /^[-@/]/.test(input.prompt) ? ` ${input.prompt}` : input.prompt
  const launch = launchOf(file, cli.args({ ...input, prompt }))
  const processTree = launch.shell
    ? spawnTaskProcess(windowsCmd(), cmdArgs(launch.command), input.cwd, env, signal)
    : spawnTaskProcess(launch.command, launch.args, input.cwd, env, signal)
  const { child } = processTree
  child.stdin.on('error', () => {}) // a CLI that exits before reading its prompt closes the pipe; its exit says why
  child.stdin.end(cli.isPromptOnStdin ? prompt : '')
  let state: Gathered = { sessionId: input.sessionId, reply: '', result: null, errors: [] }
  const ended = await readToEnd(processTree, cli, input.onOutput, (event) => {
    state = gather(state, event)
    input.onEvent(event)
  })
  return outcomeOf(cli, state, {
    ...ended,
    isTimedOut: timeout.aborted && signal.reason === timeout.reason,
    isStopped: signal.aborted,
    input,
  })
}

/** The environment of the user's terminal: the keys, proxies and addresses their CLIs are set up with. */
export async function codingAgentEnv(): Promise<NodeJS.ProcessEnv> {
  const merged = { ...process.env, ...(await loginShellEnv()) }
  return Object.fromEntries(
    Object.entries(merged).flatMap(([name, value]) => (NOT_PASSED_ON.has(name) ? [] : [[searchPathName(name), value]])),
  )
}

// Windows calls it Path: process.env finds it under PATH whatever the case, but a copy of process.env does not
const searchPathName = (name: string) => (IS_WINDOWS && name.toUpperCase() === 'PATH' ? 'PATH' : name)

/** Whether Windows runs this file only through cmd.exe: npm installs a CLI there as a .cmd. */
export const isShim = (file: string) => IS_WINDOWS && /\.(cmd|bat)$/i.test(file)

/** How to start a CLI with these arguments: a .cmd as one command line of words cmd.exe leaves alone, quoted for spaces. */
export function launchOf(file: string, args: string[]): { command: string; args: string[]; shell: boolean } {
  if (!isShim(file)) return { command: file, args, shell: false }
  const unsafe = args.find((arg) => !SHIM_SAFE_ARG.test(arg))
  if (unsafe !== undefined) throw new Error(`${file} 要经过 cmd.exe 启动，这个参数会被它改写：${unsafe}`)
  return { command: [`"${file}"`, ...args].join(' '), args: [], shell: true }
}

/** Hands on every event of its output, line by line, until it has exited and its output has closed. */
async function readToEnd(
  { child, closed }: ReturnType<typeof spawnTaskProcess>,
  cli: CodingAgentCli,
  onOutput: () => void,
  onEvent: (event: CliEvent) => void,
) {
  let pending = ''
  let failure: unknown = null
  const read = (line: string) => {
    try {
      eventsOf(cli, line).forEach(onEvent)
    } catch (error) {
      failure ??= error
    }
  }
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    onOutput()
    // only the new chunk is searched: a line of several MB (an image read, in base64) comes in many chunks
    const end = chunk.lastIndexOf('\n')
    if (end === -1) {
      pending += chunk
      return
    }
    const lines = (pending + chunk.slice(0, end)).split('\n')
    pending = chunk.slice(end + 1)
    lines.forEach(read)
  })
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    onOutput()
    stderr = (stderr + chunk).slice(-STDERR_TAIL_CHARS)
  })
  // what it left running would hold the output open and keep the run from ending
  let drain: NodeJS.Timeout | undefined
  child.once('exit', () => {
    drain = setTimeout(() => {
      child.stdout.destroy()
      child.stderr.destroy()
    }, EXIT_DRAIN_MS).unref()
  })
  const ended = await closed.finally(() => clearTimeout(drain))
  read(pending)
  if (failure) throw failure
  return { ...ended, stderr }
}

interface Gathered {
  sessionId: string | null
  reply: string // what it wrote since its last tool call; the answer when the CLI reports no result of its own
  result: string | null
  errors: string[]
}

function eventsOf(cli: CodingAgentCli, line: string): CliEvent[] {
  const trimmed = line.trim()
  if (!trimmed.startsWith('{')) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return [] // a line that only looks like JSON (a log line printed to stdout) carries no event
  }
  return cli.parse(parsed)
}

function gather(state: Gathered, event: CliEvent): Gathered {
  switch (event.kind) {
    case 'session':
      return { ...state, sessionId: event.id }
    case 'action':
      return { ...state, reply: '' }
    case 'reply':
      return { ...state, reply: event.text }
    case 'delta':
      return { ...state, reply: state.reply + event.text }
    case 'result':
      return { ...state, result: event.text, errors: [] }
    case 'error':
      return { ...state, errors: [...state.errors, event.message] }
    case 'thinking':
      return state
    default:
      return event satisfies never
  }
}

interface Ended {
  code: number | null
  killedBy: NodeJS.Signals | null
  stderr: string
}

interface Ending extends Ended {
  isTimedOut: boolean
  isStopped: boolean
  input: CodingAgentRun
}

function outcomeOf(cli: CodingAgentCli, state: Gathered, ending: Ending): CodingAgentOutcome {
  const { sessionId } = state
  const resume = sessionId ? `会话 ID：${sessionId}，带上 sessionId（dir 不变）能接着这个会话做。` : ''
  // a result it gave before it was stopped still stands: what ran on was something it left behind
  const isCut = ending.isTimedOut || ending.isStopped
  if (isCut && state.result === null) {
    if (ending.isTimedOut)
      throw new Error(`${cli.name} 跑了 ${Math.round(ending.input.timeoutMs / 60_000)} 分钟还没做完，已停下。${resume}`)
    throw new Error(`${cli.name} 被中止。${resume}`)
  }
  const answer = state.result ?? state.reply
  if ((!isCut && ending.code !== 0) || state.errors.length > 0 || !answer.trim()) {
    const exit = ending.killedBy ? `被 ${ending.killedBy} 结束` : `退出码 ${ending.code}`
    const reason =
      [...state.errors, ending.stderr.trim()].filter(Boolean).join('\n') ||
      '它的输出里没有能认出的结果，可能是版本太旧或太新'
    throw new Error(`${cli.name} 没有做成（${exit}）：${clip(reason, STDERR_TAIL_CHARS)}\n${resume}`.trim())
  }
  const { maxChars } = ending.input
  const text =
    answer.length > maxChars ? `${clip(answer, maxChars)}\n…（回答超过 ${maxChars} 字，后面的没有保留）` : answer
  return { text, sessionId }
}
