import type { ReactNode } from 'react'
import type { Bot } from '../../shared/bot'
import type { TaskView } from '../../shared/bridge'
import appIcon from '../appIcon.webp'
import { BotAvatar } from '../bot/BotAvatar'
import { ModelLogo } from '../settings/ModelLogo'

interface Props {
  bot: Bot | undefined
  task: TaskView
  size: number
  children?: ReactNode
}

export function TaskMark({ bot, task, size, children }: Props) {
  return (
    <span className="relative inline-flex shrink-0">
      {task.agent ? (
        <ModelLogo model={task.agent.name} size={size} />
      ) : bot ? (
        <BotAvatar bot={bot} size={size} animated={false} />
      ) : (
        <img src={appIcon} alt="" style={{ width: size, height: size }} className="block" />
      )}
      {children}
    </span>
  )
}
