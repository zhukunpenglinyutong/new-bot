import { APP_SLUG } from '../../shared/appIdentity'
import { strings } from '../../shared/strings'
import type { TaskAgent, TaskProcess } from '../../shared/taskProcess'

const SECOND_MS = 1000
const startedAt = Date.now() - 60 * SECOND_MS
const after = (seconds: number) => startedAt + seconds * SECOND_MS

const AGENT: TaskAgent = {
  id: 'claude',
  name: 'Claude Code',
  model: 'claude-opus-5-5',
  sessionId: '3f9c1e2a-7b4d-4e8a-9c61-0d2b5e8f4a17',
  dir: `repos/${APP_SLUG}`,
}

const testedAt = startedAt - 25 * 60 * SECOND_MS
const testedAfter = (seconds: number) => testedAt + seconds * SECOND_MS

/** The demo's task handed to a coding agent: started a minute before the demo opened, thinking right now. */
export const DEMO_AGENT_TASK = { id: 'pr-491', startedAt, agent: AGENT, continues: 'pr-491-tests' }

/** The task before it in the same coding agent session, which it went on from. */
export const DEMO_TESTED_TASK = { id: 'pr-491-tests', startedAt: testedAt, endedAt: testedAfter(140), agent: AGENT }

/** What the demo's tasks did so far, by task id. */
export const DEMO_PROCESSES: Record<string, TaskProcess> = {
  [DEMO_AGENT_TASK.id]: {
    taskId: DEMO_AGENT_TASK.id,
    dropped: 0,
    steps: [
      { kind: 'tool', at: after(2), tool: 'run_coding_agent', target: AGENT.id, endedAt: null, error: null },
      { kind: 'thinking', at: after(4), endedAt: after(12), tokens: 3_812, isAgent: true },
      { kind: 'action', at: after(12), text: 'Bash gh pr diff 491' },
      { kind: 'action', at: after(19), text: 'Read src/sync/merge.ts' },
      { kind: 'say', at: after(27), text: strings().demo.tasks.pr491Say, isAgent: true },
      { kind: 'action', at: after(33), text: 'Grep resolveConflict' },
      { kind: 'thinking', at: after(38), endedAt: null, tokens: 15_148, isAgent: true },
    ],
  },
  [DEMO_TESTED_TASK.id]: {
    taskId: DEMO_TESTED_TASK.id,
    dropped: 0,
    steps: [
      {
        kind: 'tool',
        at: testedAfter(2),
        tool: 'run_coding_agent',
        target: AGENT.id,
        endedAt: testedAfter(135),
        error: null,
      },
      { kind: 'action', at: testedAfter(9), text: 'Bash gh pr checkout 491' },
      { kind: 'action', at: testedAfter(21), text: 'Bash npm test' },
      { kind: 'say', at: testedAfter(128), text: strings().demo.tasks.pr491TestsSay, isAgent: true },
    ],
  },
}
