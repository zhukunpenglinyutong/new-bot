import { AnimatePresence, motion } from 'motion/react'
import { type DragEvent, type ReactNode, useRef, useState } from 'react'
import type { Bot } from '../../shared/bot'
import { type AppBridge, isUnfinished, type TaskView } from '../../shared/bridge'
import type { MiniApp } from '../../shared/miniApp'
import { plainText } from '../../shared/plainText'
import type { SidebarState } from '../../shared/sidebar'
import type { SkillUploadKind } from '../../shared/skill'
import type { SendKey } from '../preferences'
import { BotAvatar } from '../bot/BotAvatar'
import type { Thread } from '../harnessState'
import { ViewingMiniApp } from '../miniApp/ViewingMiniApp'
import { type MessageFocus, useNavigation } from '../NavigationContext'
import { useChatCollaborations } from '../TasksContext'
import { progressOf } from '../progressOf'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import type { MenuEntry } from '../ui/ContextMenu'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { EASE_SHARP, ENTER } from '../ui/motion'
import { ELAPSED_REFRESH_MS, elapsedLabel } from '../elapsedLabel'
import { taskProgressLabel } from '../taskProgressLabel'
import { type Decisions, useDecisions } from '../useDecisions'
import { useKeyDown } from '../ui/useKeyDown'
import { useNow } from '../ui/useNow'
import { useStickToBottom } from '../ui/useStickToBottom'
import { chatMessages, type Message } from './chatMessages'
import { Composer } from './Composer'
import { MentionContext } from './MentionContext'
import { MessageList } from './MessageList'
import { SelectBar } from './SelectBar'
import { type Selection, type SelectionEvent, selectableMessages, selectionOf } from './selection'
import { ShareDialog } from './ShareDialog'
import { type DraftChange, type Drafts, fillWith, recoverReply, switchDraft, useDraft } from './drafts'
import type { StreamedReplies } from './streamedReplies'
import { strings } from '../../shared/strings'
import { asleepOf } from '../asleep'

interface Props {
  bot: Bot
  sidebar: SidebarState // its bots resolve [name](bot:id) mentions in replies; an @ in the message box offers them
  thread: Thread
  focus?: MessageFocus // jumped to from chat search: scroll to it, flash row, and highlight terms
  streamedReplies: StreamedReplies
  bubbleColor?: string // fills the user's bubbles; without one they are ink
  sendKey: SendKey
  attachmentUrl: (path: string) => string
  onPickChatImage?: AppBridge['pickChatImage']
  onOpenFile: (path: string) => void // a file a reply links to, in the library
  onSend: (text: string, files: File[], quoteSeq: number | null, onFailure?: () => void) => boolean
  onStopReply: () => void
  onDelete: (seqs: number[]) => void
  thumbUrl: (app: MiniApp) => string
  viewing: MiniApp | undefined // the mini app of this bot open now: what a message sent now is about
  drafts: Drafts
  island: (decisions: Decisions) => ReactNode // at the top of the chat; what waits on the user is shown on it
  isPanelOpen: boolean
  onTogglePanel: () => void
  onIgnoreAsk: (seq: number, isIgnored: boolean) => Promise<boolean> // false: it failed, and the chat says why
  onUploadSkill?: (kind: SkillUploadKind) => void // absent on a device: skills are uploaded on the computer
  header?: ReactNode
}

/** A mention clicked in `from`'s chat, scrolled to `scrollTop`, that opened `to`. */
interface Jump {
  from: string
  to: string
  scrollTop: number
}

export function ChatView({
  bot,
  sidebar,
  thread,
  focus,
  streamedReplies,
  bubbleColor,
  sendKey,
  attachmentUrl,
  onPickChatImage,
  onOpenFile,
  onSend,
  onStopReply,
  onDelete,
  thumbUrl,
  viewing,
  drafts,
  island,
  isPanelOpen,
  onTogglePanel,
  onIgnoreAsk,
  onUploadSkill,
  header,
}: Props) {
  const words = strings().chat.view
  const draft = useDraft(drafts, bot.id)
  const editDraft = (change: DraftChange) => drafts.edit(bot.id, change)
  const { openBot, openMessage, openTask } = useNavigation()
  const { receipts, pending } = useChatCollaborations(bot.id)
  const [isDraggingFiles, setIsDraggingFiles] = useState(false)
  const [jumps, setJumps] = useState<Jump[]>([]) // the mention clicks that led to this chat, latest last
  const [selection, setSelection] = useState<Selection | null>(null)
  const [deleting, setDeleting] = useState<number[] | null>(null) // asking before these messages are deleted
  const [isSharing, setIsSharing] = useState(false)
  const [shownBotId, setShownBotId] = useState(bot.id)
  if (shownBotId !== bot.id) {
    setShownBotId(bot.id)
    if (jumps.at(-1)?.to !== bot.id) setJumps([]) // opened from the sidebar, a notice, the island: no way back
    setSelection(null)
    setDeleting(null) // its seqs belong to the chat that was open
    setIsSharing(false)
  }
  const back = jumps.at(-1)
  const backBot = back && sidebar.bots.find((candidate) => candidate.id === back.from)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLDivElement>(null)
  const messages = chatMessages(thread, bot, sidebar.bots)
  const progress = progressOf(thread)
  const isAsleep = asleepOf(bot.id, thread, useNow(ELAPSED_REFRESH_MS)) !== null // opening its chat does not wake it; a message does
  const last = messages.at(-1)
  const suggestions = last?.kind === 'bot' ? last.suggestions : undefined
  const carded = new Set(messages.flatMap((message) => (message.kind === 'task' ? [message.taskId] : [])))
  // the ones it started from here show on their cards; the rest: a routine's, and ones other bots asked for
  const running = thread.panel.tasks.filter((task) => isUnfinished(task) && !carded.has(task.id))
  const selectable = selection ? selectableMessages(messages) : []
  const picked = selection ? selectable.filter((message) => selection.seqs.has(message.seq)) : []
  const pickedSeqs = picked.map((message) => message.seq)
  const dispatchSelection = (event: SelectionEvent) =>
    setSelection((current) => selectionOf(current, event, selectable))
  const addFiles = (added: File[]) => editDraft(({ files }) => ({ files: [...files, ...added] }))
  const scroll = useStickToBottom(scrollRef, bot.id)
  const decisions = useDecisions({
    botId: bot.id,
    entries: thread.entries,
    answering: thread.answering,
    onReply: (text, quoteSeq) => {
      if (!onSend(text, [], quoteSeq)) return false
      scroll.stick()
      return true
    },
    onIgnore: onIgnoreAsk,
  })

  const send = (text: string) => {
    const { quote, files } = draft
    const restore =
      quote && thread.entries.findLast((entry) => entry.seq === quote.seq)?.kind === 'tool'
        ? () => editDraft(recoverReply({ text, files, quote }))
        : undefined
    if (!onSend(text, files, quote?.seq ?? null, restore)) return false
    editDraft(() => ({ text: '', files: [], quote: null, examples: undefined }))
    scroll.stick()
    return true
  }

  const jumpTo = (botId: string) => {
    if (botId !== bot.id)
      setJumps([...jumps, { from: bot.id, to: botId, scrollTop: scrollRef.current?.scrollTop ?? 0 }])
    openBot(botId)
  }

  const goBack = (jump: Jump) => {
    setJumps(jumps.slice(0, -1))
    scroll.startNextAt(jump.scrollTop)
    openBot(jump.from)
  }

  const startQuote = (seq: number, text: string) => {
    editDraft(() => ({ quote: { seq, text } }))
    inputRef.current?.focus()
  }

  useKeyDown(selection !== null && deleting === null && !isSharing, (event) => {
    if (event.key === 'Escape' && !event.isComposing) return dispatchSelection({ kind: 'end' })
    if ((event.metaKey || event.ctrlKey) && event.key === 'a') {
      event.preventDefault()
      return dispatchSelection({ kind: 'all' })
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && picked.length > 0) setDeleting(pickedSeqs)
  })

  // text dragged within the page is left to the browser; only files from outside are taken
  const takesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')

  return (
    <main
      className="@container relative flex min-w-0 flex-1 flex-col"
      onDragOver={(event) => {
        if (!takesFiles(event)) return
        event.preventDefault()
        setIsDraggingFiles(true)
      }}
      onDragLeave={(event) => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
        setIsDraggingFiles(false)
      }}
      onDrop={(event) => {
        if (!takesFiles(event)) return
        event.preventDefault()
        setIsDraggingFiles(false)
        addFiles([...event.dataTransfer.files])
      }}
    >
      {/* window drag area over the faded top; drag regions ignore z-order, so the island and the panel button opt out with no-drag */}
      <div className="drag pointer-events-none absolute inset-x-0 top-0 h-[52px]" />
      {header}
      <IconButton
        icon={isPanelOpen ? 'panelOpen' : 'panel'}
        label={isPanelOpen ? words.hidePanel : words.showPanel}
        onClick={onTogglePanel}
        className="no-drag absolute top-3 right-3 z-[3]"
      />
      <div
        ref={scrollRef}
        data-chat-scroll=""
        data-has-header={Boolean(header) || undefined}
        className="@container-size flex-1 overflow-y-auto @max-5xl:data-has-header:mt-11"
      >
        <div className="relative mx-auto max-w-[1000px] px-6 pb-6">
          {/* top fade so messages dissolve under the floating island */}
          <div className="pointer-events-none sticky top-0 z-[1] -mb-[70px] h-[70px] bg-gradient-to-b from-canvas from-30% to-canvas/0" />
          {/* the island opens over the messages instead of pushing them down, so its slot keeps the compact height */}
          <div className="pointer-events-none sticky top-3 z-[2] mt-3 flex h-[30px] items-start justify-center">
            <div className="relative">
              {back && backBot && <BackButton bot={backBot} onClick={() => goBack(back)} />}
              {island(decisions)}
            </div>
          </div>
          <MentionContext
            value={{
              chatBotId: bot.id,
              bots: sidebar.bots,
              open: jumpTo,
              flows: thread.panel.flows,
              miniApps: thread.panel.miniApps,
              thumbUrl,
              attachmentUrl,
              pickChatImage: onPickChatImage,
              openFile: onOpenFile,
              skills: thread.panel.skills,
            }}
          >
            <MessageList
              key={bot.id}
              messages={messages}
              receipts={receipts}
              botId={bot.id}
              focus={focus}
              onRead={scroll.release}
              streamedReplies={streamedReplies}
              bubbleColor={bubbleColor}
              selection={selection}
              onQuote={startQuote}
              onSelection={dispatchSelection}
              onDelete={(seq) => setDeleting([seq])}
              onOpenAsk={decisions.show}
              onReopenAsk={(seq) => {
                void onIgnoreAsk(seq, false)
                decisions.show(seq)
              }}
            />
            <AnimatePresence>
              {isSharing && (
                <ShareDialog
                  bot={bot}
                  messages={picked}
                  bubbleColor={bubbleColor}
                  onClose={() => setIsSharing(false)}
                />
              )}
            </AnimatePresence>
          </MentionContext>
          {suggestions && !draft.examples && (
            <div className="mt-3">
              <Suggestions texts={suggestions} onPick={(text) => editDraft(fillWith(text))} />
            </div>
          )}
          {progress ? (
            <ProgressRow bot={bot} label={progress.label} since={progress.since} />
          ) : (
            running.length > 0 && <TaskProgressRow bot={bot} tasks={running} />
          )}
        </div>
      </div>

      {!selection && pending.length > 0 && (
        <button
          type="button"
          onClick={() => {
            const { sourceSeq } = pending[0]
            if (messages.some((message) => message.kind === 'user' && message.seq === sourceSeq))
              return openMessage(bot.id, sourceSeq)
            openTask(null)
          }}
          className="mx-auto mb-2 flex items-center gap-1 rounded-full bg-bubble px-3 py-1 text-xs text-accent"
        >
          <Icon name="arrowUp" size={13} />
          {strings().collaboration.reminder(pending.length)}
        </button>
      )}
      {!selection && draft.saved.length > 0 && (
        <button
          type="button"
          onClick={() => editDraft(switchDraft)}
          className="mx-auto mb-2 max-w-3/4 truncate rounded-full bg-bubble px-3 py-1 text-xs text-accent"
        >
          {words.switchDraft} · {draft.saved[0].text || draft.saved[0].files[0]?.name || draft.saved[0].quote?.text}
        </button>
      )}
      {draft.examples && !selection && (
        <div className="mx-auto mb-3 flex w-[calc(100%-48px)] max-w-[952px] items-start gap-1">
          <Suggestions texts={draft.examples} onPick={(text) => editDraft(fillWith(text))} />
          <IconButton
            icon="close"
            label={words.hideExamples}
            onClick={() => {
              editDraft(() => ({ examples: undefined }))
              inputRef.current?.focus()
            }}
          />
        </div>
      )}
      {selection ? (
        <SelectBar
          count={picked.length}
          isAll={picked.length === selectable.length}
          copyText={picked
            .map((message) =>
              words.copiedLine(message.kind === 'bot' ? bot.name : words.me, message.text || words.attachment),
            )
            .join('\n\n')}
          onSelectAll={() => dispatchSelection({ kind: 'all' })}
          onShare={() => setIsSharing(true)}
          onDelete={() => setDeleting(pickedSeqs)}
          onExit={() => dispatchSelection({ kind: 'end' })}
        />
      ) : (
        <Composer
          key={`${bot.id}:${draft.fills}`}
          initialDraft={draft.text}
          history={sentTexts(messages)}
          placeholder={placeholderOf(draft.quote !== null, isAsleep, bot.name)}
          quote={draft.quote ? plainText(draft.quote.text) : undefined}
          viewing={viewing && <ViewingMiniApp app={viewing} />}
          inputRef={inputRef}
          sidebar={sidebar}
          botId={bot.id}
          files={draft.files}
          menu={composerMenu(thread.panel.duty.version > 0, (text) => editDraft(fillWith(text)), onUploadSkill)}
          sendKey={sendKey}
          isReplying={Boolean(progress)}
          onStop={onStopReply}
          onAddFiles={addFiles}
          onRemoveFile={(index) => editDraft(({ files }) => ({ files: files.filter((_, at) => at !== index) }))}
          onCancelQuote={() => editDraft(() => ({ quote: null }))}
          onDraftChange={(text) => editDraft(() => ({ text }))}
          onSend={send}
        />
      )}
      <AnimatePresence>
        {deleting && (
          <ConfirmDialog
            title={deleting.length === 1 ? words.deleteOne : words.deleteMany(deleting.length)}
            body={deleting.length === 1 ? words.deleteOneBody(bot.name) : words.deleteManyBody(bot.name)}
            confirmLabel={words.delete}
            onConfirm={() => {
              onDelete(deleting)
              dispatchSelection({ kind: 'end' })
            }}
            onClose={() => setDeleting(null)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {isDraggingFiles && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="pointer-events-none absolute inset-3 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-ink/20 bg-canvas/85 text-md text-soft"
          >
            {words.dropToAttach}
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  )
}

/** What the user wrote in this chat, oldest first, for Up in the message box to bring back; a repeat in a row counts once. */
function sentTexts(messages: Message[]): string[] {
  return messages
    .flatMap((message) =>
      ((message.kind === 'user' && !message.sentBy) || message.kind === 'queued') && message.text.trim()
        ? [message.text]
        : [],
    )
    .filter((text, index, texts) => text !== texts[index - 1])
}

/** Examples of what to say to a bot: picking one puts it in the message box, it is not sent. */
function Suggestions({ texts, onPick }: { texts: string[]; onPick: (text: string) => void }) {
  return (
    <motion.div {...ENTER} role="group" aria-label={strings().chat.view.suggestions} className="flex flex-wrap gap-2">
      {texts.map((text) => (
        <button
          key={text}
          onClick={() => onPick(text)}
          className="min-h-[34px] rounded-full bg-surface px-3.5 py-1 text-md wrap-anywhere shadow-card"
        >
          {text}
        </button>
      ))}
    </motion.div>
  )
}

/** What the message box's plus offers besides attaching files: settle the duty, save a flow, upload a skill. */
/** A quote is replied to; a sleeping bot is woken by whatever is said. */
function placeholderOf(isQuoting: boolean, isAsleep: boolean, name: string): string {
  const words = strings().chat.view
  if (isQuoting) return words.replyPlaceholder
  return isAsleep ? words.wakePlaceholder : words.messagePlaceholder(name)
}

function composerMenu(hasDuty: boolean, fill: (text: string) => void, onUploadSkill?: (kind: SkillUploadKind) => void) {
  const words = strings().chat.composer
  const duty = strings().bot.duty
  const upload = strings().skills.upload
  const entries: MenuEntry[] = [
    { label: words.planDuty, icon: 'target', onSelect: () => fill(hasDuty ? duty.adjustStarter : duty.planStarter) },
    { label: words.saveFlow, icon: 'flow', onSelect: () => fill(words.saveFlowStarter) },
  ]
  if (!onUploadSkill) return entries
  const kinds: MenuEntry[] = [
    { label: upload.folder, icon: 'folder', onSelect: () => onUploadSkill('folder') },
    { label: upload.archive, icon: 'file', detail: upload.archiveTypes, onSelect: () => onUploadSkill('archive') },
  ]
  const uploadSkill: MenuEntry = { label: words.uploadSkill, icon: 'skill', submenu: kinds }
  return [...entries, uploadSkill]
}

/** Working row: the bot's avatar plus a shimmering line saying what it is doing, with elapsed time after a minute. */
function ProgressRow({ bot, label, since }: { bot: Bot; label: string; since: number }) {
  const elapsed = elapsedLabel(useNow(ELAPSED_REFRESH_MS) - since)
  return (
    <motion.div {...ENTER} className="mt-4 flex items-center gap-2.5 self-start pl-1" data-testid="progress">
      <BotAvatar bot={bot} size={28} />
      <span role="status" className="text-md">
        <span className="shimmer-text">{label}</span>
        {elapsed && <span className="ml-1.5 text-muted tabular-nums">{elapsed}</span>}
      </span>
    </motion.div>
  )
}

/** While the chat is quiet but tasks run in the background: what each one is doing, so the chat does not look stalled. */
function TaskProgressRow({ bot, tasks }: { bot: Bot; tasks: TaskView[] }) {
  const now = useNow(ELAPSED_REFRESH_MS)
  return (
    <motion.div {...ENTER} className="mt-4 flex items-start gap-2.5 pl-1" data-testid="task-progress">
      <BotAvatar bot={bot} size={28} />
      <div role="status" className="flex min-w-0 max-w-[600px] flex-col pt-0.5 text-md">
        <span className="shimmer-text">{strings().chat.view.tasksRunning(tasks.length)}</span>
        <ul aria-label={strings().chat.view.tasks} className="text-sm text-muted">
          {tasks.map((task) => (
            <li key={task.id} className="truncate">
              <span className="text-soft">{task.title}</span>
              <span className="ml-1.5">{taskProgressLabel(task, now)}</span>
            </li>
          ))}
        </ul>
      </div>
    </motion.div>
  )
}

/** Left of the island after a mention opened this chat: back to the chat and the spot it was clicked in. */
function BackButton({ bot, onClick }: { bot: Bot; onClick: () => void }) {
  return (
    <motion.button
      type="button"
      aria-label={strings().chat.view.backTo(bot.name)}
      title={strings().chat.view.backTo(bot.name)}
      onClick={onClick}
      initial={{ opacity: 0, x: 8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.2, ease: EASE_SHARP }}
      className="no-drag pointer-events-auto absolute top-0 right-full mr-2 flex h-[30px] items-center gap-1 rounded-full bg-black pr-[2px] pl-2 text-white shadow-pop"
    >
      <Icon name="back" size={16} />
      <span className="grid size-[26px] place-items-center rounded-full bg-white/12">
        <BotAvatar bot={bot} size={16} />
      </span>
    </motion.button>
  )
}
