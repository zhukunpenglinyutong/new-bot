// @vitest-environment node
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { spawnTaskProcess } from './processTree'

vi.mock('node:child_process', () => ({
  spawn: () =>
    Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      exitCode: null,
      signalCode: null,
      kill: () => false,
      unref: vi.fn(),
    }),
}))

it('reports a failed stop within a bounded time when the child never exits', async () => {
  vi.useFakeTimers()
  try {
    const controller = new AbortController()
    const { child, closed } = spawnTaskProcess('test', [], process.cwd(), {}, controller.signal)
    controller.abort()
    const check = expect(closed).rejects.toThrow('无法确认命令已停止')
    await vi.advanceTimersByTimeAsync(10000)
    await check
    expect(child.unref).toHaveBeenCalledOnce()
    expect(child.stdout.destroyed).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

it.skipIf(process.platform === 'win32').each([true, false])(
  'verifies whether a group still exists after a denied kill (gone: %s)',
  async (gone) => {
    const { child, closed } = spawnTaskProcess('test', [], process.cwd(), {}, new AbortController().signal)
    const denied = Object.assign(new Error('permission denied'), { code: 'EPERM' })
    const kill = vi.spyOn(process, 'kill').mockImplementation((_pid, signal) => {
      if (signal !== 0) throw denied
      if (gone) throw Object.assign(new Error('gone'), { code: 'ESRCH' })
      return true
    })
    try {
      Object.defineProperty(child, 'pid', { value: 1234 })
      child.emit('exit', 0, null)
      child.emit('close', 0, null)
      if (gone) await expect(closed).resolves.toMatchObject({ code: 0 })
      else await expect(closed).rejects.toBe(denied)
      expect(kill).toHaveBeenLastCalledWith(-1234, 0)
    } finally {
      kill.mockRestore()
    }
  },
)
