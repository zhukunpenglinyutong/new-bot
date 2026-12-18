import { AnimatePresence, motion } from 'motion/react'
import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef, useState } from 'react'
import { type Bot, newBotId } from '../../shared/bot'
import type { AppBridge } from '../../shared/bridge'
import type { SidebarState } from '../../shared/sidebar'
import { CreateBotDialog } from '../bot/CreateBotDialog'
import type { Thread } from '../harnessState'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { ContextMenu } from '../ui/ContextMenu'
import { PANEL_TRANSITION } from '../ui/motion'
import { useHotkey } from '../ui/useHotkey'
import { useNow } from '../ui/useNow'
import { ELAPSED_REFRESH_MS } from '../elapsedLabel'
import { BotStatusCard, type CardAnchor } from './BotStatusCard'
import { botStatusOf } from './botStatus'
import { SidebarContext } from './SidebarContext'
import { SidebarList } from './SidebarList'
import { SidebarRail } from './SidebarRail'
import { resolveDrag, resolveKey, SIDEBAR_MAX, type SidebarLayout } from './sidebarLayout'
import { sidebarMenu } from './sidebarMenu'
import { createBot } from './sidebarState'
import { useSidebarMenus } from './useSidebarMenus'
import { strings } from '../../shared/strings'

interface Props {
  activeId: string
  collapsed: boolean
  width: number
  isMac: boolean
  sidebar: SidebarState
  thread: (botId: string) => Thread
  onSidebarChange: (update: (state: SidebarState) => SidebarState) => void
  onSelect: (id: string) => void
  onToggle: () => void
  onLayout: (next: SidebarLayout) => void
  onUsage: () => void
  onSettings: () => void
  onSearchChats: AppBridge['searchChats']
  mainBadge?: ReactNode
  newBotName?: string
  platformEntry?: { installed: boolean; unread: number } // undefined: the device and demo sidebars have no platform entry
  onOpenPlatform: () => void
}

/** The icon rail and the bot list beside it: the list's width (dragged live here and handed to the app on release, or keyboard), folding it away, and the overlays their parts open. */
export function Sidebar({
  activeId,
  collapsed,
  width,
  isMac,
  sidebar,
  thread,
  onSidebarChange,
  onSelect,
  onToggle,
  onLayout,
  onUsage,
  onSettings,
  onSearchChats,
  mainBadge,
  newBotName,
  platformEntry,
  onOpenPlatform,
}: Props) {
  const menus = useSidebarMenus()
  const [creating, setCreating] = useState(false)
  const [searchFocusNonce, setSearchFocusNonce] = useState(0)
  const [peeking, setPeeking] = useState<{ botId: string; anchor: CardAnchor } | null>(null)
  const now = useNow(ELAPSED_REFRESH_MS) // a bot falls asleep without an event saying so
  const statusOf = (botId: string) =>
    botStatusOf(botId, thread(botId), sidebar.seenAt[botId] ?? 0, botId === activeId, now)
  const peekedBot = peeking && sidebar.bots.find((bot) => bot.id === peeking.botId)
  const createAndOpen = (bot: Pick<Bot, 'name' | 'shape' | 'color'>) => {
    const id = newBotId()
    onSidebarChange((state) => createBot(state, { id, ...bot }))
    onSelect(id)
  }

  const dragStart = useRef<{ x: number; width: number; layout: SidebarLayout } | null>(null)
  const [live, setLive] = useState<SidebarLayout | null>(null)
  const isCollapsed = live ? live.collapsed : collapsed
  const shownWidth = live && !live.collapsed ? live.width : width
  // keep the collapse/expand morph animated even mid-drag; plain width changes follow the pointer instantly
  const [morphing, setMorphing] = useState(false)
  const [prevCollapsed, setPrevCollapsed] = useState(isCollapsed)
  if (prevCollapsed !== isCollapsed) {
    setPrevCollapsed(isCollapsed)
    setMorphing(true)
    if (isCollapsed) setSearchFocusNonce(0)
  }

  const isMacPlatform = isMac || /Mac/i.test(navigator.platform)
  // event.code, not event.key: on macOS Option+F yields 'ƒ' as key and would type it into a focused field
  useHotkey((event) => {
    if (event.code !== 'KeyF' || event.shiftKey) return
    const isPrimary =
      (isMacPlatform ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) && !event.altKey
    const isAlt = event.altKey && !event.metaKey && !event.ctrlKey
    if (!isPrimary && !isAlt) return
    event.preventDefault()
    if (isCollapsed) onLayout({ collapsed: false, width })
    setSearchFocusNonce((nonce) => nonce + 1)
  })

  const listWidth = isCollapsed ? 0 : shownWidth

  const startDrag = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault() // no text selection while dragging
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const layout: SidebarLayout = collapsed ? { collapsed } : { collapsed, width }
    dragStart.current = { x: e.clientX, width: listWidth, layout }
    setLive(layout)
  }
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const start = dragStart.current
    if (!start) return
    const layout = resolveDrag(start.layout.collapsed, start.width + e.clientX - start.x)
    dragStart.current = { ...start, layout }
    setLive(layout)
  }
  const endDrag = () => {
    const start = dragStart.current
    dragStart.current = null
    setLive(null)
    if (start) onLayout(start.layout)
  }
  const nudge = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const next = resolveKey(collapsed, width, e.key)
    if (!next) return
    e.preventDefault()
    onLayout(next)
  }

  return (
    <SidebarContext
      value={{
        sidebar,
        update: onSidebarChange,
        activeId,
        select: onSelect,
        thread,
        statusOf,
        peek: (botId, entry) => setPeeking({ botId, anchor: cardAnchor(entry) }),
        unpeek: () => setPeeking(null),
        editing: menus.editing,
        setEditing: menus.setEditing,
        openBotMenu: menus.openBotMenu,
        openSectionMenu: menus.openSectionMenu,
        searchChats: onSearchChats,
        mainBadge,
      }}
    >
      <aside data-sidebar className="relative flex shrink-0 border-r border-line bg-side">
        <SidebarRail
          collapsed={isCollapsed}
          isMac={isMac}
          onToggle={onToggle}
          onUsage={onUsage}
          onSettings={onSettings}
          platformEntry={platformEntry}
          onOpenPlatform={onOpenPlatform}
        />
        <AnimatePresence initial={false}>
          {!isCollapsed && (
            // clip here, not on the aside, so the resize handle can straddle the border
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: shownWidth }}
              exit={{ width: 0, transition: PANEL_TRANSITION }}
              transition={live && !morphing ? { duration: 0 } : PANEL_TRANSITION}
              onAnimationComplete={() => setMorphing(false)}
              className="h-full overflow-hidden"
            >
              {/* fixed-width inner box so text never reflows while the outer width animates */}
              {/* the list's frame starts under the 60px top bar: on recent macOS the window buttons reach across the rail's edge */}
              <div
                className="relative h-full before:pointer-events-none before:absolute before:inset-x-0 before:top-[60px] before:bottom-0 before:border-t before:border-l before:border-line"
                style={{ width: shownWidth }}
              >
                <SidebarList isMac={isMac} searchFocusNonce={searchFocusNonce} onCreate={() => setCreating(true)} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={strings().sidebar.rail.resize}
          tabIndex={0}
          aria-valuenow={listWidth}
          aria-valuemin={0}
          aria-valuemax={SIDEBAR_MAX}
          onPointerDown={startDrag}
          onPointerMove={drag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onKeyDown={nudge}
          // 12px invisible hit area centered on the border; a 2px accent line only on keyboard focus
          className="group absolute inset-y-0 -right-1.5 z-10 w-3 cursor-col-resize touch-none outline-none"
        >
          <span className="absolute inset-y-0 left-[5px] w-0.5 bg-accent opacity-0 group-focus-visible:opacity-100" />
        </div>
        <AnimatePresence>
          {peeking && peekedBot && !menus.menu && (
            <BotStatusCard
              key={peeking.botId}
              bot={peekedBot}
              thread={thread(peeking.botId)}
              status={statusOf(peeking.botId)}
              anchor={peeking.anchor}
            />
          )}
        </AnimatePresence>
        <AnimatePresence>
          {menus.menu && (
            <ContextMenu
              key={`${menus.menu.x},${menus.menu.y}`}
              x={menus.menu.x}
              y={menus.menu.y}
              {...sidebarMenu(sidebar, menus.menu.target, {
                update: onSidebarChange,
                setEditing: menus.setEditing,
                setConfirmation: menus.setConfirmation,
              })}
              onClose={menus.closeMenu}
            />
          )}
        </AnimatePresence>
        <AnimatePresence>
          {menus.confirmation && <ConfirmDialog {...menus.confirmation} onClose={() => menus.setConfirmation(null)} />}
        </AnimatePresence>
        <AnimatePresence>
          {creating && (
            <CreateBotDialog initialName={newBotName} onCreate={createAndOpen} onClose={() => setCreating(false)} />
          )}
        </AnimatePresence>
      </aside>
    </SidebarContext>
  )
}

const CARD_GAP = 8

/** Beside the sidebar, level with the entry: hanging down from its top in the upper half of the window, standing on its bottom in the lower. */
function cardAnchor(entry: Element): CardAnchor {
  const box = entry.getBoundingClientRect()
  const left = (entry.closest('[data-sidebar]') ?? entry).getBoundingClientRect().right + CARD_GAP
  return box.top < window.innerHeight / 2 ? { left, top: box.top } : { left, bottom: window.innerHeight - box.bottom }
}
