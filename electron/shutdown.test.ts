// @vitest-environment node
import { app } from 'electron'
import { expect, it, vi } from 'vitest'
import { createShutdown } from './shutdown'

vi.mock('electron', () => ({ app: { quit: vi.fn() } }))

it('holds repeated quit requests until cleanup completes and then allows the final quit', async () => {
  const pending = Promise.withResolvers<boolean>()
  const stopTasks = vi.fn(() => pending.promise)
  const closeAccess = vi.fn()
  const { onQuit } = createShutdown({ stopTasks, closeAccess, restart: vi.fn() })
  const event = { preventDefault: vi.fn() }
  onQuit(event)
  onQuit(event)
  expect(event.preventDefault).toHaveBeenCalledTimes(2)
  expect(app.quit).not.toHaveBeenCalled()
  pending.resolve(true)
  await vi.waitFor(() => expect(app.quit).toHaveBeenCalledOnce())
  onQuit(event)
  expect(event.preventDefault).toHaveBeenCalledTimes(2)
  expect(closeAccess).toHaveBeenCalledOnce()
  expect(stopTasks).toHaveBeenCalledOnce()
})

it('finishes a data change only once when a second request and a quit arrive during shutdown', async () => {
  const pending = Promise.withResolvers<boolean>()
  const restart = vi.fn()
  const { onQuit, changeData } = createShutdown({ stopTasks: () => pending.promise, closeAccess: vi.fn(), restart })
  const apply = vi.fn()
  const first = changeData('move', apply)
  const cleanup = vi.fn()
  await changeData('restore', apply, cleanup)
  expect(cleanup).toHaveBeenCalledOnce()
  const event = { preventDefault: vi.fn() }
  onQuit(event)
  expect(event.preventDefault).toHaveBeenCalledOnce()
  expect(apply).not.toHaveBeenCalled()
  pending.resolve(true)
  await first
  expect(apply).toHaveBeenCalledOnce()
  expect(restart).toHaveBeenCalledOnce()
})
