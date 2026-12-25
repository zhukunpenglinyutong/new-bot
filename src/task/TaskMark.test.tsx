import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { Bot } from '../../shared/bot'
import type { TaskView } from '../../shared/bridge'
import appIcon from '../appIcon.webp'
import { TaskMark } from './TaskMark'

afterEach(cleanup)

const bot: Bot = { id: 'dev', name: 'Dev', shape: 'cat', color: '#1BA9C8' }
const task: TaskView = {
  id: 't1',
  title: 'Review',
  status: 'running',
  statusText: '',
  createdAt: 100,
  endedAt: null,
  requestedBy: 'chief',
  isRoutine: false,
}

it('shows the executing bot at the requested size and keeps the status badge', () => {
  const { container } = render(
    <TaskMark bot={bot} task={task} size={28}>
      <span>Running</span>
    </TaskMark>,
  )
  expect(container.querySelector('[data-avatar-of="dev"] svg')).toHaveAttribute('width', '28')
  expect(screen.getByText('Running')).toBeInTheDocument()
})

it('falls back to the app icon when the executing bot is unavailable', () => {
  render(<TaskMark bot={undefined} task={task} size={18} />)
  expect(screen.getByAltText('')).toHaveAttribute('src', appIcon)
})

it('keeps the coding agent logo in place of the bot avatar', () => {
  const agent = { id: 'claude', name: 'Claude Code', model: 'claude-opus-5-5', sessionId: 's-42', dir: 'repos/app' }
  const { container } = render(<TaskMark bot={bot} task={{ ...task, agent }} size={20} />)
  expect(container.querySelector('[data-avatar-of]')).toBeNull()
  expect(container.querySelector('svg')).toHaveAttribute('width', '10')
})
