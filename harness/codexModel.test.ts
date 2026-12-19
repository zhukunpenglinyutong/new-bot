// @vitest-environment node
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { generateText } from 'ai'
import { codexModel } from './codexModel'
import { loginShellPath } from './loginShellEnv'

vi.mock('./loginShellEnv', () => ({ loginShellPath: vi.fn() }))
afterEach(() => vi.unstubAllEnvs())

it.skipIf(process.platform === 'win32')('passes the selected model to Codex without inheriting API keys', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'codex-fixture-'))
  try {
    vi.stubEnv('OPENAI_API_KEY', 'fixture')
    vi.mocked(loginShellPath).mockResolvedValue(dir)
    await writeFile(
      path.join(dir, 'codex'),
      `#!/bin/sh
[ "$2" = "--model" ] && [ "$3" = "gpt-test" ] && [ -z "$OPENAI_API_KEY" ] || exit 1
/bin/cat >/dev/null
echo '{"type":"item.completed","item":{"type":"agent_message","text":"{\\"text\\":\\"OK\\",\\"tool\\":\\"\\",\\"input\\":\\"\\"}"}}'
echo '{"type":"turn.completed","usage":{"input_tokens":4,"output_tokens":2}}'
`,
      { mode: 0o700 },
    )
    const result = await generateText({ model: codexModel('gpt-test'), prompt: 'test' })
    expect(result.text).toBe('OK')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
