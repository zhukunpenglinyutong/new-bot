import path from 'node:path'
import type { CodingAgentCli } from './codingAgentCli'
import { CODING_AGENT_CLIS } from './codingAgentClis'
import { createLocalPrograms } from './localPrograms'
import { ProcessStopError } from './processTree'
import { type CodingAgentOutcome, type CodingAgentRun, runCodingAgent } from './runCodingAgent'

/** A coding agent CLI found on this computer, as prompts name it and run_coding_agent takes it. */
export interface CodingAgentName {
  id: string
  name: string
  canSetEffort: boolean
}

interface Options {
  home: string // where the ones the user added are kept
  isExistingUser: boolean // had the app before connectors: every agent found stays added, as it was used before
}

/**
 * The coding agent CLIs on this computer (Claude Code, Codex…), looked for at start and whenever the 连接器 page opens;
 * tasks get only the ones the user added there.
 */
export function createCodingAgents({ home, isExistingUser }: Options) {
  const agents = createLocalPrograms({
    file: path.join(home, 'coding-agents.json'),
    catalog: CODING_AGENT_CLIS,
    initial: isExistingUser ? CODING_AGENT_CLIS.map(({ id }) => id) : [],
  })
  const sessionsInUse = new Set<string>()

  async function run(input: CodingAgentRun): Promise<CodingAgentOutcome> {
    const list = await agents.found()
    const match = list.find((item) => item.cli.id === input.agentId)
    if (!match)
      throw new Error(
        `这台电脑上没有装 ${input.agentId}，或者用户没把它加进连接器，能用的是：${list.map(({ cli }) => cli.id).join('、') || '没有'}`,
      )
    if (input.sessionId && sessionsInUse.has(input.sessionId))
      throw new Error(
        `会话 ${input.sessionId} 正在另一个任务里用着，两个同时接着它，它的记录会乱。等那个任务结束再接着做，或者开一个新会话`,
      )
    const held = new Set<string>()
    const hold = (id: string) => {
      held.add(id)
      sessionsInUse.add(id)
    }
    const release = () => {
      for (const id of held) sessionsInUse.delete(id)
    }
    if (input.sessionId) hold(input.sessionId)
    try {
      const outcome = await runCodingAgent(match.cli, match.path, {
        ...input,
        onEvent: (event) => {
          if (event.kind === 'session') hold(event.id)
          input.onEvent(event)
        },
      })
      release()
      return outcome
    } catch (error) {
      if (error instanceof ProcessStopError) void error.exited.then(release)
      else release()
      throw error
    }
  }

  return {
    view: agents.view,
    setAdded: agents.setAdded,
    run,
    installed: (): CodingAgentName[] => agents.installed().map(({ cli }) => nameOf(cli)),
    found: async (): Promise<CodingAgentName[]> => (await agents.found()).map(({ cli }) => nameOf(cli)),
  }
}

/** What tasks and prompts use; the 连接器 page reads `view` off the whole. */
export type CodingAgents = Pick<ReturnType<typeof createCodingAgents>, 'installed' | 'found' | 'run'>

const nameOf = ({ id, name, canSetEffort }: CodingAgentCli): CodingAgentName => ({ id, name, canSetEffort })
