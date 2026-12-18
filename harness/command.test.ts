// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { runCommand } from './command'

const TIMEOUT_MS = 10_000

let dir: string
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'command-')))
  vi.stubEnv('SHELL', '/bin/sh') // the login shell is only read for PATH; the user's own one may take seconds to start
})
afterEach(() => vi.unstubAllEnvs())

it('runs the command in the given directory and returns what it printed', async () => {
  expect(await runCommand('printf hi > a.txt && cat a.txt', dir, 1000, TIMEOUT_MS)).toBe('hi')
  expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8')).toBe('hi')
})

it('says so when a command succeeds without printing anything', async () => {
  expect(await runCommand('true', dir, 1000, TIMEOUT_MS)).toBe('（命令执行成功，没有输出）')
})

it('throws the exit code and the error output when the command fails', async () => {
  await expect(runCommand('echo boom >&2; exit 3', dir, 1000, TIMEOUT_MS)).rejects.toThrow('命令失败，退出码 3：\nboom')
})

it('keeps only the start of a long output and says it was cut', async () => {
  const output = await runCommand('yes | head -c 50000', dir, 100, TIMEOUT_MS)
  expect(output.startsWith('y\ny\n')).toBe(true)
  expect(output).toContain('输出超过 100 字')
})

it('does not wait for input that will never come', async () => {
  expect(await runCommand('cat', dir, 1000, TIMEOUT_MS)).toBe('（命令执行成功，没有输出）')
})

it('stops the command when the task is stopped', async () => {
  const controller = new AbortController()
  const running = runCommand('sleep 10', dir, 1000, TIMEOUT_MS, controller.signal)
  setTimeout(() => controller.abort(), 100)
  await expect(running).rejects.toThrow('命令被中止')
})

it(
  'stops the processes the command started, not only its shell',
  async () => {
    const controller = new AbortController()
    const beats = path.join(dir, 'beats')
    const running = runCommand(
      // beats once a second: a slow enough child that listing the process tree never races its churn
      `(while :; do echo x >> "${beats}"; sleep 1; done) & wait`,
      dir,
      1000,
      TIMEOUT_MS,
      controller.signal,
    )
    await vi.waitFor(() => expect(fs.existsSync(beats)).toBe(true), { timeout: TIMEOUT_MS })
    controller.abort()
    await expect(running).rejects.toThrow('命令被中止')
    // three seconds without a beat means the loop is gone; a live loop would have written at least twice
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const atRest = fs.readFileSync(beats, 'utf8').length
    await new Promise((resolve) => setTimeout(resolve, 3000))
    expect(fs.readFileSync(beats, 'utf8').length).toBe(atRest)
  },
  2 * TIMEOUT_MS,
)

it.skipIf(process.platform === 'win32')(
  'ends what the command left running in the background once it exits',
  async () => {
    const pidFile = path.join(dir, 'pid')
    await runCommand(`nohup sleep 30 > /dev/null 2>&1 & echo $! > ${pidFile}`, dir, 1000, TIMEOUT_MS)
    const pid = Number(fs.readFileSync(pidFile, 'utf8'))
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow())
  },
)

it('does not start a command when the task was already stopped', async () => {
  await expect(runCommand('touch started', dir, 1000, TIMEOUT_MS, AbortSignal.abort())).rejects.toThrow()
  expect(fs.existsSync(path.join(dir, 'started'))).toBe(false)
})

it('keeps tokens in the app environment away from the command', async () => {
  vi.stubEnv('GITHUB_TOKEN', 'secret-token')
  const output = await runCommand('env', dir, 10_000, TIMEOUT_MS)
  expect(output).not.toContain('secret-token')
  expect(output).toContain('PATH=')
})

it('stops a command that runs past its time limit and returns what it printed so far', async () => {
  await expect(runCommand('echo started; sleep 30', dir, 1000, 2000)).rejects.toThrow(/运行超过 2 秒[\s\S]*started/)
})

it('lets go of a command whose leftover process still holds its output open', async () => {
  const pidFile = path.join(dir, 'pid')
  const running = runCommand(`perl -e 'setpgrp(0, 0); sleep 30' & echo $! > "${pidFile}"; wait`, dir, 1000, 2000)
  await expect(running).rejects.toThrow('运行超过')
  // taskkill /T already takes the setpgrp'd perl down on Windows; the POSIX group kill leaves it alive
  if (process.platform !== 'win32') process.kill(Number(fs.readFileSync(pidFile, 'utf8')))
})
