import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { ProtocolField } from './ProtocolField'

afterEach(cleanup)

it('shows the three request paths only inside the protocol menu and selects with the keyboard', async () => {
  const user = userEvent.setup()
  const change = vi.fn()
  render(<ProtocolField value="responses" onChange={change} />)
  const trigger = screen.getByRole('button', { name: '接口协议 Responses' })
  expect(screen.queryByText('/responses')).not.toBeInTheDocument()
  await user.click(trigger)
  const choices = within(screen.getByRole('menu', { name: '接口协议' }))
  expect(choices.getByRole('menuitemcheckbox', { name: 'Chat Completions' })).toHaveAccessibleDescription(
    '/chat/completions',
  )
  expect(choices.getByRole('menuitemcheckbox', { name: 'Responses', checked: true })).toHaveAccessibleDescription(
    '/responses',
  )
  expect(choices.getByRole('menuitemcheckbox', { name: 'Messages' })).toHaveAccessibleDescription('/messages')
  expect(choices.getByRole('menuitemcheckbox', { checked: true })).toHaveFocus()
  await user.keyboard('{ArrowDown}{Enter}')
  expect(change).toHaveBeenCalledWith('messages')
})
