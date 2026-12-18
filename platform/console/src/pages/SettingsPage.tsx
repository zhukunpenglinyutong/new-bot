import { useEffect, useState } from 'react'
import type { OrgSettings } from '../../../../shared/platform/org'
import { strings } from '../../../../shared/strings'
import { api } from '../api'
import { Card, Dot, Switch } from '../parts'

/** 组织设置：准入与安全、文件与配额、流程库、公告、部署健康。脏了才出保存条；公告单发。 */
export function SettingsPage() {
  const words = strings().console.settings
  const [settings, setSettings] = useState<OrgSettings | null>(null)
  const [dirty, setDirty] = useState(false)
  const [flash, setFlash] = useState('')
  const [noticeTitle, setNoticeTitle] = useState('')
  const [noticeText, setNoticeText] = useState('')
  const [noticeSent, setNoticeSent] = useState(false)

  useEffect(() => {
    void api
      .org()
      .then((view) => setSettings(view.settings))
      .catch(() => undefined)
    // mount 时拉一次；api 是模块级
  }, [])
  if (!settings) return null

  const edit = (patch: Partial<OrgSettings>) => {
    setSettings({ ...settings, ...patch })
    setDirty(true)
  }
  const save = async () => {
    try {
      await api.put('/console/api/org', settings)
      setDirty(false)
      setFlash(words.saved)
    } catch (cause) {
      setFlash(cause instanceof Error ? cause.message : String(cause))
    }
    setTimeout(() => setFlash(''), 2000)
  }
  const discard = () => {
    setSettings(null)
    setDirty(false)
    void api
      .org()
      .then((view) => setSettings(view.settings))
      .catch(() => undefined)
  }
  const announce = async () => {
    try {
      await api.post('/console/api/notices', { title: noticeTitle, text: noticeText })
      setNoticeSent(true)
      setNoticeTitle('')
      setNoticeText('')
    } catch (cause) {
      setFlash(cause instanceof Error ? cause.message : String(cause))
    }
    setTimeout(() => setNoticeSent(false), 2000)
    setTimeout(() => setFlash(''), 2000)
  }

  return (
    <div className="flex min-h-full items-start gap-6">
      <nav
        className="sticky top-0 flex w-40 shrink-0 flex-col gap-0.5 pt-1"
        aria-label={strings().console.nav.settings}
      >
        {(
          [
            ['security', words.securityTitle],
            ['files', words.filesTitle],
            ['flows', words.flowsTitle],
            ['notice', words.noticeTitle],
            ['deploy', words.deployTitle],
          ] as const
        ).map(([id, label]) => (
          <a key={id} href={`#section-${id}`} className="rounded-md px-3 py-1.5 text-sm text-soft hover:text-ink">
            {label}
          </a>
        ))}
      </nav>
      <div className="relative flex min-w-0 max-w-200 flex-1 flex-col gap-4 pb-16">
        <Card className="p-5">
          <h2 className="text-lg font-semibold">{words.securityTitle}</h2>
          <p className="mt-0.5 text-sm text-soft">{words.admitHint}</p>
          <Row label={words.admitMode}>
            <div className="col-span-2 grid grid-cols-2 gap-2.5">
              {(
                [
                  ['approval', words.admitApproval, words.admitApprovalHint],
                  ['open', words.admitOpen, words.admitOpenHint],
                ] as const
              ).map(([value, label, hint]) => (
                <label
                  key={value}
                  className="flex items-start gap-2.5 rounded-md bg-canvas p-3 shadow-ring has-checked:bg-surface has-checked:shadow-[0_0_0_2px_var(--color-accent)]"
                >
                  <input
                    type="radio"
                    name="admit-mode"
                    checked={settings.admitMode === value}
                    onChange={() => edit({ admitMode: value })}
                    className="mt-0.5 accent-accent"
                  />
                  <span>
                    <b className="block text-sm font-semibold">{label}</b>
                    <span className="mt-0.5 block text-xs leading-relaxed text-soft">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </Row>
          <Row label={words.expiry} hint={words.expiryHint}>
            <NumberInput
              value={settings.delegationExpiryHours}
              min={1}
              max={720}
              unit={words.hours}
              onChange={(value) => edit({ delegationExpiryHours: value })}
            />
          </Row>
          <Row label={words.minClient} hint={words.minClientHint}>
            <input
              value={settings.minClientVersion}
              spellCheck={false}
              onChange={(event) => edit({ minClientVersion: event.target.value })}
              placeholder="1.0.0"
              className="w-40 rounded-md border border-line bg-canvas px-2.5 py-1.5 font-mono text-sm outline-none placeholder:text-muted"
            />
          </Row>
          <Row label={`${words.allowCommands} · ${words.commandsDefaultOff}`} hint={words.allowCommandsHint}>
            <Switch
              label={words.allowCommands}
              isOn={settings.allowTaskCommands}
              onChange={(isOn) => edit({ allowTaskCommands: isOn })}
            />
          </Row>
          <Row label={words.acceptanceDays} hint={words.acceptanceDaysHint}>
            <NumberInput
              value={settings.acceptanceDays}
              min={1}
              max={90}
              unit={words.daysUnit}
              onChange={(value) => edit({ acceptanceDays: value })}
            />
          </Row>
          <Row label={words.maxReworks} hint={words.maxReworksHint}>
            <NumberInput
              value={settings.maxReworks}
              min={0}
              max={20}
              unit={''}
              onChange={(value) => edit({ maxReworks: value })}
            />
          </Row>
          <Row label={words.askTimeout} hint={words.askTimeoutHint}>
            <NumberInput
              value={settings.askTimeoutMinutes}
              min={1}
              max={1440}
              unit={words.minutesUnit}
              onChange={(value) => edit({ askTimeoutMinutes: value })}
            />
          </Row>
          <Row label={words.asksPerDelegation} hint={words.asksPerDelegationHint}>
            <NumberInput
              value={settings.asksPerDelegation}
              min={0}
              max={20}
              unit={''}
              onChange={(value) => edit({ asksPerDelegation: value })}
            />
          </Row>
        </Card>

        <Card className="p-5">
          <h2 className="text-lg font-semibold">{words.filesTitle}</h2>
          <p className="mt-0.5 text-sm text-soft">{words.filesLead}</p>
          <Row label={words.fileMegabytes}>
            <NumberInput
              value={settings.fileMegabytes}
              min={1}
              max={200}
              unit={words.megabytes}
              onChange={(value) => edit({ fileMegabytes: value })}
            />
          </Row>
          <Row label={words.filesPerDelegation}>
            <NumberInput
              value={settings.filesPerDelegation}
              min={1}
              max={50}
              unit={words.pieces}
              onChange={(value) => edit({ filesPerDelegation: value })}
            />
          </Row>
          <Row label={words.quota}>
            <NumberInput
              value={settings.quotaGigabytes}
              min={1}
              max={1000}
              unit={words.gigabytes}
              onChange={(value) => edit({ quotaGigabytes: value })}
            />
          </Row>
        </Card>

        <Card className="p-5">
          <h2 className="text-lg font-semibold">{words.flowsTitle}</h2>
          <p className="mt-0.5 text-sm text-soft">{words.flowsLead}</p>
          <Row label={words.flowReview} hint={words.flowReviewHint}>
            <Switch
              label={words.flowReview}
              isOn={settings.flowReview}
              onChange={(isOn) => edit({ flowReview: isOn })}
            />
          </Row>
          <Row label={words.flowsTitle}>
            <a
              href="/console/api/flows-export.json"
              download
              className="flex h-8.5 items-center rounded-full bg-surface px-3.5 text-sm shadow-ring"
            >
              {words.exportFlows}
            </a>
          </Row>
        </Card>

        <Card className="p-5">
          <h2 className="text-lg font-semibold">{words.noticeTitle}</h2>
          <p className="mt-0.5 text-sm text-soft">{words.noticeLead}</p>
          <div className="mt-3 grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-2.5">
              <input
                value={noticeTitle}
                onChange={(event) => setNoticeTitle(event.target.value)}
                placeholder={words.noticeTitlePlaceholder}
                aria-label={words.noticeTitleField}
                className="rounded-md border border-line bg-canvas px-3 py-2 text-sm outline-none placeholder:text-muted"
              />
              <textarea
                value={noticeText}
                onChange={(event) => setNoticeText(event.target.value)}
                rows={4}
                placeholder={words.noticeTextField}
                aria-label={words.noticeTextField}
                className="resize-none rounded-md border border-line bg-canvas px-3 py-2 text-sm leading-relaxed outline-none placeholder:text-muted"
              />
              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => void announce()}
                  disabled={!noticeTitle.trim() || !noticeText.trim()}
                  className="rounded-full bg-ink px-4 py-1.5 text-sm font-medium text-white aria-disabled:opacity-40"
                >
                  {noticeSent ? words.noticeSent : words.noticeSend}
                </button>
                <span className="text-xs text-muted">{words.noticeSentNote}</span>
              </div>
              {flash && <p className="text-sm text-accent">{flash}</p>}
            </div>
            <div className="flex flex-col gap-2.5">
              <p className="text-xs text-muted">{words.noticePreview}</p>
              <div className="flex h-9 w-fit items-center gap-2 rounded-full bg-ink px-3.5 text-sm text-white shadow-pop">
                <span className="size-1.5 rounded-full bg-white" />
                <b className="font-semibold">{words.noticePreviewTitle}</b>
                <span className="opacity-70">{noticeTitle || '…'}</span>
              </div>
              <p className="text-xs leading-relaxed text-soft">{noticeText || '…'}</p>
            </div>
          </div>
        </Card>

        <DeployCard />
      </div>
      {dirty && (
        <div className="sticky bottom-0 z-10 -mb-6 mt-2 flex w-fit self-center items-center gap-2.5 rounded-full bg-surface px-4 py-2 text-sm shadow-pop">
          <span className="text-soft">{flash || words.unsaved}</span>
          <span className="flex-1" />
          <button onClick={discard} className="rounded-full px-3 py-1 text-sm text-soft">
            {words.discard}
          </button>
          <button onClick={() => void save()} className="rounded-full bg-ink px-4 py-1 text-sm font-medium text-white">
            {words.save}
          </button>
        </div>
      )}
    </div>
  )
}

const Row = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) => (
  <div className="mt-4 grid grid-cols-2 items-center gap-4 first:mt-0">
    <div>
      <p className="text-sm font-medium">{label}</p>
      {hint && <p className="mt-0.5 max-w-90 text-xs leading-relaxed text-muted">{hint}</p>}
    </div>
    {children}
  </div>
)

const NumberInput = ({
  value,
  min,
  max,
  unit,
  onChange,
}: {
  value: number
  min: number
  max: number
  unit: string
  onChange: (value: number) => void
}) => (
  <span className="flex h-9 w-30 items-center rounded-md border border-line bg-canvas px-2.5">
    <input
      type="number"
      value={value}
      min={min}
      max={max}
      onChange={(event) => {
        const next = Number(event.target.value)
        if (Number.isSafeInteger(next) && next >= min && next <= max) onChange(next)
      }}
      className="min-w-0 flex-1 bg-transparent text-sm tabular-nums outline-none"
    />
    {unit && <span className="shrink-0 pl-1.5 text-xs text-muted">{unit}</span>}
  </span>
)

/** 部署健康：30 秒采样一次，只报服务端真正有的数字。 */
function DeployCard() {
  const words = strings().console.settings
  const [health, setHealth] = useState<{
    version: string
    connections: number
    pendingDelegations: number
    at: string
  } | null>(null)
  const [members, setMembers] = useState(0)
  useEffect(() => {
    const read = () =>
      void Promise.all([api.health().catch(() => undefined), api.users().catch(() => [])]).then(([health, users]) => {
        if (health) setHealth(health)
        if (Array.isArray(users)) setMembers(users.length)
      })
    read()
    const timer = setInterval(read, 30_000)
    return () => clearInterval(timer)
    // mount 时采样一次，之后每 30 秒；api 是模块级
  }, [])
  return (
    <Card className="p-5">
      <div className="flex items-baseline gap-2.5">
        <h2 className="text-lg font-semibold">{words.deployTitle}</h2>
        {health && <p className="text-xs text-muted">{words.deploySampled(timeOfShort(health.at))}</p>}
      </div>
      <div className="mt-3 grid grid-cols-4 gap-3">
        <Cell label={words.deployVersion} value={health?.version ?? '—'} />
        <Cell
          label={words.deployConnections}
          value={String(health?.connections ?? 0)}
          sub={`${words.deployMembers} · ${members}`}
        />
        <Cell label={words.deployQueue} value={String(health?.pendingDelegations ?? 0)} sub={words.deployQueueSub} />
        <Cell
          label={words.deployPendingDelegations}
          value={String(health?.pendingDelegations ?? 0)}
          sub={
            health ? (
              <span className="flex items-center gap-1">
                <Dot status="completed" />
                {timeOfShort(health.at)}
              </span>
            ) : (
              '—'
            )
          }
        />
      </div>
    </Card>
  )
}

const timeOfShort = (at: string) => new Date(at).toLocaleTimeString()

const Cell = ({ label, value, sub }: { label: string; value: string; sub?: React.ReactNode }) => (
  <div className="rounded-md bg-canvas p-3">
    <p className="text-xs text-soft">{label}</p>
    <p className="mt-0.5 truncate text-lg font-semibold tabular-nums">{value}</p>
    {sub && <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">{sub}</p>}
  </div>
)
