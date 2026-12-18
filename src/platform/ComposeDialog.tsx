import { useState } from 'react'
import { DELEGATION_ATTACHMENTS_MAX, DELEGATION_TITLE_MAX } from '../../shared/platform/delegation'
import { strings } from '../../shared/strings'
import { Icon } from '../ui/Icon'
import { Dialog } from '../ui/Dialog'
import { BotAvatar } from '../bot/BotAvatar'
import type { BotCard } from '../../shared/platform/botCard'
import type { PlatformHandle } from './usePlatform'

interface Props {
  platform: PlatformHandle
  bots: BotCard[]
  target: { userId: string; userName: string; botId: string | null }
  onClose: () => void
}

/** 发起委派：目标 Bot 从头像 chips 里选，不选落对方的接收 Bot；标题、说明、附件、截止时间。 */
export function ComposeDialog({ platform, bots, target, onClose }: Props) {
  const words = strings().platform.compose
  const errors = strings().platform.errors
  const view = platform.state.view
  const [toBotId, setToBotId] = useState<string>(target.botId ?? '')
  const [title, setTitle] = useState('')
  const [instruction, setInstruction] = useState('')
  const [deadline, setDeadline] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  const submit = async () => {
    setError('')
    setBusy(true)
    try {
      const attachments = await Promise.all(
        [...files].map(async (file) => ({ name: file.name, data: new Uint8Array(await file.arrayBuffer()) })),
      )
      await platform.sendDelegation({
        toUserId: target.userId,
        toBotId: toBotId || null,
        title: title.trim(),
        instruction: instruction.trim(),
        attachments,
        deadlineAt: deadline ? new Date(deadline).toISOString() : null,
      })
      setSent(true)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setBusy(false)
    }
  }

  const pickFiles = (picked: FileList | null) => {
    if (!picked) return
    const list = [...picked]
    if (list.length > DELEGATION_ATTACHMENTS_MAX) {
      setError(errors.tooManyFiles(DELEGATION_ATTACHMENTS_MAX))
      return
    }
    setFiles(list)
    setError('')
  }

  return (
    <Dialog labelledBy="compose-title" onClose={onClose} className="w-[min(540px,94vw)] rounded-xl bg-canvas p-5">
      <h2 id="compose-title" className="flex items-center gap-2 text-lg font-semibold">
        {target.userName}
        <Icon name="chevron" size={15} className="text-soft" />
        {bots.find((card) => card.platformBotId === toBotId)?.name ?? strings().platform.exposure.receivingTag}
      </h2>
      {sent ? (
        <p className="py-8 pb-4 text-center text-md text-soft">{words.sent}</p>
      ) : (
        <>
          <div className="mt-4">
            <p className="mb-1.5 text-xs font-medium text-soft">
              {words.targetBot} <span className="font-normal">· {words.targetHint}</span>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {bots.map((card) => {
                const on = card.platformBotId === toBotId
                return (
                  <button
                    key={card.platformBotId}
                    aria-pressed={on}
                    onClick={() => setToBotId(on ? '' : card.platformBotId)}
                    className={`flex h-8 items-center gap-2 rounded-full pr-3 pl-1 text-sm ${
                      on ? 'bg-accent/10 shadow-ring' : 'bg-surface shadow-ring'
                    }`}
                  >
                    <BotAvatar
                      bot={{ ...card, id: card.localBotId, avatar: undefined, outfit: undefined }}
                      size={24}
                      animated={false}
                    />
                    {card.name}
                    {on ? (
                      <span className="grid size-3.5 place-items-center rounded-full bg-accent text-white">
                        <Icon name="check" size={10} />
                      </span>
                    ) : (
                      <Icon name="plus" size={13} className="text-muted" />
                    )}
                  </button>
                )
              })}
            </div>
          </div>
          <label className="mt-3.5 block">
            <span className="mb-1.5 block text-xs font-medium text-soft">{words.titleField}</span>
            <input
              value={title}
              maxLength={DELEGATION_TITLE_MAX}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={words.titlePlaceholder}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-md outline-none placeholder:text-muted"
            />
          </label>
          <label className="mt-3 block">
            <span className="mb-1.5 block text-xs font-medium text-soft">
              {words.instruction} <span className="font-normal">· {words.instructionPlaceholder}</span>
            </span>
            <textarea
              value={instruction}
              onChange={(event) => setInstruction(event.target.value)}
              rows={4}
              className="w-full resize-none rounded-md border border-line bg-surface px-3 py-2 text-md leading-relaxed outline-none"
            />
          </label>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-soft">{words.deadline}</span>
              <span className="flex h-9.5 items-center gap-2 rounded-md border border-line bg-surface px-2.5">
                <Icon name="clock" size={14} className="shrink-0 text-soft" />
                <input
                  type="datetime-local"
                  value={deadline}
                  onChange={(event) => setDeadline(event.target.value)}
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none"
                />
                {deadline && (
                  <button
                    type="button"
                    onClick={() => setDeadline('')}
                    className="shrink-0 rounded-full px-1.5 py-0.5 text-xs text-muted"
                  >
                    {words.deadlineClear}
                  </button>
                )}
              </span>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-soft">{words.attachments}</span>
              <span className="flex h-9.5 items-center gap-2 rounded-md border border-line border-dashed px-2.5 text-sm text-soft">
                <Icon name="clip" size={14} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">
                  {files.length > 0
                    ? strings().platform.compose.attachmentsJoin(files.map((file) => file.name))
                    : words.attachments}
                </span>
                <input type="file" multiple onChange={(event) => pickFiles(event.target.files)} className="sr-only" />
                <span className="shrink-0 font-medium text-accent">{words.attachmentsPick}</span>
              </span>
            </label>
          </div>
          {error && <p className="mt-3 rounded-card bg-danger/10 p-2.5 text-sm text-danger">{error}</p>}
          <div className="mt-4 flex items-center justify-between gap-3">
            <p className="text-xs text-muted">{view?.connection.kind === 'online' ? '' : words.offlineNote}</p>
            <div className="flex items-center gap-2">
              <button onClick={onClose} className="h-8.5 rounded-full px-3.5 text-sm text-soft">
                {strings().ui.cancel}
              </button>
              <button
                onClick={() => void submit()}
                disabled={busy || !title.trim() || !instruction.trim()}
                className="h-8.5 rounded-full bg-ink px-5 text-sm font-medium text-white aria-disabled:opacity-40 active:scale-99"
              >
                {busy ? words.sending : words.send}
              </button>
            </div>
          </div>
        </>
      )}
    </Dialog>
  )
}
