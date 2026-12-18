import { AnimatePresence } from 'motion/react'
import type { AppBridge } from '../../shared/bridge'
import type { Thread } from '../harnessState'
import { LibraryDialog } from './LibraryDialog'

interface Props {
  file: { botId: string; path: string } | null
  bridge: AppBridge
  threadOf: (botId: string) => Thread
  botName: (botId: string) => string
  onAsk: (botId: string, text: string) => void
  onClose: () => void
}

/** 资料库弹窗的宿主：像 MiniAppHost 一样收着进出场动画，App 只决定开不开。 */
export function LibraryDialogHost({ file, bridge, threadOf, botName, onAsk, onClose }: Props) {
  return (
    <AnimatePresence>
      {file && (
        <LibraryDialog
          botId={file.botId}
          botName={botName(file.botId)}
          library={threadOf(file.botId).panel.library}
          path={file.path}
          reader={bridge}
          onAsk={(text) => {
            onAsk(file.botId, text)
            onClose()
          }}
          onClose={onClose}
        />
      )}
    </AnimatePresence>
  )
}
