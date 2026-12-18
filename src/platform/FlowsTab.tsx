import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import type { Bot } from '../../shared/bot'
import type { Flow } from '../../shared/flow'
import type { AppBridge } from '../../shared/bridge'
import type { SharedFlow, SharedFlowDetail } from '../../shared/platform/sharedFlow'
import { strings } from '../../shared/strings'
import { locale } from '../../shared/language'
import { Icon } from '../ui/Icon'
import { Pill } from '../ui/Pill'
import { useFlash } from '../ui/useFlash'
import { BotAvatar } from '../bot/BotAvatar'
import { PaneHead } from './PaneHead'
import { PublishFlowDialog, PublishFlowVersionDialog } from './PublishFlowDialog'
import type { PlatformHandle } from './usePlatform'

interface Props {
  bridge: AppBridge
  platform: PlatformHandle
  bots: Bot[]
  flowsOf: (botId: string) => Flow[]
}

/** 流程库：列表-详情两栏。详情里按 Bot 一颗胶囊，点一下装上或卸载；发布从自己的 Bot 挑一个流程。 */
export function FlowsTab({ bridge, platform, bots, flowsOf }: Props) {
  const words = strings().platform.flows
  const [needle, setNeedle] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [detail, setDetail] = useState<SharedFlowDetail | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [versioning, setVersioning] = useState<SharedFlow | null>(null) // the flow a new version is being published for
  const [flash, say] = useFlash<string>()
  const flows = platform.state.flows
  const current = flows.find((flow) => flow.id === picked) ?? flows[0]
  const search = async (query: string) => {
    setNeedle(query)
    await platform.loadFlows(query).catch(() => undefined)
  }
  const pick = async (id: string) => {
    setPicked(id)
    try {
      setDetail(await bridge.getSharedFlow(id))
    } catch (cause) {
      say(cause instanceof Error ? cause.message : String(cause))
    }
  }
  const refreshDetail = async (id: string) => {
    try {
      setDetail(await bridge.getSharedFlow(id))
      await platform.loadFlows(needle)
    } catch (cause) {
      say(cause instanceof Error ? cause.message : String(cause))
    }
  }
  const install = async (flowId: string, version: number, botId: string, name: string) => {
    try {
      await bridge.installSharedFlow(flowId, version, botId)
      say(words.installDone(name))
      await refreshDetail(flowId)
    } catch (cause) {
      say(cause instanceof Error ? cause.message : String(cause))
    }
  }
  const uninstall = async (flowId: string, botId: string) => {
    try {
      await bridge.uninstallSharedFlow(flowId, botId)
      say(words.uninstallDone)
      await refreshDetail(flowId)
    } catch (cause) {
      say(cause instanceof Error ? cause.message : String(cause))
    }
  }
  // updating is installing the latest version again: the copy that came from this library is replaced whole, and the platform records the new version
  const update = async (flowId: string, version: number, botId: string) => {
    try {
      await bridge.installSharedFlow(flowId, version, botId)
      say(words.updateDone(version))
      await refreshDetail(flowId)
    } catch (cause) {
      say(cause instanceof Error ? cause.message : String(cause))
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PaneHead title={words.title} sub={strings().platform.flows.intro}>
        <label className="flex h-8.5 w-55 items-center gap-2 rounded-md bg-surface px-2.5 shadow-ring">
          <Icon name="search" size={15} className="shrink-0 text-soft" />
          <input
            value={needle}
            onChange={(event) => void search(event.target.value)}
            placeholder={words.search}
            className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted"
          />
        </label>
        <button
          onClick={() => setPublishing(true)}
          className="flex items-center gap-1.5 rounded-full bg-ink px-3.5 py-1.5 text-sm font-medium text-white active:scale-99"
        >
          <Icon name="upload" size={14} />
          {words.publish}
        </button>
      </PaneHead>
      {flash && <p className="px-5 pb-2 text-sm text-accent">{flash}</p>}
      <div
        data-empty={flows.length === 0 || undefined}
        className="grid min-h-0 flex-1 grid-cols-[300px_1fr] gap-3 px-5 pb-5 data-empty:grid-cols-none"
      >
        <div
          data-empty={flows.length === 0 || undefined}
          className="min-h-0 overflow-y-auto rounded-lg bg-surface shadow-card data-empty:grid data-empty:place-items-center"
        >
          {flows.length === 0 && <p className="py-12 text-center text-sm text-muted">{words.empty}</p>}
          {flows.map((flow) => (
            <button
              key={flow.id}
              aria-current={current?.id === flow.id}
              onClick={() => void pick(flow.id)}
              className="grid w-full grid-cols-[1fr_auto] gap-x-2.5 gap-y-0.5 border-t border-line p-3 text-left first:border-t-0 active:scale-none aria-current:bg-bubble"
            >
              <span className="truncate text-md font-medium">{flow.name}</span>
              <ListTag flow={flow} />
              <span className="col-span-2 truncate text-xs text-soft">
                {flow.authorName} · v{flow.latestVersion} · {words.installs(flow.installCount)} ·{' '}
                {new Date(flow.latestPublishedAt).toLocaleDateString(locale())}
              </span>
            </button>
          ))}
        </div>
        {current && detail && detail.flow.id === current.id && (
          <FlowDetail
            platform={platform}
            bots={bots}
            detail={detail}
            onInstall={install}
            onUninstall={uninstall}
            onUpdate={update}
            onNewVersion={() => setVersioning(detail.flow)}
          />
        )}
      </div>
      <AnimatePresence>
        {publishing && (
          <PublishFlowDialog
            bridge={bridge}
            platform={platform}
            bots={bots}
            flowsOf={flowsOf}
            onClose={() => setPublishing(false)}
            onPublished={async (name) => {
              setPublishing(false)
              say(words.publishDone(name))
              await platform.loadFlows(needle)
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {versioning && (
          <PublishFlowVersionDialog
            flow={versioning}
            bridge={bridge}
            bots={bots}
            flowsOf={flowsOf}
            onClose={() => setVersioning(null)}
            onPublished={async (version) => {
              setVersioning(null)
              say(words.newVersionDone(version))
              await refreshDetail(versioning.id)
            }}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

/** 列表右侧的小标记：装过就是「已装」，落后最新版是「可更新」，都没装就显示上架状态。 */
function ListTag({ flow }: { flow: SharedFlow }) {
  const words = strings().platform.flows
  if (flow.myVersion === undefined)
    return (
      <span className="flex items-center gap-1.5 text-xs text-soft">
        <Pill tone={flow.status === 'approved' ? 'quiet' : flow.status === 'pending' ? 'warn' : 'quiet'}>
          {flow.status === 'approved'
            ? words.statusApproved
            : flow.status === 'pending'
              ? words.statusPending
              : words.retired}
        </Pill>
      </span>
    )
  if (flow.myVersion < flow.latestVersion)
    return (
      <span className="flex items-center gap-1.5 text-xs text-accent">
        <Icon name="refresh" size={13} />
        {words.canUpdate}
      </span>
    )
  return (
    <span className="flex items-center gap-1.5 text-xs text-accent">
      <Icon name="check" size={13} />
      {words.installedTag}
    </span>
  )
}

function FlowDetail({
  platform,
  bots,
  detail,
  onInstall,
  onUninstall,
  onUpdate,
  onNewVersion,
}: {
  platform: PlatformHandle
  bots: Bot[]
  detail: SharedFlowDetail
  onInstall: (flowId: string, version: number, botId: string, name: string) => Promise<void>
  onUninstall: (flowId: string, botId: string) => Promise<void>
  onUpdate: (flowId: string, version: number, botId: string) => Promise<void>
  onNewVersion: () => void
}) {
  const words = strings().platform.flows
  const flow = detail.flow
  const latest = detail.versions[0]
  const retired = flow.status === 'retired'
  const mine = platform.state.view?.me?.userId === flow.authorUserId
  const installOf = (botId: string) => detail.myInstalls.find((entry) => entry.localBotId === botId)
  return (
    <div className="flex min-h-0 flex-col rounded-lg bg-surface shadow-card">
      <div className="flex items-start gap-3 border-b border-line p-4 pb-3">
        <FlowTile />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-lg font-semibold">{flow.name}</h3>
            <Pill tone={flow.status === 'approved' ? 'ok' : flow.status === 'pending' ? 'warn' : 'quiet'}>
              {flow.status === 'approved'
                ? words.statusApproved
                : flow.status === 'pending'
                  ? words.statusPending
                  : words.retired}
            </Pill>
            {mine && !retired && (
              <button
                onClick={onNewVersion}
                className="ml-auto flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-bubble px-3 text-sm active:scale-99"
              >
                <Icon name="upload" size={14} />
                {words.newVersion}
              </button>
            )}
          </div>
          <p className="mt-0.5 text-xs text-soft">
            {flow.authorName} · v{flow.latestVersion} · {words.installs(flow.installCount)} ·{' '}
            {new Date(flow.latestPublishedAt).toLocaleDateString(locale())}
          </p>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4">
        <section>
          <p className="mb-1.5 text-xs font-medium text-soft">{words.whenTitle}</p>
          <p className="text-md leading-relaxed">{flow.when}</p>
        </section>
        {latest && latest.steps.length > 0 && (
          <section>
            <p className="mb-1.5 text-xs font-medium text-soft">{words.stepsTitle}</p>
            <ol className="flex flex-col gap-1.5">
              {latest.steps.map((step, index) => (
                <li key={step} className="grid grid-cols-[20px_1fr] items-start gap-2 text-sm leading-relaxed">
                  <span className="mt-0.5 grid size-5 place-items-center rounded-full bg-bubble text-xs font-semibold text-soft tabular-nums">
                    {index + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
          </section>
        )}
        {latest && latest.notes.length > 0 && (
          <section>
            <p className="mb-1.5 text-xs font-medium text-soft">{words.notesTitle}</p>
            <p className="text-sm leading-relaxed text-soft">
              {strings().platform.compose.attachmentsJoin(latest.notes)}
            </p>
          </section>
        )}
        <section>
          <p className="mb-1.5 text-xs font-medium text-soft">
            {words.installTitle}
            <span className="font-normal"> · {words.installTitleHint}</span>
          </p>
          {retired ? (
            <p className="text-sm text-muted">{words.retiredNote}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {bots.map((bot) => {
                const installed = installOf(bot.id)
                const outdated = installed !== undefined && installed.version < flow.latestVersion
                return (
                  <div key={bot.id} className="flex items-center gap-1.5">
                    <button
                      data-installed={installed !== undefined || undefined}
                      onClick={() =>
                        void (installed
                          ? onUninstall(flow.id, bot.id)
                          : onInstall(flow.id, flow.latestVersion, bot.id, flow.name))
                      }
                      className="flex h-8 items-center gap-2 rounded-full bg-canvas pr-3 pl-1 text-sm shadow-ring data-installed:bg-accent/10"
                    >
                      <BotAvatar bot={bot} size={24} />
                      {bot.name}
                      {installed ? (
                        <span className="grid size-3.5 place-items-center rounded-full bg-accent text-white">
                          <Icon name="check" size={10} />
                        </span>
                      ) : (
                        <Icon name="plus" size={13} className="text-muted" />
                      )}
                    </button>
                    {outdated && (
                      <button
                        aria-label={words.updateFor(bot.name, flow.latestVersion, installed.version)}
                        onClick={() => void onUpdate(flow.id, flow.latestVersion, bot.id)}
                        className="flex h-8 items-center gap-1.5 rounded-full bg-accent/10 px-3 text-sm font-medium text-accent shadow-ring"
                      >
                        <Icon name="refresh" size={13} />
                        {words.update}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>
        {flow.dependencyNote && (
          <section>
            <p className="mb-1.5 text-xs font-medium text-soft">{words.dependencyTitle}</p>
            <p className="text-sm text-soft">{flow.dependencyNote}</p>
          </section>
        )}
        <section className="mt-auto">
          <p className="mb-1.5 text-xs font-medium text-soft">{words.versions}</p>
          <ul className="flex flex-col">
            {detail.versions.map((version) => (
              <li
                key={version.version}
                className="flex items-center gap-2.5 border-t border-line py-1.5 text-xs first:border-t-0"
              >
                <span className="w-7 font-semibold">v{version.version}</span>
                <span className="text-soft">{new Date(version.publishedAt).toLocaleString(locale())}</span>
                {version.reviewerName && <span className="ml-auto text-soft">{version.reviewerName}</span>}
              </li>
            ))}
          </ul>
        </section>
      </div>
      {platform.state.view?.org?.flowReview && flow.status === 'pending' && (
        <p className="border-t border-line px-4 py-2 text-xs text-muted">{words.reviewPending}</p>
      )}
    </div>
  )
}

function FlowTile() {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-md bg-accent/10 text-accent">
      <Icon name="flow" size={18} />
    </span>
  )
}
