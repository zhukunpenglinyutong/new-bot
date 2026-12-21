// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { spawnTaskProcess } from './processTree'
import { commandShell } from './commandShell'
import { workTools } from './workTools'
import { createWorkspace } from './workspace'
import { DEFAULT_LIMITS } from '../shared/limits'

vi.mock('./loginShellEnv', () => ({ loginShellPath: async () => undefined }))
vi.mock('./processTree', async (original) => ({
  ...(await original<object>()),
  IS_WINDOWS: true,
  spawnTaskProcess: vi.fn(),
}))

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git 安装 '))
  for (const name of ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA', 'PATH']) vi.stubEnv(name, '')
  vi.stubEnv('SystemRoot', dir)
})
afterEach(() => {
  vi.unstubAllEnvs()
  fs.rmSync(dir, { recursive: true, force: true })
})

function install(relative: string) {
  const file = path.join(dir, relative)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '', { mode: 0o755 })
  return file
}

it('uses the same Git Bash for the model and the command even if PATH changes mid-task', async () => {
  install('Portable Git/cmd/git.exe')
  const file = install('Portable Git/bin/bash.exe')
  vi.stubEnv('PATH', '"' + path.join(dir, 'Portable Git/cmd') + '"')
  const tool = workTools({
    workspace: createWorkspace(dir),
    limits: DEFAULT_LIMITS,
    codingAgents: [],
    searchConfig: () => null,
    onStatus: () => {},
  }).run_command
  vi.stubEnv('PATH', '')
  const execute = tool.execute
  if (!execute) throw new Error('Missing command tool')
  vi.mocked(spawnTaskProcess).mockImplementationOnce(() => {
    throw new Error('uninstalled')
  })
  await expect(execute({ command: 'echo $HOME' }, { toolCallId: 'id', messages: [], context: {} })).rejects.toThrow(
    'uninstalled',
  )
  expect(spawnTaskProcess).toHaveBeenCalledExactlyOnceWith(
    file,
    ['-c', 'echo $HOME'],
    expect.any(String),
    expect.any(Object),
    expect.any(AbortSignal),
  )
  expect(tool.description).toMatch(/Git Bash/)
  expect(tool.description).not.toContain('cmd.exe')
})

it('finds per-user Git when an earlier candidate is a directory', () => {
  vi.stubEnv('ProgramFiles', dir)
  vi.stubEnv('LOCALAPPDATA', dir)
  fs.mkdirSync(path.join(dir, 'Git/bin/bash.exe'), { recursive: true })
  const file = install('Programs/Git/bin/bash.exe')
  expect(commandShell().file).toBe(file)
})

it('ignores unrelated bash executables and relative search paths when falling back to cmd', () => {
  install('bin/bash.exe')
  vi.stubEnv('PATH', ['.', path.join(dir, 'bin')].join(';'))
  expect(commandShell().file).toBe(path.join(dir, 'System32', 'cmd.exe'))
  expect(commandShell().description).toContain('cmd.exe')
  expect(commandShell().args('echo %TEMP%')).toEqual(['/d', '/s', '/c', '"echo %TEMP%"'])
})
