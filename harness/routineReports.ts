import type { Entry } from '../shared/bridge'
import type { Task } from './types'

const INTRO = /^(?:(?:本轮|本次|此次)(?:巡检)?|巡检)(?:结果)?[：:]?\s*/u
const NO_CHANGE = [
  /^(?:也|且|并)?(?:没有|无|未发现)(?:任何)?(?:状态)?(?:变化|变动|更新)$/u,
  /^状态(?:没有|无)(?:变化|变动)$/u,
  /^(?:属于)?空轮$/u,
  /^no (?:new issues? or )?(?:status )?(?:changes?|updates?)(?: this (?:round|check))?$/iu,
]
const ROUTINE_DETAIL = [
  /^(?:没有|无|未发现)新增(?:\s*issues?)?$/iu,
  /^no new issues?$/iu,
  /^按规则(?:不打扰你|我不在聊天里发这条汇报)$/u,
  /^明细已写入报告文件$/u,
  /^(?:下一轮在?|下次巡检|next (?:check|run)(?: at)?)\s*(?:[01]?\d|2[0-3]):[0-5]\d$/iu,
]

export function isUnchangedReport(text: string): boolean {
  let hasNoChange = false
  for (const part of text
    .trim()
    .replace(INTRO, '')
    .split(/[，,。.;；、\n（）()]/u)) {
    const clause = part.trim()
    if (!clause) continue
    if (NO_CHANGE.some((pattern) => pattern.test(clause))) hasNoChange = true
    else if (!ROUTINE_DETAIL.some((pattern) => pattern.test(clause))) return false
  }
  return hasNoChange
}

export function withRoutineReport(
  botId: string,
  result: Entry | undefined,
  reply: Entry,
  taskOf: (id: string) => Task | undefined,
): Entry {
  if (
    result?.kind !== 'task-result' ||
    result.status !== 'done' ||
    result.isRoutine === false ||
    result.fallbackFrom ||
    result.isClipped ||
    !result.text ||
    result.text.includes('read_history') ||
    reply.kind !== 'bot' ||
    reply.seq !== result.seq + 1 ||
    !reply.text ||
    reply.fallbackFrom ||
    reply.suggestions?.length
  )
    return reply
  const { taskId, routineId } = result
  const isUnchanged = isUnchangedReport(result.text) && isUnchangedReport(reply.text)
  if (routineId) {
    if (!result.isUnchanged || !isUnchanged) return reply
    return { ...reply, routineReport: { taskId, routineId, kind: 'unchanged' } }
  }

  if (!isUnchanged && !canReview(result.text, reply.text)) return reply
  const task = taskOf(taskId)
  if (
    task?.source.kind !== 'routine' ||
    task.status !== 'done' ||
    task.requestedBy !== botId ||
    task.botId !== botId ||
    task.amendments?.length
  )
    return reply
  const identity = { taskId, routineId: task.source.routineId }
  if (isUnchanged) return { ...reply, routineReport: { ...identity, kind: 'unchanged' } }
  const cached = task.reportReview
  const kind = cached?.replySeq === reply.seq ? (cached.isUnchanged ? 'unchanged' : 'kept') : 'review'
  return { ...reply, routineReport: { ...identity, kind } }
}

const POSSIBLY_QUIET = /空轮|(?:没有|未发现|无)(?:新增|变化|状态变化|变动|更新)|no (?:new|changes?|updates?)\b/iu
const IMPORTANT =
  /[?？#]|\]\(|https?:|漏跑|补查|补齐|异常|失败|错误|中断|超时|缺口|风险|提醒|建议|评论|回复|批准|代发|跟进|需要|请|但是|不过|唯一|另外|\b(?:but|except|failed|error|missed|warning|action|sent|replied|review|pending)\b/iu

function canReview(result: string, reply: string) {
  return [result, reply].every((text) => text.length <= 1000 && POSSIBLY_QUIET.test(text) && !IMPORTANT.test(text))
}
