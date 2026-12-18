import { strings } from '../../shared/strings'
import { Icon } from '../ui/Icon'
import { useFlash } from '../ui/useFlash'
import { PaneHead } from './PaneHead'
import type { PlatformHandle } from './usePlatform'

/** 首页：连接卡（身份、组织）和一条「数据仍在本机」的提醒；偏好、清单与今天的委派随各自的功能进来。 */
export function HomeTab({ platform }: { platform: PlatformHandle }) {
  const words = strings().platform.home
  const view = platform.state.view
  const [flash, say] = useFlash<string>()
  if (!view) return null
  const org = [
    view.org?.admitMode === 'open' ? words.admitOpen : words.admitApproval,
    view.org?.flowReview ? words.reviewOn : words.reviewOff,
    view.org?.allowTaskCommands ? words.commandsOn : words.commandsOff,
  ].join(' · ')
  const check = async () => {
    try {
      await platform.refresh()
      say(words.checkDone)
    } catch (cause) {
      say(words.checkFailed(cause instanceof Error ? cause.message : String(cause)))
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-5">
      <PaneHead title={strings().platform.settings.title} sub={words.sub} />
      <div className="grid grid-cols-2 items-start gap-3 px-5">
        <section className="flex flex-col gap-2.5 rounded-lg bg-surface p-4 shadow-card">
          <p className="flex items-center gap-2 text-base font-semibold">
            <span className="size-1.5 rounded-full bg-working motion-safe:animate-pulse" />
            {view.orgName ? words.connectedTo(view.orgName) : strings().platform.connection.online}
          </p>
          {view.serverUrl && <p className="font-mono text-xs text-soft">{view.serverUrl}</p>}
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
            <dt className="text-soft">{words.identity}</dt>
            <dd>
              {view.me?.name} ·{' '}
              {view.me?.role === 'admin' ? strings().platform.settings.roleAdmin : strings().platform.settings.roleUser}{' '}
              · <span className="font-mono text-xs">{view.me?.userId}</span>
            </dd>
            <dt className="text-soft">{words.orgLine}</dt>
            <dd>{org}</dd>
          </dl>
          <div className="mt-1 flex gap-2">
            <button onClick={() => void check()} className="rounded-full px-3.5 py-1 text-sm text-soft">
              {flash ?? words.checkConnection}
            </button>
          </div>
        </section>
      </div>
      <p className="mx-6 mt-3 flex items-center gap-1.5 text-xs text-soft">
        <Icon name="shield" size={14} />
        {strings().platform.settings.exportNote}
      </p>
    </div>
  )
}
