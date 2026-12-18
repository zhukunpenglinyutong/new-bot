import { afterEach, expect, it, vi } from 'vitest'
import { api } from './api'

const encoder = new TextEncoder()

/** 一条读完就关的控制台事件流：服务端按这个顺序吐出这几帧。 */
function streamOf(...frames: string[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(frame))
      controller.close()
    },
  })
  return new Response(stream)
}

afterEach(() => vi.unstubAllGlobals())

it('goes on reading the console stream after a heartbeat, so the event behind it still reaches the page', async () => {
  const event = {
    kind: 'application.created',
    id: 'a1',
    username: 'zhang',
    bots: 1,
    sourceIp: '127.0.0.1',
    createdAt: '2026-12-17T00:00:00.000Z',
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      streamOf('retry: 3000\n\n', 'event: ping\ndata: {}\n\n', `event: console\ndata: ${JSON.stringify(event)}\n\n`),
    ),
  )
  const seen: unknown[] = []
  api.events((event) => seen.push(event))
  await vi.waitFor(() => expect(seen).toEqual([event]))
})
