import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { MobileSettings } from './MobileSettings'

it('requires a code and a deliberate per-bot choice on the computer', async () => {
  const user = userEvent.setup()
  const answer = vi.fn(async () => {})
  const bridge = {
    answer,
    read: async () => ({
      isOn: true,
      invitation: null,
      pending: { id: 'request', phone: 'Phone' },
      phones: [],
      bots: [
        { id: 'chief', name: 'Main' },
        { id: 'second', name: 'Other' },
      ],
    }),
    setEnabled: vi.fn(),
    cancel: vi.fn(),
    invite: vi.fn(),
    revoke: vi.fn(),
    subscribe: () => () => {},
  }
  render(<MobileSettings bridge={bridge} />)
  const allow = await screen.findByRole('button', { name: '允许查看' })
  expect(allow).toBeDisabled()
  await user.type(screen.getByLabelText('手机上的 6 位核对码'), '123456')
  expect(allow).toBeDisabled()
  await user.click(screen.getByRole('checkbox', { name: 'Main' }))
  await user.click(allow)
  expect(answer).toHaveBeenCalledWith('request', { code: '123456', botIds: ['chief'] })
})
