import { LayoutGroup } from 'motion/react'
import { type ReactNode, useState } from 'react'
import type { LibraryItem, PanelData } from '../../shared/bridge'
import { locale } from '../../shared/language'
import { type MiniApp, miniAppUpdatedAt } from '../../shared/miniApp'
import { strings } from '../../shared/strings'
import { TIMEZONE } from '../../shared/timezone'
import type { Run } from '../miniApp/miniAppRuns'
import { MiniAppsTab } from '../miniApp/MiniAppsTab'
import { MiniAppTile } from '../miniApp/MiniAppTile'
import { useNavigation } from '../NavigationContext'
import { Icon } from '../ui/Icon'
import { PanelCard, PanelEmpty, Pill } from './PanelCard'

const FILTERS = ['all', 'media', 'file', 'miniApps'] as const
type Filter = (typeof FILTERS)[number]

interface Props {
  panel: PanelData
  runs: Run[]
  onDeleteMiniApp: (miniAppId: string) => Promise<void>
  thumbUrl: (app: MiniApp) => string
  onFill: (text: string) => void
  onOpen: (path: string) => void
}

export function LibraryTab({ panel, runs, onDeleteMiniApp, thumbUrl, onFill, onOpen }: Props) {
  const [filter, setFilter] = useState<Filter>('all')
  return (
    <>
      <LayoutGroup id="library-filter">
        <div className="flex flex-wrap gap-1.5 pt-3.5 pb-1">
          {FILTERS.map((option) => (
            <Pill key={option} isOn={filter === option} onClick={() => setFilter(option)}>
              {strings().bot.panel.filters[option]}
            </Pill>
          ))}
        </div>
      </LayoutGroup>
      {filter === 'miniApps' ? (
        <MiniAppsTab
          miniApps={panel.miniApps}
          runs={runs}
          tasks={panel.tasks}
          onDelete={onDeleteMiniApp}
          thumbUrl={thumbUrl}
          onFill={onFill}
        />
      ) : (
        <LibraryList panel={panel} filter={filter} onOpen={onOpen} />
      )}
    </>
  )
}

interface Row {
  id: string
  name: string
  label?: string
  icon: ReactNode
  updatedAt: number
  open: (from: Element) => void
}

const FILE_FILTERS = {
  all: () => true,
  media: (item: LibraryItem) => item.kind === 'media',
  file: (item: LibraryItem) => item.kind !== 'media',
}

interface ListProps {
  panel: PanelData
  filter: keyof typeof FILE_FILTERS
  onOpen: (path: string) => void
}

function LibraryList({ panel, filter, onOpen }: ListProps) {
  const { openMiniApp } = useNavigation()
  const files = panel.library.filter(FILE_FILTERS[filter]).map(
    (item): Row => ({
      id: `file:${item.path}`,
      name: item.path,
      icon:
        item.kind === 'media' ? (
          <span className="size-[22px] shrink-0 rounded-sm bg-ink" />
        ) : (
          <Icon name={item.kind} size={16} />
        ),
      updatedAt: item.writtenAt,
      open: () => onOpen(item.path),
    }),
  )
  const apps =
    filter === 'all'
      ? panel.miniApps.map(
          (app): Row => ({
            id: `app:${app.id}`,
            name: app.name,
            label: strings().miniApp.card.open(app.name),
            icon: <MiniAppTile app={app} size={20} />,
            updatedAt: miniAppUpdatedAt(app),
            open: (from) => openMiniApp(app.id, from),
          }),
        )
      : []
  const rows = apps.length ? [...files, ...apps].sort((a, b) => b.updatedAt - a.updatedAt) : files
  if (!rows.length) return <PanelEmpty>{strings().bot.panel.noFiles}</PanelEmpty>
  return (
    <PanelCard className="mt-3 px-1.5 py-1">
      {rows.map((row) => (
        <button
          key={row.id}
          aria-label={row.label}
          onClick={(event) => row.open(event.currentTarget)}
          className="flex w-full items-center gap-2.5 rounded-md px-1.5 py-2 text-left text-sm text-muted/70"
        >
          {row.icon}
          <span className="min-w-0 flex-1 truncate text-ink">{row.name}</span>
          <small className="shrink-0 text-sm text-muted">
            {new Date(row.updatedAt).toLocaleDateString(locale(), {
              timeZone: TIMEZONE,
              month: 'numeric',
              day: 'numeric',
            })}
          </small>
        </button>
      ))}
    </PanelCard>
  )
}
