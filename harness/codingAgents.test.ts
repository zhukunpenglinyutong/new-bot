// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeAll, expect, it, vi } from 'vitest'
import { createCodingAgents } from './codingAgents'
import { ProcessStopError } from './processTree'
import * as runner from './runCodingAgent'

vi.mock('./loginShellEnv', () => ({ loginShellEnv: async () => undefined, rereadLoginShellEnv: async () => undefined }))

const FAKE_CLAUDE = `#!/bin/sh
[ "$1" = "--version" ] && { echo "2.1.336 (Claude Code)"; exit 0; }
prompt=$(cat)
printf '%s' "$prompt" > prompt.txt
printf '%s\\n' "$@" > args.txt
echo '{"type":"system","subtype":"init","session_id":"s-1"}'
case "$prompt" in
  fail) echo '{"type":"result","subtype":"error_during_execution","is_error":true,"result":"broke","session_id":"s-1"}'; exit 1 ;;
  hang) sleep 30 ;;
  background) sleep 30 & ;;
  detached) perl -e 'use POSIX; setsid(); sleep 6' & ;;
  stubborn) trap '' TERM; sleep 8 ;;
  quiet-error) echo '{"type":"error","error":"No conversation found"}'; exit 0 ;;
  garbage) echo 'Usage: claude [options]'; exit 0 ;;
  long) echo '{"type":"result","subtype":"success","result":"0123456789abcdef","session_id":"s-1"}'; exit 0 ;;
esac
echo '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Edit","input":{"file_path":"src/a.ts"}}]}}'
echo '{"type":"result","subtype":"success","is_error":false,"result":"done","session_id":"s-1"}'
`
const FAKE_KIMI = `#!/bin/sh
[ "$1" = "--version" ] && { echo "kimi, version 2.5.2"; exit 0; }
printf '%s\\n' "$@" > args.txt
echo '{"role":"assistant","content":"OK"}'
echo '{"role":"meta","type":"session.resume_hint","session_id":"session_1"}'
`

let bin: string
let repo: string
let home: string
let agents: ReturnType<typeof createCodingAgents>

beforeAll(() => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'coding-agents-')))
  bin = path.join(dir, 'bin')
  repo = path.join(dir, 'repo')
  home = path.join(dir, 'home')
  fs.mkdirSync(bin)
  fs.mkdirSync(repo)
  fs.mkdirSync(home)
  fs.writeFileSync(path.join(bin, 'claude'), FAKE_CLAUDE, { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'kimi'), FAKE_KIMI, { mode: 0o755 })
  vi.stubEnv('PATH', `${bin}:/usr/bin:/bin`)
  agents = createCodingAgents({ home, isExistingUser: true })
})

const run = (prompt: string, patch: Partial<Parameters<typeof agents.run>[0]> = {}) =>
  agents.run({
    agentId: 'claude',
    prompt,
    cwd: repo,
    sessionId: null,
    timeoutMs: 10_000,
    maxChars: 1000,
    onEvent: () => {},
    onOutput: () => {},
    ...patch,
  })

const read = (file: string) => fs.readFileSync(path.join(repo, file), 'utf8')

it('lists the coding agents it finds on the PATH with their versions, and the ones it does not find', async () => {
  const listed = await agents.view()
  expect(listed.find((agent) => agent.id === 'claude')).toEqual({
    kind: 'installed',
    id: 'claude',
    name: 'Claude Code',
    version: '2.1.336',
    path: path.join(bin, 'claude'),
    isAdded: true,
  })
  expect(listed.find((agent) => agent.id === 'kimi')).toMatchObject({ kind: 'installed', version: '2.5.2' })
  expect(listed.find((agent) => agent.id === 'agy')).toEqual({ kind: 'missing', id: 'agy', name: 'Antigravity' })
  expect(agents.installed()).toContainEqual({ id: 'claude', name: 'Claude Code', canSetEffort: true })
})

it('runs an agent in the directory with the prompt on stdin, and returns its answer and session', async () => {
  const onEvent = vi.fn()
  const onOutput = vi.fn()
  expect(await run('fix the bug', { onEvent, onOutput })).toEqual({ text: 'done', sessionId: 's-1' })
  expect(read('prompt.txt')).toBe('fix the bug')
  expect(onEvent).toHaveBeenCalledWith({ kind: 'action', text: 'Edit a.ts' })
  expect(onOutput).toHaveBeenCalled()
})

it('continues the session it is given', async () => {
  await run('go on', { sessionId: 's-1' })
  expect(read('args.txt').split('\n').slice(-3)).toEqual(['--resume', 's-1', ''])
})

it('gives the prompt as an argument to a CLI that takes it there', async () => {
  expect(await run('-v means?', { agentId: 'kimi' })).toEqual({ text: 'OK', sessionId: 'session_1' })
  expect(read('args.txt').split('\n').slice(-3)).toEqual(['-p', ' -v means?', ''])
})

it('throws why the agent failed, with the session to continue it in', async () => {
  await expect(run('fail')).rejects.toThrow(/Claude Code 没有做成（退出码 1）：broke\n会话 ID：s-1/)
})

it('stops an agent that runs past its time, and says which session to continue', async () => {
  await expect(run('hang', { timeoutMs: 500 })).rejects.toThrow(/还没做完，已停下。会话 ID：s-1/)
})

it('ends when the agent exits, though what it started in the background still holds its output', async () => {
  const startedAt = Date.now()
  expect(await run('background')).toEqual({ text: 'done', sessionId: 's-1' })
  expect(Date.now() - startedAt).toBeLessThan(5000)
})

it('stops the agent when the task is stopped', async () => {
  const controller = new AbortController()
  const running = run('hang', { abortSignal: controller.signal })
  setTimeout(() => controller.abort(), 300)
  await expect(running).rejects.toThrow('Claude Code 被中止')
})

it('refuses an agent this computer does not have', async () => {
  await expect(run('hi', { agentId: 'agy' })).rejects.toThrow('这台电脑上没有装 agy')
})

it('ends soon after the agent exits, though something it set apart in a session of its own still holds its output', async () => {
  const startedAt = Date.now()
  expect(await run('detached')).toEqual({ text: 'done', sessionId: 's-1' })
  expect(Date.now() - startedAt).toBeLessThan(8000)
}, 10_000)

it('kills an agent that ignores being asked to stop', async () => {
  const startedAt = Date.now()
  await expect(run('stubborn', { timeoutMs: 300 })).rejects.toThrow('还没做完，已停下')
  expect(Date.now() - startedAt).toBeLessThan(8000)
}, 10_000)

it('fails on an error line even when the CLI exits with 0', async () => {
  await expect(run('quiet-error')).rejects.toThrow('Claude Code 没有做成（退出码 0）：No conversation found')
})

it('says it could not read the output when no line of it is one it knows', async () => {
  await expect(run('garbage')).rejects.toThrow('它的输出里没有能认出的结果')
})

it('keeps only the start of a long answer and says it was cut', async () => {
  expect((await run('long', { maxChars: 10 })).text).toBe('0123456789\n…（回答超过 10 字，后面的没有保留）')
})

it('keeps a prompt that starts with a slash from being read as a command', async () => {
  await run('/review')
  expect(read('prompt.txt')).toBe(' /review')
})

it('gives a new user no coding agent until one is added, and remembers the ones added', async () => {
  const newHome = fs.mkdtempSync(path.join(os.tmpdir(), 'coding-agents-home-'))
  const fresh = createCodingAgents({ home: newHome, isExistingUser: false })
  expect(await fresh.found()).toEqual([])
  expect((await fresh.view()).find((agent) => agent.id === 'claude')).toMatchObject({ isAdded: false })

  await fresh.setAdded('kimi', true)
  expect((await fresh.found()).map(({ id }) => id)).toEqual(['kimi'])
  const reopened = createCodingAgents({ home: newHome, isExistingUser: true })
  expect((await reopened.found()).map(({ id }) => id)).toEqual(['kimi'])

  await fresh.setAdded('kimi', false)
  expect(await fresh.found()).toEqual([])
})

it('refuses to run a coding agent the user did not add', async () => {
  const fresh = createCodingAgents({
    home: fs.mkdtempSync(path.join(os.tmpdir(), 'coding-agents-home-')),
    isExistingUser: false,
  })
  await expect(
    fresh.run({
      agentId: 'claude',
      prompt: 'hi',
      cwd: repo,
      sessionId: null,
      timeoutMs: 10_000,
      maxChars: 1000,
      onEvent: () => {},
      onOutput: () => {},
    }),
  ).rejects.toThrow('没把它加进连接器')
})

it('refuses to add a coding agent it does not know', () => {
  expect(() => agents.setAdded('vim', true)).toThrow()
})

it('does not enable all coding agents when an existing user has a broken selection file', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'coding-agents-home-'))
  const file = path.join(folder, 'coding-agents.json')
  fs.writeFileSync(file, '{')
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const reopened = createCodingAgents({ home: folder, isExistingUser: true })
    expect(await reopened.found()).toEqual([])
    expect(reopened.installed()).toEqual([])
    expect(fs.readFileSync(file, 'utf8')).toBe('{')
  } finally {
    log.mockRestore()
  }
})

it('keeps the previous coding agents in memory and on disk after a partial write', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'coding-agents-home-'))
  const fresh = createCodingAgents({ home: folder, isExistingUser: false })
  await fresh.setAdded('kimi', true)
  const previous = await fresh.found()
  const write = fs.writeFileSync
  const partial = vi.spyOn(fs, 'writeFileSync').mockImplementationOnce((file) => {
    write(file, '{')
    throw new Error('disk full')
  })
  try {
    expect(() => fresh.setAdded('claude', true)).toThrow('disk full')
  } finally {
    partial.mockRestore()
  }
  expect(await fresh.found()).toEqual(previous)
  expect(fresh.installed()).toEqual(previous)
  const reopened = createCodingAgents({ home: folder, isExistingUser: true })
  expect(await reopened.found()).toEqual(previous)
  expect(fs.readdirSync(folder)).toEqual(['coding-agents.json'])
})

it('finds an agent installed after it started once the 连接器 page looks again', async () => {
  const later = fs.mkdtempSync(path.join(os.tmpdir(), 'coding-agents-later-'))
  fs.writeFileSync(path.join(later, 'agy'), '#!/bin/sh\necho 1.5.24\n', { mode: 0o755 })
  vi.stubEnv('PATH', `${bin}:${later}:/usr/bin:/bin`)
  expect((await agents.view()).find((agent) => agent.id === 'agy')).toMatchObject({
    kind: 'installed',
    version: '1.5.24',
  })
  expect(await agents.found()).toContainEqual({ id: 'agy', name: 'Antigravity', canSetEffort: true })
})

it('refuses to continue a session another run is still on, and lets it be continued once that run ends', async () => {
  const controller = new AbortController()
  const onEvent = vi.fn()
  const first = run('hang', { abortSignal: controller.signal, onEvent })
  await vi.waitFor(() => expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ kind: 'session', id: 's-1' })))
  await expect(run('go on', { sessionId: 's-1' })).rejects.toThrow('会话 s-1 正在另一个任务里用着')
  controller.abort()
  await expect(first).rejects.toThrow('被中止')
  expect(await run('go on', { sessionId: 's-1' })).toEqual({ text: 'done', sessionId: 's-1' })
})

it('keeps a session in use until a failed stop is confirmed', async () => {
  const exited = Promise.withResolvers<void>()
  const failed = new ProcessStopError(exited.promise)
  const agent = vi.spyOn(runner, 'runCodingAgent').mockRejectedValueOnce(failed)
  const sessionId = 's-1'
  try {
    await expect(run('stop', { sessionId })).rejects.toBe(failed)
    await expect(run('go on', { sessionId })).rejects.toThrow('会话 s-1 正在另一个任务里用着')
  } finally {
    exited.resolve()
    agent.mockRestore()
  }
  await expect(run('go on', { sessionId })).resolves.toEqual({ text: 'done', sessionId })
})
