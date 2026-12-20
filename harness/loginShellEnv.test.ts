// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const MARKER = '__NEW_BOT_ENV__'

/** A stand-in login shell that runs `script` whatever it is asked to run. */
function fakeShell(script: string) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'login-shell-')), 'shell')
  fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  vi.stubEnv('SHELL', file)
}

const printing = (output: string) => fakeShell(`printf '${output}'`)

// the module keeps what it read: each test starts from one that has read nothing
beforeEach(() => vi.resetModules())
afterEach(() => vi.unstubAllEnvs())

it('reads every variable of the login shell, values with = and line breaks in them included', async () => {
  const { loginShellPath, rereadLoginShellEnv } = await import('./loginShellEnv')
  printing(`hello from .zshrc${MARKER}/opt/bin:/usr/bin${MARKER}A=1\\000B=x=y\\nz\\000${MARKER}`)
  expect(await rereadLoginShellEnv()).toEqual({ A: '1', B: 'x=y\nz', PATH: '/opt/bin:/usr/bin' })
  expect(await loginShellPath()).toBe('/opt/bin:/usr/bin')
})

it('still has the PATH when the shell lists no variables', async () => {
  const { rereadLoginShellEnv } = await import('./loginShellEnv')
  printing(`${MARKER}/opt/bin${MARKER}${MARKER}`)
  expect(await rereadLoginShellEnv()).toEqual({ PATH: '/opt/bin' })
})

it('has nothing when the shell prints no PATH', async () => {
  const { loginShellEnv } = await import('./loginShellEnv')
  printing('nothing here')
  expect(await loginShellEnv()).toBeUndefined()
})

it('does not wait on a profile that reads input', async () => {
  const { loginShellEnv } = await import('./loginShellEnv')
  fakeShell(`read answer; printf '${MARKER}/opt/bin${MARKER}${MARKER}'`)
  expect(await loginShellEnv()).toEqual({ PATH: '/opt/bin' })
}, 3000)

it('keeps what it read before when reading again fails', async () => {
  const { rereadLoginShellEnv } = await import('./loginShellEnv')
  printing(`${MARKER}/opt/bin${MARKER}${MARKER}`)
  await rereadLoginShellEnv()
  printing('nothing here')
  expect(await rereadLoginShellEnv()).toEqual({ PATH: '/opt/bin' })
})

it('shares a login shell between concurrent connector scans and reads a fresh one on the next scan', async () => {
  const { rereadLoginShellEnv } = await import('./loginShellEnv')
  printing(`${MARKER}/first${MARKER}${MARKER}`)
  const first = rereadLoginShellEnv()
  printing(`${MARKER}/next${MARKER}${MARKER}`)
  const second = rereadLoginShellEnv()
  expect(await Promise.all([first, second])).toEqual([{ PATH: '/first' }, { PATH: '/first' }])
  expect(await rereadLoginShellEnv()).toEqual({ PATH: '/next' })
})
