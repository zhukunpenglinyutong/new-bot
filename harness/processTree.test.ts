// @vitest-environment node
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { ProcessStopError, spawnTaskProcess } from './processTree'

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

it('reports a failed stop at the deadline and confirms a later exit', async () => {
  vi.useFakeTimers()
  const kill = vi.spyOn(process, 'kill').mockImplementation((_pid, signal) => {
    if (signal === 0) throw Object.assign(new Error('gone'), { code: 'ESRCH' })
    return true
  })
  try {
    const controller = new AbortController()
    const { child, closed } = spawnTaskProcess('test', [], process.cwd(), {}, controller.signal)
    Object.defineProperty(child, 'pid', { value: 1234 })
    controller.abort()
    const outcome = closed.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(10000)
    const failure = await outcome
    if (!(failure instanceof ProcessStopError)) throw new Error('Expected an unconfirmed stop')
    expect(child.unref).toHaveBeenCalledOnce()
    expect(child.stdout.destroyed).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    const released = vi.fn()
    void failure.exited.then(released)
    await vi.advanceTimersByTimeAsync(1000)
    expect(released).not.toHaveBeenCalled()
    child.emit('exit', 0, null)
    child.emit('close', 0, null)
    await failure.exited
    expect(released).toHaveBeenCalledOnce()
  } finally {
    kill.mockRestore()
    vi.useRealTimers()
  }
})

it('preserves launch errors when there was no process to stop', async () => {
  const { child, closed } = spawnTaskProcess('test', [], process.cwd(), {}, new AbortController().signal)
  const missing = Object.assign(new Error('missing executable'), { code: 'ENOENT' })
  child.emit('error', missing)
  child.emit('close', -2, null)
  await expect(closed).rejects.toBe(missing)
})

it.skipIf(process.platform === 'win32').each([true, false])(
  'verifies whether a group still exists after a denied kill (gone: %s)',
  async (gone) => {
    vi.useFakeTimers()
    const { child, closed } = spawnTaskProcess('test', [], process.cwd(), {}, new AbortController().signal)
    const denied = Object.assign(new Error('permission denied'), { code: 'EPERM' })
    let hasExited = gone
    const kill = vi.spyOn(process, 'kill').mockImplementation((_pid, signal) => {
      if (signal !== 0) throw denied
      if (hasExited) throw Object.assign(new Error('gone'), { code: 'ESRCH' })
      return true
    })
    try {
      Object.defineProperty(child, 'pid', { value: 1234 })
      child.emit('exit', 0, null)
      child.emit('close', 0, null)
      if (gone) await expect(closed).resolves.toMatchObject({ code: 0 })
      else {
        const outcome = closed.catch((error: unknown) => error)
        await vi.advanceTimersByTimeAsync(10000)
        const failure = await outcome
        if (!(failure instanceof ProcessStopError)) throw new Error('Expected an unconfirmed stop')
        expect(failure.cause).toBe(denied)
        const released = vi.fn()
        void failure.exited.then(released)
        await vi.advanceTimersByTimeAsync(1000)
        expect(released).not.toHaveBeenCalled()
        hasExited = true
        await vi.advanceTimersByTimeAsync(1000)
        expect(released).toHaveBeenCalledOnce()
      }
      expect(kill).toHaveBeenLastCalledWith(-1234, 0)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      kill.mockRestore()
      vi.useRealTimers()
    }
  },
)
