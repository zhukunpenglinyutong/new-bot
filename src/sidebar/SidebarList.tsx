import { AnimatePresence, motion } from 'motion/react'
import { type MouseEvent, type ReactNode, useId, useState } from 'react'
import { BOT_NAME_MAX, type Bot, MAIN_BOT_ID } from '../../shared/bot'
import { SECTION_NAME_MAX, unreadTotal } from '../../shared/sidebar'
import { strings } from '../../shared/strings'
import { inSidebarOrder, sidebarView } from '../sidebarView'
import { Collapsible } from '../ui/Collapsible'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { EASE_SHARP } from '../ui/motion'
import { useListReorder } from '../ui/useListReorder'
import { type LongPress, useLongPress } from '../ui/useLongPress'
import { BOT_DRAG_TYPE, BotRow } from './BotRow'
import { DOT_LABELS, dotKindOf } from './botStatus'
import { InlineRename } from './InlineRename'
import { RecentSearchesPopover } from './RecentSearchesPopover'
import { SearchResults } from './SearchResults'
import { useBotEntry, useSidebar } from './SidebarContext'
import { SidebarSearch } from './SidebarSearch'
import { StatusAvatar } from './StatusAvatar'
import { StatusDot } from './StatusDot'
import { HIDDEN_NAME, moveSection, moveToSection, renameSection, toggleSection } from './sidebarState'
import { cappedCount, UnreadBadge } from './UnreadBadge'
import { useSidebarSearch } from './useSidebarSearch'

const PIN_PITCH = 102
const PIN_GAP = 6
const STATUS_FILTERS = ['busy', 'deciding', 'failed'] as const
const FILTERS = ['unread', ...STATUS_FILTERS] as const
type Filter = (typeof FILTERS)[number]
const FILTER_LABELS: Record<Filter, string> = {
  unread: strings().sidebar.status.unread,
  busy: DOT_LABELS.busy,
  failed: DOT_LABELS.failed,
  deciding: DOT_LABELS.deciding,
}

/** The bot list beside the rail: a search field over the matching bots and chats, status filters, or every section. */
export function SidebarList({
  isMac,
  searchFocusNonce,
  onCreate,
}: {
  isMac: boolean
  searchFocusNonce: number
  onCreate: () => void
}) {
  const { sidebar, statusOf } = useSidebar()
  const listId = useId()
  const recentId = useId()
  const search = useSidebarSearch()
  const [filter, setFilter] = useState<{ kind: Filter; matchedWhenPressed: string[] } | null>(null)
  const { needle } = search

  const isMatch = (kind: Filter, bot: Bot) =>
    kind === 'unread' ? (sidebar.unread[bot.id] ?? 0) > 0 : dotKindOf(statusOf(bot.id)) === kind
  const matching = (kind: Filter) => inSidebarOrder(sidebar).filter((bot) => isMatch(kind, bot))
  const counts: Record<Filter, number> = {
    unread: unreadTotal(sidebar),
    busy: matching('busy').length,
    failed: matching('failed').length,
    deciding: matching('deciding').length,
  }
  const toggleFilter = (kind: Filter) =>
    setFilter((current) =>
      current?.kind === kind ? null : { kind, matchedWhenPressed: matching(kind).map((bot) => bot.id) },
    )
  const shortcutHint = isMac || /Mac/i.test(navigator.platform) ? '⌘F' : 'Ctrl+F'

  return (
    <div className="relative flex h-full flex-col">
      {/* the macOS window buttons reach 16px past the rail (trafficLightPosition in electron/main.ts) */}
      <div className="shrink-0">
        <div className="drag flex h-[60px] items-center gap-1 pr-2 pl-8">
          <SidebarSearch
            query={search.query}
            shortcutHint={shortcutHint}
            focusNonce={searchFocusNonce}
            isFocused={search.isFocused}
            listId={needle ? listId : search.showRecent ? recentId : undefined}
            activeDescendantId={search.activeId}
            onChange={search.changeQuery}
            onFocus={search.focus}
            onBlur={search.blur}
            onNavigate={needle || search.showRecent ? search.navigate : undefined}
          >
            <AnimatePresence initial={false}>
              {!needle &&
                FILTERS.filter((kind) => counts[kind] > 0).map((kind) => (
                  <FilterChip
                    key={kind}
                    kind={kind}
                    count={counts[kind]}
                    isOn={filter?.kind === kind}
                    onToggle={() => toggleFilter(kind)}
                  />
                ))}
            </AnimatePresence>
          </SidebarSearch>
          <IconButton icon="plus" label={strings().sidebar.list.newBot} onClick={onCreate} className="no-drag" />
        </div>
        <AnimatePresence>
          {search.showRecent && (
            <RecentSearchesPopover
              listId={recentId}
              terms={search.recent}
              activeId={search.activeId}
              onPick={search.pickRecent}
              onRemove={search.removeRecent}
              onClear={search.clearRecent}
            />
          )}
        </AnimatePresence>
      </div>
      {needle && (
        <SearchResults
          listId={listId}
          query={needle}
          matchingBots={search.matchingBots}
          chatGroups={search.chatGroups}
          detailBot={search.detailBot}
          detailCount={search.detailCount}
          detailHits={search.detailHits}
          isLoading={search.isLoading}
          error={search.error}
          activeId={search.activeId}
          onSelectBot={search.recordRecent}
          onOpenGroup={search.openDetail}
          onCloseDetail={search.closeDetail}
          onOpenMessage={search.openMessage}
        />
      )}
      {!needle && filter && (
        <FilteredBots
          label={FILTER_LABELS[filter.kind]}
          count={matching(filter.kind).length}
          bots={inSidebarOrder(sidebar).filter(
            (bot) => isMatch(filter.kind, bot) || filter.matchedWhenPressed.includes(bot.id),
          )}
          onClear={() => setFilter(null)}
        />
      )}
      {!needle && !filter && <Sections />}
    </div>
  )
}

/** How many replies wait unread, or bots are at work or failed: pressed, the list shows only those bots. */
function FilterChip({
  kind,
  count,
  isOn,
  onToggle,
}: {
  kind: Filter
  count: number
  isOn: boolean
  onToggle: () => void
}) {
  return (
    <motion.button
      initial={{ width: 0, opacity: 0, scale: 0.6 }}
      animate={{ width: 'auto', opacity: 1, scale: 1 }}
      exit={{ width: 0, opacity: 0, scale: 0.6 }}
      transition={{ duration: 0.25, ease: EASE_SHARP }}
      aria-pressed={isOn}
      aria-label={
        kind === 'unread'
          ? strings().sidebar.list.onlyUnread(count)
          : strings().sidebar.list.onlyKind(FILTER_LABELS[kind], count)
      }
      data-kind={kind}
      onClick={onToggle}
      className="flex h-6 shrink-0 overflow-hidden rounded-full text-xs font-medium tabular-nums aria-pressed:ring-1 aria-pressed:ring-current data-[kind=busy]:bg-working/12 data-[kind=busy]:text-working data-[kind=deciding]:bg-accent/10 data-[kind=deciding]:text-accent data-[kind=failed]:bg-danger/10 data-[kind=failed]:text-danger data-[kind=unread]:bg-accent/10 data-[kind=unread]:text-accent"
    >
      <span className="flex items-center gap-1 px-1.5">
        {kind === 'unread' ? (
          <span className="m-0.5 size-2 rounded-full bg-current" />
        ) : (
          <StatusDot kind={kind} size={12} />
        )}
        {cappedCount(count)}
      </span>
    </motion.button>
  )
}

function FilteredBots({
  label,
  count,
  bots,
  onClear,
}: {
  label: string
  count: number
  bots: Bot[]
  onClear: () => void
}) {
  const { sidebar } = useSidebar()
  return (
    <div className="flex-1 overflow-y-auto px-2 pb-4">
      <div className="mt-2 flex h-8 items-center gap-2 pr-1 pl-3 text-sm text-soft">
        <span className="flex-1">{strings().sidebar.list.filtered(label, count)}</span>
        <button onClick={onClear} className="h-6.5 rounded-full px-2.5 text-xs shadow-ring">
          {strings().sidebar.list.showAll}
        </button>
      </div>
      {bots.length === 0 && (
        <p className="px-3 py-10 text-center text-sm text-muted">{strings().sidebar.list.noneOfKind(label)}</p>
      )}
      {bots.map((bot) => (
        <BotRow key={bot.id} bot={bot} dimmed={sidebar.hidden.includes(bot.id)} />
      ))}
    </div>
  )
}

function Sections() {
  const { sidebar, update, editing, setEditing, openSectionMenu } = useSidebar()
  const view = sidebarView(sidebar)
  const reorder = useListReorder((id, offset) => update((state) => moveSection(state, id, offset)))

  return (
    <>
      {view.pinned.length > 0 && (
        // pinned grid: auto-fit 80px+ columns, 6px gap, row capped at n*102-6px and centered
        <div
          role="group"
          aria-label={strings().sidebar.list.pinned}
          className="mx-auto grid w-full grid-cols-[repeat(auto-fit,minmax(80px,1fr))] justify-center gap-x-1.5 gap-y-3 px-4 pt-2.5 pb-1"
          style={{ maxWidth: view.pinned.length * PIN_PITCH - PIN_GAP + 32 }}
        >
          {view.pinned.map((bot) => (
            <PinnedBot key={bot.id} bot={bot} />
          ))}
        </div>
      )}

      <div ref={reorder.list} className="flex-1 overflow-y-auto px-2 pb-4 [overflow-anchor:none]">
        {view.sections.map((section) => (
          <DropSection
            key={section.id}
            label={section.name}
            sectionId={section.id}
            isDragging={section.id === reorder.draggingId}
            insert={section.id === reorder.insertion?.id ? reorder.insertion.side : undefined}
          >
            <SectionHeader
              name={section.name}
              botIds={section.bots.map((bot) => bot.id)}
              collapsed={section.collapsed}
              editing={editing?.kind === 'section' && editing.id === section.id}
              onHold={view.sections.length > 1 ? reorder.start : undefined}
              onToggle={() => update((state) => toggleSection(state, section.id))}
              onMenu={(event) => openSectionMenu(event, section)}
              onRename={(name) => {
                if (name !== null) update((state) => renameSection(state, section.id, name))
                setEditing(null)
              }}
            />
            <Collapsible isOpen={!section.collapsed}>
              {section.bots.map((bot) => (
                <BotRow key={bot.id} bot={bot} />
              ))}
            </Collapsible>
          </DropSection>
        ))}
        {view.ungrouped.length > 0 && (
          <DropSection label={strings().common.ungrouped} sectionId={null}>
            <SectionHeader
              name={strings().common.ungrouped}
              botIds={view.ungrouped.map((bot) => bot.id)}
              collapsed={sidebar.ungroupedCollapsed}
              onToggle={() => update((state) => ({ ...state, ungroupedCollapsed: !state.ungroupedCollapsed }))}
            />
            <Collapsible isOpen={!sidebar.ungroupedCollapsed}>
              {view.ungrouped.map((bot) => (
                <BotRow key={bot.id} bot={bot} />
              ))}
            </Collapsible>
          </DropSection>
        )}
        {view.archived.length > 0 && <ArchiveSection bots={view.archived} />}
        {view.hidden.length > 0 && (
          <section aria-label={HIDDEN_NAME}>
            <SectionHeader
              name={`${HIDDEN_NAME} ${view.hidden.length}`}
              botIds={view.hidden.map((bot) => bot.id)}
              collapsed={sidebar.hiddenCollapsed}
              onToggle={() => update((state) => ({ ...state, hiddenCollapsed: !state.hiddenCollapsed }))}
            />
            <Collapsible isOpen={!sidebar.hiddenCollapsed}>
              {view.hidden.map((bot) => (
                <BotRow key={bot.id} bot={bot} dimmed />
              ))}
            </Collapsible>
          </section>
        )}
      </div>
    </>
  )
}

function ArchiveSection({ bots }: { bots: Bot[] }) {
  const [isOpen, setIsOpen] = useState(false)
  const name = strings().sidebar.sections.archived
  return (
    <section aria-label={name}>
      <SectionHeader
        name={`${name} ${bots.length}`}
        botIds={bots.map((bot) => bot.id)}
        collapsed={!isOpen}
        onToggle={() => setIsOpen(!isOpen)}
      />
      <Collapsible isOpen={isOpen}>
        {bots.map((bot) => (
          <BotRow key={bot.id} bot={bot} />
        ))}
      </Collapsible>
    </section>
  )
}

function PinnedBot({ bot }: { bot: Bot }) {
  const { openBotMenu, mainBadge } = useSidebar()
  const entry = useBotEntry(bot)
  if (entry.isEditing) {
    return (
      <div className="flex min-w-0 flex-col items-center gap-1.5 rounded-lg bg-hover px-1 pt-2.5 pb-2">
        <StatusAvatar bot={bot} size={60} dotSize={18} status={entry.status} />
        <InlineRename
          value={bot.name}
          label={strings().sidebar.list.botName}
          maxLength={BOT_NAME_MAX}
          onDone={entry.rename}
          className="w-full text-center text-xs"
        />
      </div>
    )
  }
  return (
    <button
      data-bot={bot.id}
      aria-current={entry.isActive}
      onClick={entry.select}
      onContextMenu={(event) => openBotMenu(event, bot)}
      {...entry.peekHandlers}
      className="group relative flex min-w-0 flex-col items-center gap-1.5 rounded-lg pt-2.5 pb-2 text-xs text-ink transition-colors duration-150 aria-current:bg-hover"
    >
      <StatusAvatar bot={bot} size={60} dotSize={18} status={entry.status} />
      <span data-unread={entry.unread > 0 || undefined} className="max-w-full truncate px-1 data-unread:font-semibold">
        {bot.name}
      </span>
      {bot.id === MAIN_BOT_ID && mainBadge}
      <UnreadBadge count={entry.unread} className="absolute top-2 right-3" />
    </button>
  )
}

/** A section a bot row can be dropped on; `sectionId` `null` is 其他. Lit up while a bot hovers it. */
function DropSection({
  label,
  sectionId,
  isDragging,
  insert,
  children,
}: {
  label: string
  sectionId: string | null
  isDragging?: boolean
  insert?: 'before' | 'after'
  children: ReactNode
}) {
  const { update } = useSidebar()
  const [isOver, setIsOver] = useState(false)
  return (
    <section
      aria-label={label}
      data-over={isOver || undefined}
      data-reorder-id={sectionId}
      data-dragging={isDragging || undefined}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(BOT_DRAG_TYPE)) return
        event.preventDefault()
        setIsOver(true)
      }}
      onDragLeave={(event) => {
        // dragleave also fires when the pointer moves onto a child of the section
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)))
          setIsOver(false)
      }}
      onDrop={(event) => {
        setIsOver(false)
        const botId = event.dataTransfer.getData(BOT_DRAG_TYPE)
        if (botId) update((state) => moveToSection(state, botId, sectionId))
      }}
      className="group/section relative rounded-lg transition-colors duration-150 data-over:bg-hover data-dragging:[&>div]:opacity-40!"
    >
      {insert && (
        <span
          data-side={insert}
          className="pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-accent before:absolute before:-top-0.5 before:size-1.5 before:rounded-full before:bg-accent data-[side=before]:-top-1 data-[side=after]:-bottom-1"
        />
      )}
      {children}
    </section>
  )
}

interface HeaderProps {
  name: string
  botIds: string[] // collapsed, the header counts those at work and those that failed
  collapsed: boolean
  editing?: boolean
  onHold?: (press: LongPress) => void
  onToggle: () => void
  onMenu?: (event: MouseEvent) => void
  onRename?: (name: string | null) => void
}

/** Expanded: plain label, chevron on hover. Collapsed: grey pill with a right chevron. */
function SectionHeader({ name, botIds, collapsed, editing, onHold, onToggle, onMenu, onRename }: HeaderProps) {
  const longPress = useLongPress(onHold)
  if (editing && onRename) {
    return (
      <div className="mt-2 flex h-8 items-center px-1.5">
        <InlineRename
          value={name}
          label={strings().sidebar.list.sectionName}
          maxLength={SECTION_NAME_MAX}
          onDone={onRename}
          className="h-7 w-full text-sm"
        />
      </div>
    )
  }
  return (
    <button
      {...longPress.handlers}
      data-movable={onHold ? '' : undefined}
      title={onHold && strings().sidebar.list.reorderSection}
      aria-expanded={!collapsed}
      onClick={onToggle}
      onContextMenu={onMenu}
      className="group mx-auto mt-2 flex h-8 w-full scroll-my-2 items-center rounded-md px-3 text-left text-sm text-muted transition-colors duration-150 hover:text-soft not-aria-expanded:bg-line data-movable:touch-none group-data-dragging/section:relative group-data-dragging/section:z-10 group-data-dragging/section:w-4/5 group-data-dragging/section:cursor-grabbing group-data-dragging/section:bg-surface group-data-dragging/section:text-ink group-data-dragging/section:shadow-pop group-data-dragging/section:scale-none"
    >
      <span className="mr-2 hidden text-accent group-data-dragging/section:block">
        <Icon name="folder" size={15} />
      </span>
      <span className="flex-1 truncate">{name}</span>
      {collapsed && <StatusSummary botIds={botIds} />}
      <span className="transition-opacity duration-150 group-aria-expanded:opacity-0 group-aria-expanded:group-hover:opacity-100 group-data-dragging/section:hidden">
        <Icon name={collapsed ? 'chevron' : 'down'} size={14} />
      </span>
    </button>
  )
}

function StatusSummary({ botIds }: { botIds: string[] }) {
  const { statusOf } = useSidebar()
  const kinds = botIds.map((id) => dotKindOf(statusOf(id)))
  return STATUS_FILTERS.map((kind) => {
    const count = kinds.filter((candidate) => candidate === kind).length
    return (
      count > 0 && (
        <span
          key={kind}
          data-kind={kind}
          className="mr-1.5 flex items-center gap-1 text-xs tabular-nums data-[kind=busy]:text-working data-[kind=deciding]:text-accent data-[kind=failed]:text-danger"
        >
          <StatusDot kind={kind} size={12} />
          {count}
        </span>
      )
    )
  })
}
