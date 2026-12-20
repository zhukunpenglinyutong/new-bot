import type { Entry } from '../shared/bridge'
import { checkDutyVersion } from '../shared/decisions'
import { withTaskCard } from '../shared/taskCard'
import { withRoutineReport } from './routineReports'
import type { Task } from './types'

export function chatHistory(
  entries: Entry[],
  botId: string,
  legacyThrough: number,
  dutyVersion: (botId: string) => number | undefined,
  taskOf: (taskId: string) => Task | undefined,
): Entry[] {
  return entries.flatMap((entry, index): Entry | Entry[] => {
    if (entry.kind === 'bot') {
      const previous = entries[index - 2]
      if (previous?.kind === 'task-result' || previous?.kind === 'user') return entry
      return withRoutineReport(botId, entries[index - 1], entry, taskOf)
    }
    if (entry.kind === 'user' && !entry.quote && entry.seq <= legacyThrough) return { ...entry, isLegacyReply: true }
    return withTaskCard(checkDutyVersion(entry, dutyVersion)) ?? []
  })
}
