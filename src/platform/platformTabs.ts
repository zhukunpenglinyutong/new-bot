import type { Bot } from '../../shared/bot'

/** 平台对话框各页签共用的导航能力：页签切换与打开某个 Bot 的聊天。 */
export interface PlatformDialogProps {
  bots: Bot[]
  go: (tab: 'home' | 'directory' | 'board' | 'flows' | 'exposure') => void
  onOpenBot: (botId: string) => void
}
