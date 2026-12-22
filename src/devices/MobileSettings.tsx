import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import type { Permissions } from '../../shared/mobileSession'
import type { MobileBridge, MobileView } from '../../shared/mobile'
import { strings } from '../../shared/strings'
import { ipcErrorMessage } from '../ipcErrorMessage'
import { SettingsRow, SettingsSection } from '../settings/SettingsSection'
import { Button, PrimaryButton } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { QrCode } from '../ui/QrCode'
import { Switch } from '../ui/Switch'
import { COPIED_LABEL, useCopy } from '../ui/useCopy'
import { useReadOnMount } from '../ui/useReadOnMount'
import { useSubscription } from '../ui/useSubscription'

export function MobileSettings({ bridge }: { bridge: MobileBridge }) {
  const words = strings().devices.mobile
  const [view, setView] = useState<MobileView | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const fail = (error: unknown) => setFailure(ipcErrorMessage(error))
  useSubscription(bridge.subscribe, setView)
  useReadOnMount(bridge.read, (initial) => setView((current) => current ?? initial), fail)
  const pending = view?.pending
  const run = (task: Promise<void>) => {
    setFailure(null)
    task.catch(fail)
  }
  return (
    <>
      {view && (
        <SettingsSection>
          <SettingsRow id="mobile-access" label={words.title} hint={words.hint}>
            <Switch id="mobile-access" isOn={view.isOn} onChange={(value) => run(bridge.setEnabled(value))} />
          </SettingsRow>
          {view.isOn && (
            <div className="px-5 py-4">
              {pending ? (
                <Approval
                  key={pending.id}
                  request={pending}
                  bots={view.bots}
                  answer={(value) => run(bridge.answer(pending.id, value))}
                />
              ) : view.invitation ? (
                <Invitation text={view.invitation} cancel={() => run(bridge.cancel())} />
              ) : (
                <Button onClick={() => run(bridge.invite())}>{words.invite}</Button>
              )}
            </div>
          )}
          {view.phones.map((phone) => (
            <SettingsRow
              key={phone.id}
              label={phone.phone}
              hint={[
                phone.isOnline ? strings().devices.settings.online : strings().devices.settings.offline,
                ...view.bots.filter((bot) => phone.botIds.includes(bot.id)).map((bot) => bot.name),
              ].join(' · ')}
            >
              <Button onClick={() => setRemoving(phone.id)}>{words.revoke}</Button>
            </SettingsRow>
          ))}
        </SettingsSection>
      )}
      {failure && <p className="mt-2 text-sm text-danger">{failure}</p>}
      <AnimatePresence>
        {removing && (
          <ConfirmDialog
            title={words.revoking}
            body={words.notice}
            confirmLabel={words.revoke}
            onConfirm={() => run(bridge.revoke(removing))}
            onClose={() => setRemoving(null)}
          />
        )}
      </AnimatePresence>
    </>
  )
}

function Invitation({ text, cancel }: { text: string; cancel: () => void }) {
  const words = strings().devices.mobile
  const [copied, copy] = useCopy()
  return (
    <div className="flex items-center gap-5">
      <QrCode text={text} size={156} label={words.qr} />
      <div className="min-w-0">
        <p className="text-sm text-soft">{words.instructions}</p>
        <p className="my-3 font-mono text-xs break-all select-text">{text}</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => copy(text)}>{copied ? COPIED_LABEL[copied] : words.copy}</Button>
          <Button onClick={cancel}>{words.cancel}</Button>
        </div>
      </div>
    </div>
  )
}

interface Props {
  request: NonNullable<MobileView['pending']>
  bots: MobileView['bots']
  answer: (value: Parameters<MobileBridge['answer']>[1]) => void
}

function Approval({ request, bots, answer }: Props) {
  const words = strings().devices.mobile
  const [permissions, setPermissions] = useState<Permissions>([])
  const choices: Permissions = ['read', 'send', 'stopReply', 'stopTask', 'decide']
  if (request.canHandoff) choices.push('handoff')
  const [code, setCode] = useState('')
  const [botIds, setBotIds] = useState<string[]>([])
  return (
    <div>
      <p className="text-md font-semibold">
        <bdi>{request.phone}</bdi> {request.canChoose ? words.requestAccess : words.request}
      </p>
      <p className="mt-1 text-sm text-soft">{request.canChoose ? words.scope : words.choose}</p>
      <div className="my-3 grid max-h-40 grid-cols-2 gap-2 overflow-y-auto">
        {bots.map(({ id, name }) => (
          <label key={id} className="flex min-w-0 items-center gap-2 text-md">
            <input
              type="checkbox"
              checked={botIds.includes(id)}
              onChange={(event) =>
                setBotIds(event.target.checked ? [...botIds, id] : botIds.filter((other) => other !== id))
              }
            />
            <span className="truncate">{name}</span>
          </label>
        ))}
      </div>
      {request.canChoose && (
        <div className="mb-3 grid gap-1 text-sm">
          <p className="break-all text-soft">
            <bdi>{request.recipient ?? words.noModel}</bdi>
          </p>
          {choices.map((choice) => (
            <label key={choice} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={permissions.includes(choice)}
                disabled={
                  (choice !== 'read' && !permissions.includes('read')) ||
                  ((choice === 'send' || choice === 'handoff') && !request.recipient)
                }
                onChange={(event) =>
                  setPermissions(
                    event.target.checked
                      ? [...permissions, choice]
                      : choice === 'read'
                        ? []
                        : permissions.filter((item) => item !== choice),
                  )
                }
              />
              {words[choice]}
            </label>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="h-8 min-w-0 flex-1 rounded-md border border-line px-3 text-sm"
          aria-label={words.code}
          placeholder={words.code}
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
        />
        <Button onClick={() => answer(null)}>{words.deny}</Button>
        <PrimaryButton
          disabled={botIds.length === 0 || code.length !== 6 || (permissions.length > 0 && botIds.length > 8)}
          onClick={() => answer({ code, botIds, ...(permissions.length ? { permissions } : {}) })}
        >
          {permissions.length ? words.approve : words.allow}
        </PrimaryButton>
      </div>
    </div>
  )
}
