// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { runCommand } from './command'
import { commandShell, windowsCmd } from './commandShell'

const TIMEOUT_MS = 10_000
const node = `"${process.execPath.replaceAll('\\', '/')}"`

let dir: string
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'command 测试 ')))
  vi.stubEnv('SHELL', '/bin/sh') // the user's own login shell may take seconds to start
})
afterEach(() => {
  vi.unstubAllEnvs()
  const file = path.join(dir, 'pid')
  if (fs.existsSync(file)) {
    const pid = Number(fs.readFileSync(file, 'utf8'))
    try {
      if (pid > 0) process.kill(pid, 'SIGKILL')
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error
    }
  }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
})

function script(source: string) {
  fs.writeFileSync(path.join(dir, 'test.cjs'), source)
  return `${node} test.cjs`
}

it('runs the command in the given directory and returns what it printed', async () => {
  const name = '中文 1.txt'
  const output = await runCommand(`echo hi>"${name}" && echo done`, dir, 1000, TIMEOUT_MS)
  expect(output.trim()).toBe('done')
  expect(fs.readFileSync(path.join(dir, name), 'utf8').trim()).toBe('hi')
})

it.runIf(process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true')(
  'uses the Git Bash installed on the Windows release runner',
  async () => {
    const output = await runCommand('printf "%s" "$BASH_VERSION"', dir, 1000, TIMEOUT_MS)
    expect(output).toMatch(/^\d+\.\d+/)
  },
)

it.runIf(process.platform === 'win32')(
  'passes a quoted path and argument through cmd.exe without Git Bash',
  async () => {
    for (const name of ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA', 'PATH']) vi.stubEnv(name, dir)
    expect(commandShell().file).toBe(windowsCmd())
    const file = path.join(dir, '命令 测试.cjs')
    fs.writeFileSync(file, 'console.log(JSON.stringify(process.argv.slice(2)))')
    const output = await runCommand(`"${process.execPath}" "${file}" "中文 & space"`, dir, 1000, TIMEOUT_MS)
    expect(JSON.parse(output)).toEqual(['中文 & space'])
  },
)

it('says so when a command succeeds without printing anything', async () => {
  expect(await runCommand(script(''), dir, 1000, TIMEOUT_MS)).toBe('（命令执行成功，没有输出）')
})

it('throws the exit code and the error output when the command fails', async () => {
  const command = script("console.error('boom'); process.exitCode = 3")
  await expect(runCommand(command, dir, 1000, TIMEOUT_MS)).rejects.toThrow('命令失败，退出码 3：\nboom')
})

it('keeps only the start of a long output and says it was cut', async () => {
  const output = await runCommand(script("console.log('y\\n'.repeat(25000))"), dir, 100, TIMEOUT_MS)
  expect(output.startsWith('y\ny\n')).toBe(true)
  expect(output).toContain('输出超过 100 字')
})

it('does not wait for input that will never come', async () => {
  const command = script('process.stdin.pipe(process.stdout)')
  expect(await runCommand(command, dir, 1000, TIMEOUT_MS)).toBe('（命令执行成功，没有输出）')
})

function startChild(stdio: string, detached = false) {
  fs.writeFileSync(
    path.join(dir, 'child.cjs'),
    `
    require('fs').writeFileSync('pid', String(process.pid))
    setTimeout(() => {}, 8000)
  `,
  )
  return script(`
    const child = require('child_process').spawn(process.execPath, ['child.cjs'], {stdio: '${stdio}', detached: ${detached}})
    child.unref()
    const timer = setInterval(() => {
      if (require('fs').existsSync('pid')) {
        clearInterval(timer)
        console.log('ready')
      }
    }, 10)
    setTimeout(() => process.exit(1), 4000).unref()
  `)
}

async function expectStopped() {
  const pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8'))
  expect(pid).toBeGreaterThan(0)
  await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 2000 })
  fs.unlinkSync(path.join(dir, 'pid'))
}

async function stopAfterStart(command: string) {
  const controller = new AbortController()
  const running = runCommand(command, dir, 1000, TIMEOUT_MS, controller.signal)
  const stopped = expect(running).rejects.toThrow('命令被中止')
  try {
    await vi.waitFor(() => expect(fs.existsSync(path.join(dir, 'pid'))).toBe(true), { timeout: 4000 })
  } finally {
    controller.abort()
    controller.abort()
    await stopped
  }
}

it(
  'stops the processes the command started, even when stopped twice',
  async () => {
    const command = script("require('fs').writeFileSync('pid', String(process.pid)); setTimeout(() => {}, 8000)")
    await stopAfterStart(command)
    await expectStopped()
  },
  TIMEOUT_MS,
)

it.each(['inherit', 'ignore'])(
  'ends a background child with %s output when the shell exits first',
  async (stdio) => {
    const output = await runCommand(startChild(stdio), dir, 1000, TIMEOUT_MS)
    expect(output.trim()).toBe('ready')
    await expectStopped()
  },
  5000,
)

it.skipIf(process.platform === 'win32')(
  'waits for a child to finish saving after the shell receives SIGTERM',
  async () => {
    const command = script(`
      const fs = require('fs')
      process.on('SIGTERM', () => setTimeout(() => {
        fs.writeFileSync('saved', 'done')
        process.exit(0)
      }, 300))
      fs.writeFileSync('pid', String(process.pid))
      setTimeout(() => process.exit(1), 9000)
    `)
    await stopAfterStart(`${command}; echo ended`)
    expect(fs.readFileSync(path.join(dir, 'saved'), 'utf8')).toBe('done')
    await expectStopped()
  },
  TIMEOUT_MS,
)

it.skipIf(process.platform === 'win32')(
  'forces a child that ignores SIGTERM to exit before the stopped command returns',
  async () => {
    const command = script(`
      process.on('SIGTERM', () => {})
      require('fs').writeFileSync('pid', String(process.pid))
      setTimeout(() => process.exit(1), 20000)
    `)
    await stopAfterStart(`${command}; echo ended`)
    const pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8'))
    expect(() => process.kill(pid, 0)).toThrow()
    fs.unlinkSync(path.join(dir, 'pid'))
  },
  TIMEOUT_MS,
)

it('does not start a command when the task was already stopped', async () => {
  await expect(runCommand('echo x>started', dir, 1000, TIMEOUT_MS, AbortSignal.abort())).rejects.toThrow()
  expect(fs.existsSync(path.join(dir, 'started'))).toBe(false)
})

it('keeps tokens in the app environment away from the command', async () => {
  vi.stubEnv('GITHUB_TOKEN', 'secret-token')
  const output = await runCommand(
    script('console.log(process.env.GITHUB_TOKEN, process.env.PATH)'),
    dir,
    10000,
    TIMEOUT_MS,
  )
  expect(output).not.toContain('secret-token')
  expect(output).toMatch(/^undefined .+/)
})

it('stops a command that runs past its time limit and returns what it printed so far', async () => {
  const command = script("console.log('started');setTimeout(() => {}, 8000)")
  await expect(runCommand(command, dir, 1000, 2000)).rejects.toThrow(/运行超过 2 秒[\s\S]*started/)
})

it.skipIf(process.platform === 'win32')(
  'reports a timeout when an independent process keeps an exited shell’s output open',
  async () => {
    await expect(runCommand(startChild('inherit', true), dir, 1000, 1500)).rejects.toThrow(/运行超过[\s\S]*ready/)
  },
)
