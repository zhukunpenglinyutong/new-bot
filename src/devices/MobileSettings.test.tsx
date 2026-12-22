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
      pending: { id: 'request', phone: 'Phone', canChoose: true, canHandoff: true, recipient: 'example.org' },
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
  const send = screen.getByRole('checkbox', { name: '发送文字给电脑主模型' })
  const handoff = screen.getByRole('checkbox', { name: '接受手机委托的纯文字任务' })
  expect(handoff).toBeDisabled()
  expect(send).toBeDisabled()
  const read = screen.getByRole('checkbox', { name: '查看近期对话、任务与问题' })
  await user.click(read)
  await user.click(send)
  expect(handoff).not.toBeChecked()
  await user.click(handoff)
  await user.click(read)
  expect(send).not.toBeChecked()
  await user.click(allow)
  expect(answer).toHaveBeenCalledWith('request', { code: '123456', botIds: ['chief'] })
})
