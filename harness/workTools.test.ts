// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_LIMITS } from '../shared/limits'
import type { CodingAgentName } from './codingAgents'
import type { SearchConfig } from './webSearch'
import { workTools } from './workTools'
import { createWorkspace } from './workspace'

afterEach(() => vi.unstubAllGlobals())

const CLAUDE = { id: 'claude', name: 'Claude Code', canSetEffort: true }
const CODEX = { id: 'codex', name: 'Codex', canSetEffort: true }
// Both cmd and POSIX shells short-circuit after a successful echo so no real agent runs.
const FAKE_CODEX = 'echo ran || codex exec -'

function runCommand(codingAgents: CodingAgentName[]) {
  const workspace = createWorkspace(fs.mkdtempSync(path.join(os.tmpdir(), 'work-tools-')))
  const tools = workTools({
    workspace,
    searchConfig: () => null,
    limits: DEFAULT_LIMITS,
    onStatus: () => {},
    codingAgents,
  })
  const execute = tools.run_command.execute
  if (!execute) throw new Error('run_command has no execute')
  return (command: string) => execute({ command }, { toolCallId: 't', messages: [], context: {} })
}

it('refuses to run an installed coding agent, and tells how to hand it the work instead', async () => {
  await expect(runCommand([CLAUDE, CODEX])(FAKE_CODEX)).rejects.toThrow(
    '把这件活交给 run_coding_agent（agent 填 codex），任务说明要求的模型和思考强度填在它的 model、effort 里',
  )
})

it('runs a command by the name of an agent that is not installed here like any other', async () => {
  expect(await runCommand([CLAUDE])(FAKE_CODEX)).toContain('ran')
})

it('reads the selected web search service on each call and makes no request while off', async () => {
  const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ results: [] }))
  vi.stubGlobal('fetch', request)
  let config: SearchConfig | null = null
  const { execute } = workTools({
    workspace: createWorkspace(fs.mkdtempSync(path.join(os.tmpdir(), 'work-tools-'))),
    searchConfig: () => config,
    limits: DEFAULT_LIMITS,
    onStatus: () => {},
    codingAgents: [],
  }).web_search
  if (!execute) throw new Error('web_search has no execute')
  const search = () => execute({ query: 'web' }, { toolCallId: 't', messages: [], context: {} })
  await expect(search()).rejects.toThrow('网络搜索已关闭')
  expect(request).not.toHaveBeenCalled()

  config = { kind: 'deepseek', apiKey: 'sk-test' }
  await search()
  config = { kind: 'tavily', apiKey: 'tvly-test', endpoint: 'https://example.com/web' }
  await search()
  expect(request.mock.calls.map(([url]) => url)).toEqual(['https://api.deepseek.com/v1/tools/search', config.endpoint])
})
