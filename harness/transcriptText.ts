import type { ModelMessage } from 'ai'
import type { Entry } from '../shared/bridge'
import { askOf } from '../shared/decisions'
import { taskCardOf } from '../shared/taskCard'
import { withAttachments } from './attachments'
import { clip } from './textWindow'
import type { HarnessState } from './types'
import type { Workspace } from './workspace'

/** Transcript → chat messages. A tool record becomes a one-line note: the model knows what it did, without the output. */
export function toMessages(
  transcriptId: string,
  entries: Entry[],
  state: HarnessState,
  workspace: Workspace,
): ModelMessage[] {
  return entries.flatMap((e): ModelMessage[] => {
    switch (e.kind) {
      case 'unsent':
        return []
      case 'user': {
        const notes = [
          e.appliedToTask &&
            `（系统已将这条停令或更正交给任务 [${e.appliedToTask}]，核对任务状态，不要重复执行或重开任务）`,
          e.quote && `（用户在回复 ${transcriptId}#${e.quote.seq} 这条消息，它的开头是：「${e.quote.text}」）`,
          e.miniApp &&
            (e.miniApp.isSentByApp
              ? `（这条是用户在小程序「${e.miniApp.name}」[${e.miniApp.id}] 里点按钮发出的）`
              : `（用户发这条消息时开着小程序「${e.miniApp.name}」[${e.miniApp.id}] v${e.miniApp.version}）`),
        ]
        const text = [...notes.filter(Boolean), e.text].join('\n')
        return [{ role: 'user', content: e.attachments ? withAttachments(workspace, text, e.attachments) : text }]
      }
      case 'bot':
        return [{ role: 'assistant', content: e.text }]
      case 'from-bot':
        return [
          {
            role: 'user',
            content: `（来自 Bot「${state.bots[e.from]?.name ?? e.from}」的委托，不是用户本人）\n${e.text}`,
          },
        ]
      case 'routine':
        return [{ role: 'user', content: `（例行任务「${e.name}」到点了，不是用户本人发的）\n${e.text}` }]
      case 'task-result':
        return [
          {
            role: 'user',
            content: `（${e.isRoutine ? '例行任务' : '任务'}「${e.title}」[${e.taskId}] ${e.status === 'done' ? '完成了' : '失败了'}，这是任务交回的结论，不是用户发的；过程从 ${e.taskId}#1 开始，可以用 read_history 打开）\n${e.text}`,
          },
        ]
      case 'skill-answer': {
        const target = e.botId === transcriptId ? '你' : `「${state.bots[e.botId]?.name ?? e.botId}」[${e.botId}]`
        return [{ role: 'user', content: `（系统记录，不是用户发的）用户${skillAnswerNote(e, target)}` }]
      }
      case 'duty-answer': {
        const target = e.botId === transcriptId ? '你' : `「${state.bots[e.botId]?.name ?? e.botId}」[${e.botId}]`
        return [{ role: 'user', content: `（系统记录，不是用户发的）用户${dutyAnswerNote(e, target)}` }]
      }
      case 'ask-ignored':
        return [
          {
            role: 'user',
            content: `（系统记录，不是用户发的）${e.isAutomatic ? '系统' : '用户'}${ignoredNote(e, transcriptId)}`,
          },
        ]
      case 'file-edit':
        return [{ role: 'user', content: `（系统记录，不是用户发的）用户${fileEditNote(e.path)}` }]
      case 'tool':
        return [{ role: 'user', content: `（系统记录，不是用户发的）你${toolNote(e)}` }]
      default:
        return e satisfies never
    }
  })
}

/** An entry as plain text, for transcripts the model reads as text: a message's own, or a one-line note of a record. */
export function entryText(entry: Entry): string {
  if (entry.kind === 'unsent') return '一条排队消息未送达。'
  if ('text' in entry) return entry.text
  switch (entry.kind) {
    case 'tool':
      return toolNote(entry)
    case 'skill-answer':
      return skillAnswerNote(entry, ` ${entry.botId}`)
    case 'duty-answer':
      return dutyAnswerNote(entry, ` ${entry.botId} `)
    case 'ask-ignored':
      return ignoredNote(entry)
    case 'file-edit':
      return fileEditNote(entry.path)
    default:
      return entry satisfies never
  }
}

const NOTE_FIELD_CHARS = 200
const shorten = (text: string) => (text.length > NOTE_FIELD_CHARS ? `${clip(text, NOTE_FIELD_CHARS)}…` : text)

/** A tool record as one line for the model: what was called and how it went, without the output itself. */
function toolNote(entry: Extract<Entry, { kind: 'tool' }>): string {
  const proposal = entry.name === 'propose_duty' && askOf(entry)
  if (proposal && proposal.kind === 'duty')
    return `用 propose_duty 为 [${proposal.offer.botId}] 提出了职责草稿，需用户确认才生效：${JSON.stringify(proposal.offer.plan)}`
  const args = shorten(JSON.stringify(entry.input ?? {}))
  const card = taskCardOf(entry)
  if (card && card.name !== 'start_task')
    return `调用 ${entry.name}（参数 ${args}）时只展示确认卡，未直接执行；以任务最新状态为准。`
  const { output } = entry
  if (typeof output === 'object' && output !== null && 'error' in output)
    return `调用 ${entry.name} 失败（参数 ${args}）：${shorten(String(output.error))}`
  if (output === undefined) return `调用了 ${entry.name}（参数 ${args}）`
  const size = typeof output === 'string' ? output.length : JSON.stringify(output).length
  return `调用了 ${entry.name}（参数 ${args}），当时拿到了 ${size} 字的结果（这里不再重复原文）`
}

/** How the user answered an install card, said of the bot the skills went to. */
const skillAnswerNote = (entry: Extract<Entry, { kind: 'skill-answer' }>, target: string) =>
  entry.names.length
    ? `在确认卡上点了「装上」：技能 ${entry.names.join('、')} 已经装给${target}，现在就能用；卡上别的没勾，没有装。`
    : '在确认卡上点了「不装」：卡上的技能一个都没有装。'

/** How the user answered a duty card, said of the bot whose duty it is. */
const dutyAnswerNote = (entry: Extract<Entry, { kind: 'duty-answer' }>, target: string) =>
  entry.isAccepted
    ? `在职责卡上点了「定下来」：${target}的职责改成了卡上那一版，从现在起照它做。`
    : '在职责卡上点了「先不定」：职责没改。问问用户哪里不对，改好了再出一张。'

function ignoredNote(entry: Extract<Entry, { kind: 'ask-ignored' }>, transcriptId = '') {
  const ref = `${transcriptId}#${entry.ask}`
  if (entry.isAutomatic) return `已自动收起 ${ref} 的选项。收起不代表用户选择或授权，以用户原话为准。`
  return `忽略了你在 ${ref} 放到他面前的那件事：没有选，也不用再等他；除非情况变了，别再问同一件。`
}

/** How the user changed a file of the library in the app, without the text itself. */
const fileEditNote = (file: string) =>
  `在资料库里改了 ${file} 并保存了。之后要用它，先用 read_file 读现在的内容，别照你记得的旧内容写；要整篇重写前先问用户，别把用户的修改覆盖掉。`

/** Who wrote an entry, for transcripts the model reads as plain text (summaries, search results). */
export function speaker(entry: Entry, state: HarnessState, botName: string): string {
  switch (entry.kind) {
    case 'unsent':
      return '系统'
    case 'ask-ignored':
      return entry.isAutomatic ? '系统' : '用户'
    case 'user':
    case 'skill-answer':
    case 'duty-answer':
    case 'file-edit':
      return '用户'
    case 'bot':
      return botName
    case 'from-bot':
      return `委托自 ${state.bots[entry.from]?.name ?? entry.from}`
    case 'routine':
      return `例行任务「${entry.name}」`
    case 'task-result':
      return `任务「${entry.title}」`
    case 'tool':
      return '工具'
    default:
      return entry satisfies never
  }
}
