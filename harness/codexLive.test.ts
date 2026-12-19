// @vitest-environment node
import { it, expect } from 'vitest'
import { streamText, stepCountIs, tool } from 'ai'
import { z } from 'zod'
import { codexModel } from './codexModel'
it.runIf(process.env.CODEX_LIVE === '1')(
  'uses a real tool result',
  async () => {
    const result = streamText({
      model: codexModel(process.env.CODEX_TEST_MODEL ?? 'codex-cli'),
      prompt: 'Call test_value once and reply with its exact returned string only.',
      tools: { test_value: tool({ inputSchema: z.object({}), execute: async () => 'LOCAL-TEST-7941' }) },
      stopWhen: stepCountIs(3),
    })
    for await (const part of result.fullStream) if (part.type === 'error') throw part.error
    expect(await result.text).toContain('LOCAL-TEST-7941')
  },
  180000,
)
