import { useState } from 'react'
import type { AppBridge } from '../../shared/bridge'
import { strings } from '../../shared/strings'
import { Icon } from '../ui/Icon'
import { Segmented } from '../ui/Segmented'
import { PaneHead } from './PaneHead'
import { DelegationDetail, lineOf } from './DelegationDetail'
import { StatusDot, statusLabel } from './delegationStatus'
import type { PlatformDialogProps } from './platformTabs'
import type { PlatformHandle } from './usePlatform'

type Box = 'sent' | 'received'
const CHIP_STATUS = ['pending', 'running', 'completed'] as const

/** 任务板：我发出的 / 我收到的两栏，左边列表右边详情；受理前能拒绝、转派，已交付能验收、退回、关闭。 */
export function BoardTab({
  bridge,
  platform,
  bots,
  go,
  onOpenBot,
}: PlatformDialogProps & { bridge: AppBridge; platform: PlatformHandle }) {
  const words = strings().platform.board
  // 默认打开有内容的那一侧：收过委派看「我收到的」，没收到过（只发过）就看「我发出的」
  const [box, setBox] = useState<Box>(() => ((platform.state.board?.received.length ?? 0) > 0 ? 'received' : 'sent'))
  const [status, setStatus] = useState<'all' | (typeof CHIP_STATUS)[number]>('all')
  const [picked, setPicked] = useState<string | null>(null)
  const list = (platform.state.board?.[box] ?? []).filter(
    (delegation) =>
      status === 'all' ||
      delegation.status === status ||
      (status === 'running' && (delegation.status === 'accepted' || delegation.status === 'running')),
  )
  const current = list.find((delegation) => delegation.id === picked) ?? list[0]
  const counts = (which: 'all' | (typeof CHIP_STATUS)[number]) =>
    (platform.state.board?.[box] ?? []).filter(
      (delegation) =>
        which === 'all' ||
        delegation.status === which ||
        (which === 'running' && (delegation.status === 'accepted' || delegation.status === 'running')),
    ).length

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PaneHead title={words.title}>
        <Segmented
          label={words.title}
          value={box}
          onChange={setBox}
          options={[
            { id: 'sent', label: words.sent },
            { id: 'received', label: words.received },
          ]}
        />
        <button
          onClick={() => go('directory')}
          className="flex items-center gap-1.5 rounded-full bg-ink px-3.5 py-1.5 text-sm font-medium text-white active:scale-99"
        >
          <Icon name="plus" size={14} />
          {words.compose}
        </button>
      </PaneHead>
      <div className="flex gap-2 px-5 pb-2.5">
        {(['all', ...CHIP_STATUS] as const).map((which) => (
          <button
            key={which}
            aria-pressed={status === which}
            onClick={() => setStatus(which)}
            className="flex h-6.5 items-center gap-1.5 rounded-full px-2.5 text-sm text-soft aria-pressed:bg-ink aria-pressed:text-white"
          >
            {which === 'all' ? words.all : statusLabel(which === 'running' ? 'running' : which)}
            <span className="opacity-60 tabular-nums">{counts(which)}</span>
          </button>
        ))}
      </div>
      <div
        data-empty={list.length === 0 || undefined}
        className="grid min-h-0 flex-1 grid-cols-[300px_1fr] gap-3 px-5 pb-5 data-empty:grid-cols-none"
      >
        <div
          data-empty={list.length === 0 || undefined}
          className="min-h-0 overflow-y-auto rounded-lg bg-surface shadow-card data-empty:grid data-empty:place-items-center"
        >
          {list.length === 0 && <p className="py-12 text-center text-sm text-muted">{words.empty}</p>}
          {list.map((delegation) => (
            <button
              key={delegation.id}
              aria-current={current?.id === delegation.id}
              onClick={() => setPicked(delegation.id)}
              className="grid w-full grid-cols-[1fr_auto] gap-x-2.5 gap-y-0.5 border-t border-line p-3 text-left first:border-t-0 active:scale-none aria-current:bg-bubble"
            >
              <span className="truncate text-md font-medium">{delegation.title}</span>
              <span className="flex items-center gap-1.5 text-xs text-soft">
                <StatusDot status={delegation.status} />
                {statusLabel(delegation.status)}
              </span>
              <span className="col-span-2 truncate text-xs text-soft">{lineOf(delegation, box, bots)}</span>
            </button>
          ))}
        </div>
        {current && (
          <DelegationDetail
            bridge={bridge}
            platform={platform}
            bots={bots}
            delegation={current}
            box={box}
            onOpenBot={onOpenBot}
            onChanged={() => void platform.loadBoard()}
          />
        )}
      </div>
    </div>
  )
}
