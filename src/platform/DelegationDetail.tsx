import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import type { Bot } from '../../shared/bot'
import { type Delegation, isDelegationOpen } from '../../shared/platform/delegation'
import { safeName } from '../../shared/attachment'
import { strings } from '../../shared/strings'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Icon } from '../ui/Icon'
import { Pill } from '../ui/Pill'
import { useFlash } from '../ui/useFlash'
import { statusLabel, statusTone } from './delegationStatus'
import { stepsOf, whenOf } from './delegationSteps'
import { StartReceivedDelegation } from './StartDelegation'
import type { PlatformHandle } from './usePlatform'

type Box = 'sent' | 'received'

/** 委派详情：过程步进条、交付时间线、执行中确认的问答，
 * 发起方在已交付的单上验收/退回/关闭，接收方在开工前可以转派。 */

export const lineOf = (delegation: Delegation, box: Box, bots: Bot[]) => {
  const words = strings().platform.home
  const board = strings().platform.board
  const executorLocal = delegation.executorBotId?.split(':')[1]
  const executor = bots.find((bot) => bot.id === executorLocal)?.name ?? delegation.executorBotName
  const target = executor ?? delegation.toUserId
  // 「甲 → 乙（转丙）」：箭头后是原接收人，括号里是最后转到的人
  const relayed = delegation.relayFrom
    ? box === 'sent'
      ? board.relayedLine(delegation.relayFrom.userName, target)
      : board.relayedLine(`${delegation.fromUserName} → ${delegation.relayFrom.userName}`, words.you)
    : box === 'sent'
      ? `${words.you} → ${target}`
      : `${delegation.fromUserName} → ${executor ?? words.you}`
  return `${relayed} · ${whenOf(delegation.createdAt)}`
}

interface Props {
  bridge: AppBridge
  platform: PlatformHandle
  bots: Bot[]
  delegation: Delegation
  box: Box
  onOpenBot: (botId: string) => void
  onChanged: () => void
}

export function DelegationDetail({ bridge, platform, bots, delegation, box, onOpenBot, onChanged }: Props) {
  const words = strings().platform.board
  const [rejecting, setRejecting] = useState(false)
  const [reworking, setReworking] = useState(false)
  const [relaying, setRelaying] = useState(false)
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState<{
    title: string
    body: string
    run: () => Promise<unknown>
    done: string
  } | null>(null)
  const [flash, say] = useFlash<string>()
  const act = async (run: () => Promise<unknown>, done: string) => {
    try {
      await run()
      say(done)
      onChanged()
    } catch (cause) {
      say(cause instanceof Error ? cause.message : String(cause))
    }
  }
  const openInLibrary = (name: string) =>
    // 落库时名字过了 safeName：打开也用同一个名字，不然「报告#1.pdf」这类名字点开找不着文件
    bridge.openLibraryItem(`uploads/platform/${delegation.id}/${safeName(name)}`).catch(() => undefined)
  const openExecutorChat = () => {
    const executorLocal = delegation.executorBotId?.split(':')[1]
    const bot =
      executorLocal && delegation.toUserId === platform.state.view?.me?.userId
        ? bots.find((candidate) => candidate.id === executorLocal)
        : undefined
    if (bot) {
      onOpenBot(bot.id)
      onChanged()
    }
  }
  const canChat =
    delegation.status === 'running' &&
    delegation.executorBotId !== undefined &&
    delegation.toUserId === platform.state.view?.me?.userId &&
    bots.some((bot) => bot.id === delegation.executorBotId?.split(':')[1])
  const iAmSender = box === 'sent'
  const delivered = delegation.status === 'completed'
  const canStart = box === 'received' && delegation.status === 'accepted'
  const waitsForMe = canStart && platform.state.view?.autoStart === false

  return (
    <div className="flex min-h-0 flex-col rounded-lg bg-surface shadow-card">
      <div className="flex items-start gap-2.5 border-b border-line p-4 pb-3">
        <div className="min-w-0 flex-1">
          <Pill tone={statusTone(delegation.status)}>{statusLabel(delegation.status)}</Pill>
          <h3 className="mt-1.5 text-lg leading-snug font-semibold">
            {delegation.title}
            {delegation.reworkCount ? (
              <span className="ml-2 text-sm text-soft">{words.reworkRound(delegation.reworkCount + 1)}</span>
            ) : null}
          </h3>
          <p className="mt-1 text-xs text-soft">{lineOf(delegation, box, bots)}</p>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4">
        <section>
          <p className="mb-1.5 text-xs font-medium text-soft">{words.process}</p>
          <ol className="flex">
            {stepsOf(delegation).map((step) => (
              <div key={step.label} className="flex-1 pr-2">
                <div
                  className={`mb-1.5 h-0.75 rounded-xs ${
                    step.bar === 'done'
                      ? 'bg-accent'
                      : step.bar === 'now'
                        ? 'bg-gradient-to-r from-accent to-line'
                        : step.bar === 'bad'
                          ? 'bg-danger'
                          : 'bg-line'
                  }`}
                />
                <p className={`flex items-center gap-1 text-sm font-medium ${step.bar === 'todo' ? 'text-soft' : ''}`}>
                  {step.bar === 'done' && <Icon name="check" size={13} className="text-accent" />}
                  {step.label}
                </p>
                {step.note && <p className="mt-0.5 text-xs text-muted">{step.note}</p>}
              </div>
            ))}
          </ol>
        </section>
        <section>
          <p className="mb-1.5 text-xs font-medium text-soft">{words.instruction}</p>
          <p className="text-md leading-relaxed">{delegation.instruction}</p>
        </section>
        {delegation.attachments.length > 0 && (
          <section>
            <p className="mb-1.5 text-xs font-medium text-soft">{words.attachments}</p>
            <div className="flex flex-wrap gap-1.5">
              {delegation.attachments.map((file) => (
                <FileChip key={file.fileId} name={file.name} onClick={() => openInLibrary(file.name)} />
              ))}
            </div>
          </section>
        )}
        {delegation.deliveries?.length ? (
          <section>
            <p className="mb-1.5 text-xs font-medium text-soft">{words.deliveries}</p>
            <ol className="flex flex-col gap-2">
              {delegation.deliveries.map((delivery) => (
                <li key={delivery.round} className="rounded-md bg-canvas p-3">
                  <p className="flex items-center gap-2 text-xs font-medium text-soft">
                    {words.reworkRound(delivery.round)}
                    <VerdictChip verdict={delivery.verdict} />
                    <span className="ml-auto font-normal text-muted">{whenOf(delivery.at)}</span>
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap">{delivery.resultText}</p>
                  {delivery.reworkNote && (
                    <p className="mt-1.5 text-sm text-muted">
                      {words.reworkPrompt}: {delivery.reworkNote}
                    </p>
                  )}
                  {delivery.attachments.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {delivery.attachments.map((file) => (
                        <FileChip key={file.fileId} name={file.name} onClick={() => openInLibrary(file.name)} />
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </section>
        ) : delegation.resultText ? (
          <section>
            <p className="mb-1.5 text-xs font-medium text-soft">{words.result}</p>
            <div className="rounded-md bg-canvas p-3 text-sm leading-relaxed whitespace-pre-wrap">
              {delegation.resultText}
            </div>
            {delegation.resultAttachments && delegation.resultAttachments.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {delegation.resultAttachments.map((file) => (
                  <FileChip key={file.fileId} name={file.name} onClick={() => openInLibrary(file.name)} />
                ))}
              </div>
            )}
          </section>
        ) : null}
        <Questions platform={platform} delegation={delegation} onChanged={onChanged} />
        <dl className="mt-auto grid grid-cols-[64px_1fr] gap-x-2.5 gap-y-1.5 text-sm">
          <dt className="text-soft">{delegation.executorBotName ? words.executor : words.routing}</dt>
          <dd>
            {delegation.executorBotName ??
              (waitsForMe ? words.waitingConfirm : strings().platform.exposure.routingButler)}
          </dd>
          <dt className="text-soft">{words.deadline}</dt>
          <dd>{delegation.deadlineAt ? whenOf(delegation.deadlineAt) : strings().platform.board.noDeadline}</dd>
        </dl>
        {box === 'received' && isDelegationOpen(delegation.status) && (
          <p className="text-xs text-muted">{waitsForMe ? words.waitingNote : words.receivedNote}</p>
        )}
        {canStart && platform.state.view && (
          <StartReceivedDelegation bridge={bridge} delegation={delegation} bots={bots} view={platform.state.view} />
        )}
        {(rejecting || reworking) && (
          <div className="rounded-lg border border-line bg-canvas p-3">
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={reworking ? words.reworkPrompt : words.rejectPrompt}
              className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm outline-none placeholder:text-muted"
            />
            <div className="mt-2 flex gap-2">
              <button
                disabled={!reason.trim()}
                onClick={() => {
                  setRejecting(false)
                  setReworking(false)
                  const note = reason.trim()
                  void act(
                    reworking
                      ? () => platform.reworkDelegation(delegation.id, note)
                      : () => platform.rejectDelegation(delegation.id, note),
                    reworking ? words.reworkDone : words.rejectDone,
                  )
                }}
                className={`rounded-full px-4 py-1 text-sm font-medium text-white aria-disabled:opacity-40 active:scale-99 ${reworking ? 'bg-ink' : 'bg-danger'}`}
              >
                {reworking ? words.rework : words.reject}
              </button>
              <button
                onClick={() => {
                  setRejecting(false)
                  setReworking(false)
                }}
                className="rounded-full px-3 py-1 text-sm text-soft"
              >
                {strings().ui.cancel}
              </button>
            </div>
          </div>
        )}
        {relaying && (
          <RelayPanel
            platform={platform}
            onClose={() => setRelaying(false)}
            onRelay={(toUserId, toBotId, userName) => {
              setRelaying(false)
              void act(() => platform.relayDelegation(delegation.id, toUserId, toBotId), words.relayDone(userName))
            }}
          />
        )}
        {flash && <p className="text-sm text-accent">{flash}</p>}
      </div>
      <div className="flex items-center gap-2 border-t border-line px-4 py-2.5">
        {iAmSender && delegation.status === 'pending' && (
          <GhostButton
            label={words.cancel}
            onClick={() =>
              setConfirming({
                title: words.cancel,
                body: delegation.title,
                run: () => platform.cancelDelegation(delegation.id),
                done: words.cancelDone,
              })
            }
          />
        )}
        {iAmSender && isDelegationOpen(delegation.status) && (
          <GhostButton
            label={words.remind}
            onClick={() => void act(() => platform.remindDelegation(delegation.id), words.remindDone)}
          />
        )}
        {iAmSender && delivered && (
          <>
            <Button
              label={words.approve}
              onClick={() => void act(() => platform.approveDelegation(delegation.id), words.approveDone)}
            />
            <GhostButton label={words.rework} onClick={() => setReworking(true)} />
            <GhostButton
              label={words.close}
              onClick={() =>
                setConfirming({
                  title: words.close,
                  body: `${delegation.title} · ${words.closeConfirm}`,
                  run: () => platform.closeDelegation(delegation.id),
                  done: words.closeDone,
                })
              }
            />
          </>
        )}
        {!iAmSender && isDelegationOpen(delegation.status) && (
          <>
            <GhostButton label={words.reject} onClick={() => setRejecting(true)} />
            <GhostButton label={words.relay} onClick={() => setRelaying(true)} />
            <GhostButton
              label={words.stop}
              onClick={() =>
                setConfirming({
                  title: words.stop,
                  body: delegation.title,
                  run: () => platform.stopDelegation(delegation.id),
                  done: words.stopDone,
                })
              }
            />
          </>
        )}
        {canChat && <GhostButton label={words.openChat} onClick={openExecutorChat} />}
      </div>
      {confirming && (
        <AnimatePresence>
          <ConfirmDialog
            title={confirming.title}
            body={confirming.body}
            confirmLabel={strings().ui.confirm}
            onConfirm={() => {
              const run = confirming
              setConfirming(null)
              void act(run.run, run.done)
            }}
            onClose={() => setConfirming(null)}
          />
        </AnimatePresence>
      )}
    </div>
  )
}

/** 执行中确认：等答复的显示可点选项，答过的显示答案，过了点的显示已超时。只有发起方能点。 */
function Questions({
  platform,
  delegation,
  onChanged,
}: {
  platform: PlatformHandle
  delegation: Delegation
  onChanged: () => void
}) {
  const words = strings().platform.board
  const confirmations = delegation.confirmations ?? []
  if (confirmations.length === 0) return null
  const iAmSender = delegation.fromUserId === platform.state.view?.me?.userId
  return (
    <section>
      <p className="mb-1.5 text-xs font-medium text-soft">{words.questionTitle}</p>
      <ol className="flex flex-col gap-2">
        {confirmations.map((confirmation) => {
          const expired = confirmation.status === 'waiting' && Date.parse(confirmation.deadlineAt) < Date.now()
          return (
            <li key={confirmation.id} className="rounded-md bg-canvas p-3">
              <p className="text-sm leading-relaxed">{confirmation.question}</p>
              {confirmation.status === 'answered' ? (
                <p className="mt-1.5 text-sm text-accent">{words.questionAnswered(confirmation.answer ?? '')}</p>
              ) : expired || confirmation.status === 'expired' ? (
                <p className="mt-1.5 text-sm text-muted">{words.questionExpired}</p>
              ) : iAmSender ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {confirmation.options.map((option) => (
                    <button
                      key={option}
                      onClick={() =>
                        void platform
                          .answerDelegationConfirmation(delegation.id, confirmation.id, option)
                          .then(onChanged)
                          .catch(() => undefined)
                      }
                      className="rounded-full bg-ink px-3 py-1 text-sm font-medium text-white active:scale-99"
                    >
                      {option}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-1.5 text-sm text-muted">{words.verdictAwaiting}</p>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** 转派面板：从名录里另选一个人，可不指定 Bot；每单只能转一次。 */
function RelayPanel({
  platform,
  onClose,
  onRelay,
}: {
  platform: PlatformHandle
  onClose: () => void
  onRelay: (toUserId: string, toBotId: string | null, userName: string) => void
}) {
  const words = strings().platform.board
  const me = platform.state.view?.me?.userId
  const users = (platform.state.directory?.users ?? []).filter((user) => user.userId !== me && user.cards.length > 0)
  const [userId, setUserId] = useState<string | null>(null)
  const picked = users.find((user) => user.userId === userId)
  const [botId, setBotId] = useState<string>('')
  return (
    <div className="rounded-lg border border-line bg-canvas p-3">
      <div className="flex flex-col gap-1.5">
        {users.map((user) => (
          <button
            key={user.userId}
            aria-pressed={user.userId === userId}
            onClick={() => {
              setUserId(user.userId)
              setBotId('')
            }}
            className="flex items-center justify-between rounded-md px-2.5 py-1.5 text-sm aria-pressed:bg-surface"
          >
            {user.name}
          </button>
        ))}
        {users.length === 0 && <p className="text-sm text-muted">{strings().platform.directory.empty}</p>}
      </div>
      {picked && (
        <>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {picked.cards.map((card) => (
              <button
                key={card.platformBotId}
                aria-pressed={botId === card.platformBotId}
                onClick={() => setBotId(botId === card.platformBotId ? '' : card.platformBotId)}
                className="rounded-full border border-line px-2.5 py-0.5 text-xs aria-pressed:bg-ink aria-pressed:text-white"
              >
                {card.name}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted">{words.relayBotHint}</p>
          <div className="mt-2 flex gap-2">
            <button
              onClick={() => onRelay(picked.userId, botId || null, picked.name)}
              className="rounded-full bg-ink px-4 py-1 text-sm font-medium text-white active:scale-99"
            >
              {words.relaySend}
            </button>
            <button onClick={onClose} className="rounded-full px-3 py-1 text-sm text-soft">
              {strings().ui.cancel}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

const VerdictChip = ({ verdict }: { verdict: 'awaiting' | 'approved' | 'reworked' | 'closed' }) => {
  const words = strings().platform.board
  const label =
    verdict === 'awaiting'
      ? words.verdictAwaiting
      : verdict === 'approved'
        ? words.verdictApproved
        : verdict === 'reworked'
          ? words.verdictReworked
          : words.verdictClosed
  return <Pill tone={verdict === 'approved' ? 'ok' : verdict === 'awaiting' ? 'warn' : 'quiet'}>{label}</Pill>
}

const FileChip = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <button
    onClick={onClick}
    className="flex h-6.5 items-center gap-1.5 rounded-xs bg-surface px-2.5 text-sm shadow-ring"
  >
    <Icon name="clip" size={13} className="text-soft" />
    {name}
  </button>
)

function GhostButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="rounded-full bg-surface px-3 py-1 text-sm shadow-ring">
      {label}
    </button>
  )
}

function Button({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="rounded-full bg-ink px-3.5 py-1 text-sm font-medium text-white active:scale-99"
    >
      {label}
    </button>
  )
}
