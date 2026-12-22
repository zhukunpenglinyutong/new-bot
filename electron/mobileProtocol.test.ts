import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { z } from 'zod'
import { MobileFrame, MobileRequest } from '../shared/mobile'

const samples = z
  .array(z.object({ valid: z.boolean(), frame: z.unknown() }))
  .parse(JSON.parse(readFileSync('docs/mobile-protocol.json', 'utf8')))
it.each(samples)('accepts only negotiated read-only phone frames %#', ({ valid, frame }) => {
  expect(MobileFrame.safeParse(frame).success).toBe(valid)
})
it('rejects ambiguous versions, additional permissions and client-selected bot scopes', () => {
  const read = { versions: [1], capability: 'botNames' }
  expect(MobileRequest.parse(read)).toEqual(read)
  for (const change of [
    { versions: [] },
    { versions: [1, 1] },
    { versions: [0] },
    { capability: 'write' },
    { botIds: ['chief'] },
    { action: 'send' },
  ]) {
    expect(MobileRequest.safeParse({ ...read, ...change }).success).toBe(false)
  }
})
