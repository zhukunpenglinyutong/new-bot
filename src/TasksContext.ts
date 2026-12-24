import { createContext, useContext } from 'react'
import type { AppBridge, TaskView } from '../shared/bridge'
import type { Collaboration } from '../shared/collaboration'
import type { TaskProcess } from '../shared/taskProcess'

/** Every bot's tasks as the renderer knows them: for a task's card in any chat, the island and its live view in the panel. */
export interface Tasks {
  taskOf: (botId: string, taskId: string) => TaskView | undefined
  processOf: (botId: string, taskId: string) => TaskProcess | undefined // undefined until it was read or took a step
  collaborations?: Collaboration[]
  answerCollaboration?: AppBridge['answerCollaboration']
  reviewRoutineReports?: AppBridge['reviewRoutineReports']
  taskConclusion: AppBridge['taskConclusion']
  mainModel: string | null // what a task without a model of its own runs on
  runningLimit: number // how many run at once; the rest wait
  amend?: AppBridge['amendTask']
  stop: (botId: string, taskId: string) => void
}

export const TasksContext = createContext<Tasks | null>(null)

export function useTasks(): Tasks {
  const value = useContext(TasksContext)
  if (!value) throw new Error('useTasks needs a <TasksContext> above it')
  return value
}

export function useCollaborations() {
  return useContext(TasksContext)?.collaborations ?? []
}

export function useChatCollaborations(botId: string) {
  const sent = useCollaborations().filter((item) => item.from === botId)
  const receipts = new Map<number, Collaboration[]>()
  for (const item of sent) {
    const group = receipts.get(item.sourceSeq)
    if (group) group.push(item)
    else receipts.set(item.sourceSeq, [item])
  }
  const pending = sent.filter((item) => item.status === 'pending' || item.status === 'review')
  return { receipts, pending }
}
