import type { Experimental_Steering, ToolSet } from 'ai'
import { strings } from '../shared/strings'
import { ProcessStopError } from './processTree'

export interface ActiveTask {
  controller: AbortController
  steering: Experimental_Steering
  processes: Set<Promise<unknown>>
  unconfirmed: Promise<void>[]
}

export function guardedTools(
  active: ActiveTask,
  tools: ToolSet,
  commandStopFailed: (toolCallId: string) => void,
  canRun: () => boolean,
): ToolSet {
  function guard(name: string, tool: ToolSet[string]): ToolSet[string] {
    const execute = tool.execute
    if (!execute) return tool
    return {
      ...tool,
      execute(input, options) {
        if (!canRun()) throw new Error(strings().harness.tasks.changed)
        const result = execute(input, options)
        if ((name === 'run_command' || name === 'run_coding_agent') && result instanceof Promise) {
          const tracked = result.catch((error: unknown) => {
            if (error instanceof ProcessStopError) {
              active.unconfirmed.push(error.exited)
              if (name === 'run_command') commandStopFailed(options.toolCallId)
              active.controller.abort(error)
            }
            throw error
          })
          active.processes.add(tracked)
          return tracked.finally(() => active.processes.delete(tracked))
        }
        return result
      },
    }
  }
  return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, guard(name, tool)]))
}
