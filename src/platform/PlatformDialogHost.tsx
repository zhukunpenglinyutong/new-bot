import { AnimatePresence } from 'motion/react'
import type { Bot } from '../../shared/bot'
import type { AppBridge } from '../../shared/bridge'
import type { Thread } from '../harnessState'
import { PlatformDialog } from './PlatformDialog'
import type { PlatformActions } from './usePlatform'

interface Props {
  isOpen: boolean
  bridge: AppBridge
  platform: PlatformActions
  bots: Bot[]
  threadOf: (botId: string) => Thread
  hasModel: boolean
  onOpenBot: (botId: string) => void
  onClose: () => void
}

/** 平台对话框的宿主：像 MiniAppHost 一样收着进出场动画，App 只决定开不开。 */
export function PlatformDialogHost({ isOpen, bridge, platform, bots, threadOf, hasModel, onOpenBot, onClose }: Props) {
  return (
    <AnimatePresence>
      {isOpen && (
        <PlatformDialog
          bridge={bridge}
          platform={platform}
          bots={bots}
          threadOf={threadOf}
          hasModel={hasModel}
          onOpenBot={onOpenBot}
          onClose={onClose}
        />
      )}
    </AnimatePresence>
  )
}
