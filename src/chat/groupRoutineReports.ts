import { REPORT_REVIEW_LIMIT } from '../../shared/bridge'
import { calendarDay, clockLabel } from '../../shared/timezone'
import type { Message } from './chatMessages'

type Result = Extract<Message, { kind: 'task-result' }>
type Report = NonNullable<Result['report']>

export function groupRoutineReports(messages: Message[]): Message[] {
  const grouped: Message[] = []
  for (let index = 0; index < messages.length; ) {
    const first = messages[index]
    const report = reportAt(messages, index)
    if (first.kind !== 'task-result' || !report) {
      grouped.push(first)
      index++
      continue
    }
    let last = report
    const replies = [report.replySeq]
    let end = index + 2
    while (report.kind === 'unchanged' || replies.length < REPORT_REVIEW_LIMIT) {
      const next = reportAt(messages, end)
      if (!next || next.kind !== report.kind || !areConsecutive(last, next)) break
      last = next
      replies.push(next.replySeq)
      end += 2
    }
    if (report.kind === 'review') {
      const before = reportAt(messages, index - 2)
      const after = reportAt(messages, end)
      const canGroup =
        replies.length > 1 ||
        (before?.kind === 'unchanged' && areConsecutive(before, report)) ||
        (after?.kind === 'unchanged' && areConsecutive(report, after))
      grouped.push(canGroup ? { ...first, reviewSeqs: replies } : first, ...messages.slice(index + 1, end))
    } else if (replies.length === 1) {
      grouped.push(first, messages[index + 1])
    } else {
      const until = calendarDay(report.at) === calendarDay(last.at) ? clockLabel(last.at) : last.time
      grouped.push({
        kind: 'unchanged',
        title: report.title,
        taskId: first.taskId,
        time: first.time === last.time ? first.time : `${first.time} – ${until}`,
        count: replies.length,
        items: messages.slice(index, end),
      })
    }
    index = end
  }
  return grouped
}

function reportAt(messages: Message[], index: number): Result['report'] {
  const result = messages[index]
  const reply = messages[index + 1]
  if (result?.kind !== 'task-result' || reply?.kind !== 'bot' || reply.seq !== result.report?.replySeq) return
  if (result.report?.kind !== 'kept') return result.report
}

function areConsecutive(left: Report, right: Report) {
  return left.routineId === right.routineId && left.title === right.title && right.replySeq === left.replySeq + 2
}
