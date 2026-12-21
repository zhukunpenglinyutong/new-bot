import { MAIN_BOT_ID } from '../shared/bot'
import { TASK_AMENDMENT_MAX_CHARS } from '../shared/bridge'
import { strings } from '../shared/strings'
import type { Store } from './store'
import type { TaskRunner } from './tasks'
import type { EntryInput, Task } from './types'

export type TaskControl =
  | { kind: 'stop'; taskId: string; title: string }
  | { kind: 'restrict' | 'amend'; taskId: string; title: string; botId: string; revision: number; text: string }
  | { kind: 'confirm' }

export function taskControl(
  botId: string,
  input: EntryInput,
  unfinished: Task[],
  hasPendingInput = false,
): TaskControl | undefined {
  if (input.kind !== 'user' || input.quote || input.miniApp || input.attachments?.length) return
  const text = input.text.trim()
  if (input.text.length > TASK_AMENDMENT_MAX_CHARS) return
  const command = text.replace(/[。.!！]+$/u, '').trim()
  const title = stopRequest(command)
  const isRestriction = restriction(command)
  if (title === undefined && !isRestriction && !amendment(command)) return
  if (!title && hasPendingInput) return { kind: 'confirm' }

  const visible = unfinished.filter(
    (task) => task.requestedBy === botId || task.botId === botId || botId === MAIN_BOT_ID,
  )
  const candidates = title ? visible.filter((task) => task.title === title) : visible
  const [task] = candidates
  if (
    candidates.length !== 1 ||
    !task ||
    task.isStopRequested ||
    task.requestedBy !== botId ||
    (!title && task.source.kind === 'routine')
  )
    return title !== undefined || isRestriction ? { kind: 'confirm' } : undefined
  if (title !== undefined) return { kind: 'stop', taskId: task.id, title: task.title }
  return {
    kind: isRestriction ? 'restrict' : 'amend',
    taskId: task.id,
    title: task.title,
    botId: task.botId,
    revision: task.amendments?.length ?? 0,
    text,
  }
}

export function applyTaskControl(
  botId: string,
  input: EntryInput | undefined,
  waiting: { control?: TaskControl; inputs: EntryInput[] } | undefined,
  store: Store,
  tasks: TaskRunner,
) {
  if (input?.kind !== 'user') return { input, control: waiting?.control }
  const hasPendingInput = waiting?.inputs.some((entry) => entry.kind === 'user') ?? false
  const request = taskControl(botId, input, store.unfinishedTasks(), hasPendingInput)
  const control: TaskControl | undefined =
    hasPendingInput && (waiting?.control || request) ? { kind: 'confirm' } : request
  if (request?.kind === 'stop') tasks.stop(request.taskId)
  else if (request?.kind === 'restrict') tasks.amend(request.botId, request.taskId, request.text, request.revision)
  else return { input, control }
  const words = strings().harness.chat
  const taskNotice = request.kind === 'stop' ? words.stopRequested(request.title) : words.updateRecorded(request.title)
  return { input: { ...input, appliedToTask: request.taskId }, control, taskNotice }
}

function stopRequest(command: string): string | undefined {
  const [first, extra, ...rest] = command.replace(/^等等[，,]\s*/u, '').split(/[，,]\s*/u)
  if (rest.length || (extra !== undefined && !restriction(extra))) return
  const phrase = first
    .trim()
    .replace(/^请/u, '')
    .replace(/^(?:立即|马上|先)/u, '')
  if (
    /^(?:停|停一下|停下吧|停止任务|停下任务|取消任务|别做了|不要做了|不用做了|(?:please )?stop (?:the )?task)$/iu.test(
      phrase,
    )
  )
    return ''
  const match =
    /^(?:停下|停止|停掉|停一下)\s*(.*)$/u.exec(phrase) ??
    /^把(.+?)(?:停下|停掉|停止)$/u.exec(phrase) ??
    /^(.+?)先停下$/u.exec(phrase) ??
    /^(?:别|不要|不用)(?:再)?做(.*?)了$/u.exec(phrase) ??
    /^(.+?)(?:不用做了|别做了|不要做了)$/u.exec(phrase) ??
    /^(?:please )?(?:stop|cancel the task)(?: (.+))?$/iu.exec(phrase)
  if (!match) return
  const title = match[1]?.trim() ?? ''
  return title.replace(/^「(.+)」$/u, '$1')
}

function restriction(command: string) {
  return (
    /^(?:请)?(?:先)?(?:不要|别|不许)(?:再)?(?:(?:写|写入|生成|创建|修改|删除|覆盖)(?:文件)?|发布|发送|提交|推送|执行命令)了?$/u.test(
      command,
    ) || /^(?:please )?(?:do not|don't) (?:write files?|publish|send|commit|push)$/iu.test(command)
  )
}

function amendment(command: string) {
  if (/[?？\n]|哪|什么|是否|要不要|能否|吗|呢/u.test(command)) return false
  return (
    /^(?:改要求|update task)[:：]\s*\S/iu.test(command) ||
    /^(?:请)?(?:改用|改成|换成|改为)\s*(?:「[^「」]+」|[\p{L}\p{N}._-]+\s*(?:方案|格式|版))$/u.test(command)
  )
}
