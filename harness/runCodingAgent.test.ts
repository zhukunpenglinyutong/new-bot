// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { codingAgentEnv, runCodingAgent } from './runCodingAgent'

vi.mock('./processTree', async (importOriginal) => ({ ...(await importOriginal<object>()), IS_WINDOWS: true }))
vi.mock('./loginShellEnv', () => ({ loginShellEnv: async () => undefined }))

afterEach(() => vi.unstubAllEnvs())

it('gives the search path as PATH on Windows, where the system names it Path', async () => {
  if (process.platform !== 'win32') vi.stubEnv('PATH', undefined)
  vi.stubEnv('Path', 'C:\\Users\\me\\AppData\\Roaming\\npm')
  const env = await codingAgentEnv()
  expect(env.PATH).toBe('C:\\Users\\me\\AppData\\Roaming\\npm')
  expect(Object.keys(env).filter((name) => name.toUpperCase() === 'PATH')).toEqual(['PATH'])
})

it('passes native arguments and stdin through without changing their quoting or encoding', async () => {
  const prompt = '中文 "input" $x'
  const args = ['foo bar', 'x"y', 'a\\', '中文', '--model=x']
  const source = "console.log(JSON.stringify({args:process.argv.slice(1),prompt:require('fs').readFileSync(0,'utf8')}))"
  const result = await runCodingAgent(
    {
      id: 'test',
      name: 'test',
      binary: 'node',
      canSetEffort: false,
      isPromptOnStdin: true,
      args: () => ['-e', source, '--', ...args],
      parse: (line) => [{ kind: 'result', text: JSON.stringify(line) }],
    },
    process.execPath,
    {
      agentId: 'test',
      sessionId: null,
      prompt,
      cwd: process.cwd(),
      timeoutMs: 5000,
      maxChars: 2000,
      onEvent: () => {},
      onOutput: () => {},
    },
  )
  expect(JSON.parse(result.text)).toEqual({ args, prompt })
})
