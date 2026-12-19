import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir, homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4GenerateResult,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider'
import { z } from 'zod'
import { strings } from '../shared/strings'
import { CODEX_MODEL } from '../shared/modelServices'
import { killTree, IS_WINDOWS } from './command'
import { loginShellPath } from './loginShellEnv'

const Reply = z.object({ text: z.string(), tool: z.string(), input: z.string() }).strict()
const Usage = z.object({
  input_tokens: z.number(),
  cached_input_tokens: z.number().optional(),
  output_tokens: z.number(),
  reasoning_output_tokens: z.number().optional(),
})
const Event = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('item.completed'),
    item: z.object({ type: z.literal('agent_message'), text: z.string() }),
  }),
  z.object({ type: z.literal('turn.completed'), usage: Usage }),
  z.object({ type: z.literal('turn.failed'), error: z.object({ message: z.string() }) }),
])

export async function checkCodexLogin() {
  const env = await codexEnvironment()
  try {
    await promisify(execFile)('codex', ['login', 'status'], { env, timeout: 10000 })
  } catch {
    throw new Error(strings().models.account.codexLogin)
  }
}

const Catalog = z.object({ models: z.array(z.object({ slug: z.string(), visibility: z.string().optional() })) })
export async function listCodexModels() {
  const models = new Set([CODEX_MODEL])
  try {
    const catalog = Catalog.parse(
      JSON.parse(await readFile(path.join(homedir(), '.codex', 'models_cache.json'), 'utf8')),
    )
    for (const entry of catalog.models) {
      if (entry.visibility === 'list' && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/.test(entry.slug)) models.add(entry.slug)
    }
  } catch {
    // Codex creates its optional catalog after the first request.
  }
  return [...models]
}

export function codexModel(modelId: string): LanguageModelV4 {
  return {
    specificationVersion: 'v4',
    provider: CODEX_MODEL,
    modelId,
    supportedUrls: {},
    doGenerate: (options) => generate(options, modelId),
    async doStream(options) {
      const result = await generate(options, modelId)
      const stream = new ReadableStream<LanguageModelV4StreamPart>({
        start(controller) {
          controller.enqueue({ type: 'stream-start', warnings: [] })
          for (const part of result.content) {
            if (part.type === 'tool-call') controller.enqueue(part)
            if (part.type === 'text') {
              controller.enqueue({ type: 'text-start', id: 'reply' })
              controller.enqueue({ type: 'text-delta', id: 'reply', delta: part.text })
              controller.enqueue({ type: 'text-end', id: 'reply' })
            }
          }
          controller.enqueue({ type: 'finish', usage: result.usage, finishReason: result.finishReason })
          controller.close()
        },
      })
      return { stream }
    },
  }
}
async function generate(options: LanguageModelV4CallOptions, modelId: string): Promise<LanguageModelV4GenerateResult> {
  const { prompt, tools = [], abortSignal } = options
  abortSignal?.throwIfAborted()
  if (prompt.some((message) => message.role === 'user' && message.content.some((part) => part.type === 'file')))
    throw new Error(strings().models.account.codexImages)
  const instructions =
    '你是应用的模型。按 prompt 中 system 消息工作，严格区分消息角色。不要调用任何 CLI 内置工具。需要调用应用工具时，tool 写 tools 中的函数名，input 写参数对象的 JSON 字符串，text 留空。每次选一个，等收到工具结果再继续。直接回复时只填 text，tool 和 input 留空。'
  const folder = await mkdtemp(path.join(tmpdir(), 'bot-codex-'))
  try {
    await writeFile(path.join(folder, 'reply.json'), JSON.stringify(z.toJSONSchema(Reply)))
    const { reply, usage } = await execute(
      folder,
      modelId,
      instructions + '\n' + JSON.stringify({ prompt, tools }),
      abortSignal,
    )
    const { text, tool, input } = Reply.parse(JSON.parse(reply))
    if (tool && !tools.some((candidate) => candidate.name === tool))
      throw new Error(strings().models.account.codexReply)
    if (!tool && !text.trim()) throw new Error(strings().models.account.codexReply)
    return {
      content: tool
        ? [{ type: 'tool-call', toolName: tool, toolCallId: randomUUID(), input }]
        : [{ type: 'text', text }],
      finishReason: { unified: tool ? 'tool-calls' : 'stop', raw: undefined },
      warnings: [],
      usage: {
        inputTokens: {
          total: usage.input_tokens,
          cacheRead: usage.cached_input_tokens,
          cacheWrite: undefined,
          noCache: undefined,
        },
        outputTokens: { total: usage.output_tokens, text: undefined, reasoning: usage.reasoning_output_tokens },
      },
    }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

async function execute(cwd: string, modelId: string, prompt: string, signal?: AbortSignal) {
  const env = await codexEnvironment()
  signal?.throwIfAborted()
  const child = spawn(
    'codex',
    [
      'exec',
      ...(modelId === CODEX_MODEL ? [] : ['--model', modelId]),
      '--json',
      '--ephemeral',
      '--ignore-user-config',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--disable',
      'shell_tool',
      '--disable',
      'unified_exec',
      '--enable',
      'skip_host_skill_discovery',
      '--output-schema',
      'reply.json',
      '-',
    ],
    { cwd, env, detached: !IS_WINDOWS },
  )
  const cancel = () => killTree(child.pid, 'SIGKILL')
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    const status = new Promise<number | null>((resolve, reject) => {
      child.once('error', () => reject(new Error(strings().models.account.codexLogin)))
      child.once('close', resolve)
    })
    child.stderr.resume()
    child.stdin.on('error', () => child.stdin.destroy())
    child.stdin.end(prompt)
    let output = ''
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      output += chunk
    })
    const code = await status
    signal?.throwIfAborted()
    let reply = ''
    let usage: z.infer<typeof Usage> | undefined
    for (const line of output.split('\n').filter(Boolean)) {
      const event = Event.safeParse(JSON.parse(line))
      if (!event.success) continue
      const data = event.data
      if (data.type === 'turn.failed') throw new Error(strings().models.account.codexReply)
      if (data.type === 'item.completed') reply = data.item.text
      if (data.type === 'turn.completed') usage = data.usage
    }
    if (code !== 0 || !reply || !usage) throw new Error(strings().models.account.codexReply)
    return { reply, usage }
  } finally {
    signal?.removeEventListener('abort', cancel)
  }
}

async function codexEnvironment() {
  const env: NodeJS.ProcessEnv = { PATH: (await loginShellPath()) || process.env.PATH }
  for (const name of [
    'HOME',
    'USER',
    'LANG',
    'TMPDIR',
    'SystemRoot',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
    'HTTPS_PROXY',
    'HTTP_PROXY',
    'NO_PROXY',
  ]) {
    if (process.env[name]) env[name] = process.env[name]
  }
  return env
}
