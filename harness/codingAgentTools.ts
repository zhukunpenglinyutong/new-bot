import fs from 'node:fs'
import { type ToolSet, tool } from 'ai'
import { z } from 'zod'
import { MESSAGE_MAX_CHARS } from '../shared/limits'
import type { Limits } from '../shared/limits'
import { strings } from '../shared/strings'
import type { TaskAgent } from '../shared/taskProcess'
import { type CliEvent, EFFORTS } from './codingAgentCli'
import type { CodingAgentName, CodingAgents } from './codingAgents'
import { describeError } from './describeError'
import { clip } from './textWindow'
import type { Workspace } from './workspace'

const CONCLUSION_MARGIN_MS = 2 * 60_000 // left to the task once the agent is stopped, to write its conclusion
const MIN_RUN_MS = 60_000
const ACTION_CHARS = 30
// an alias (opus), a full name (claude-opus-5-5), a provider's (anthropic/claude-opus-5-5), a window (opus[1m])
const MODEL = /^\w[\w.:/@[\]-]{0,99}$/

/** What a task learns of the coding agent it runs, as it goes, for its live view. */
export interface AgentProgress {
  onAgent: (agent: TaskAgent) => void // it started; again when it names its session or its model
  onEvent: (event: CliEvent) => void
  onOutput: () => void // it printed something: a sign it is alive
  onEnd: (error: string | null) => void // it and the processes it started have all ended
}

interface CodingAgentContext {
  installed: CodingAgentName[]
  run: CodingAgents['run']
  workspace: Workspace
  limits: Limits
  deadline: () => number // when the task times out, in epoch milliseconds; read as the agent starts, since a task waiting on the platform's sender pauses its clock
  onStatus: (text: string) => void
  progress: AgentProgress
}

/** run_coding_agent, for tasks: hands a coding job to Claude Code, Codex… on this computer. None installed, no tool. */
export function codingAgentTools({
  installed,
  run,
  workspace,
  limits,
  deadline,
  onStatus,
  progress,
}: CodingAgentContext): ToolSet {
  const [first, ...rest] = installed
  if (!first) return {}
  const withEffort = installed.filter(({ canSetEffort }) => canSetEffort).map(({ id }) => id)
  return {
    run_coding_agent: tool({
      description:
        '把一件编程的活交给这台电脑上的编程 Agent（Claude Code、Codex 这类命令行）：它在 dir 里自己读代码、改文件、执行命令，做完返回它的回答、sessionId 和它干活的目录 dir。它看不到任务说明，prompt 要写成完整的说明。',
      inputSchema: z.object({
        agent: z
          .enum([first.id, ...rest.map(({ id }) => id)])
          .describe(`用哪个：${[first, ...rest].map(({ id, name }) => `${id}（${name}）`).join('、')}`),
        prompt: z
          .string()
          .min(1)
          .max(MESSAGE_MAX_CHARS)
          .describe('给它的完整说明：目标、要改哪里、怎么验收、不许碰什么'),
        dir: z
          .string()
          .min(1)
          .default('.')
          .describe('它在哪个目录里干活：仓库或项目的绝对路径（~ 是用户主目录）；不填是本地资料库'),
        sessionId: z
          .string()
          .regex(/^\w[\w.:-]{0,199}$/)
          .optional()
          .describe('接着之前的会话做：填上次返回的 sessionId，dir 也填上次的；不填开新会话'),
        model: z
          .string()
          .regex(MODEL)
          .optional()
          .describe(
            '用哪个模型，照这个编程 Agent 自己的写法（Claude Code 是 opus、sonnet 或完整的模型名）；不填用它自己设的默认模型。任务说明要求了模型就填在这里',
          ),
        effort: z
          .enum(EFFORTS)
          .optional()
          .describe(`思考强度；不填用它自己设的默认。只有这些能填：${withEffort.join('、') || '没有'}`),
      }),
      execute: async ({ agent, prompt, dir, sessionId, model, effort }, { abortSignal }) => {
        const cwd = workspace.locate(dir)
        if (!fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`目录不存在：${dir}`)
        const timeoutMs = deadline() - Date.now() - CONCLUSION_MARGIN_MS
        if (timeoutMs < MIN_RUN_MS)
          throw new Error('任务快到时间上限了，来不及再跑编程 Agent：把已经做完的写进结论，剩下的在结论里说明')
        const chosen = installed.find(({ id }) => id === agent)
        const name = chosen?.name ?? agent
        if (effort && !chosen?.canSetEffort)
          throw new Error(
            `${name} 不能指定思考强度：去掉 effort 再交给它，或者换一个能指定的（${withEffort.join('、') || '没有'}）`,
          )
        let shown: TaskAgent = { id: agent, name, model: model ?? null, sessionId: sessionId ?? null, dir: cwd }
        progress.onAgent(shown)
        onStatus(strings().harness.codingAgents.started(name))
        const onEvent = (event: CliEvent) => {
          progress.onEvent(event)
          if (event.kind === 'action')
            onStatus(strings().harness.codingAgents.action(name, clip(event.text, ACTION_CHARS)))
          if (event.kind === 'session') {
            shown = { ...shown, sessionId: event.id, model: event.model ?? shown.model }
            progress.onAgent(shown)
          }
        }
        try {
          const outcome = await run({
            agentId: agent,
            prompt,
            cwd,
            sessionId: sessionId ?? null,
            model,
            effort,
            timeoutMs,
            maxChars: limits.readWindowChars,
            abortSignal,
            onEvent,
            onOutput: progress.onOutput,
          })
          progress.onEnd(null)
          return { ...outcome, dir: cwd }
        } catch (error) {
          progress.onEnd(describeError(error).message)
          throw error
        }
      },
    }),
  }
}
