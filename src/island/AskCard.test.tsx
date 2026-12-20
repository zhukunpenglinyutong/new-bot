import { act, cleanup, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { renderDemoApp } from '../demo/renderDemoApp'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const QUESTION = /^第三天下午要不要订岚山小火车/

/** The travel bot's chat, where one question waits; tail: the resting island's button naming it, not its line in the chat. */
async function openTravelChat() {
  const app = renderDemoApp()
  const travel = await screen.findByRole('button', { name: /旅行计划/ })
  await app.user.click(travel)
  const messages = screen.getByTestId('messages')
  const tail = () =>
    screen.queryAllByRole('button', { name: QUESTION }).find((button) => !messages.contains(button)) ?? null
  return { ...app, travel, messages, tail }
}

it('shows in the sidebar that a bot waits on the user, until the user answers on the island', async () => {
  const { user, travel, tail } = await openTravelChat()
  expect(within(travel).getByText('等你决定 · 1 件')).toBeInTheDocument()
  await user.click(tail() ?? document.body)
  await user.click(screen.getByRole('button', { name: '先不订' }))
  expect(within(travel).queryByText('等你决定 · 1 件')).not.toBeInTheDocument()
})

it('answers a question with one click on the island, sent as a reply quoting it', async () => {
  const { user, messages, tail } = await openTravelChat()
  await user.click(tail() ?? document.body)
  await user.click(screen.getByRole('button', { name: '订下午 2 点那班' }))
  expect(await within(messages).findByText('你选了「订下午 2 点那班」')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '先不订' })).not.toBeInTheDocument()
  expect(tail()).toBeNull()
})

it.each(['typed', 'picked'])('restores the question and sidebar count when the %s answer is deleted', async (how) => {
  const { user, bridge, travel, messages, tail } = await openTravelChat()
  if (how === 'typed') {
    await user.type(screen.getByRole('textbox', { name: /说点什么/ }), '先不订{enter}')
  } else {
    await user.click(tail() ?? document.body)
    await user.click(screen.getByRole('button', { name: '先不订' }))
  }
  await within(messages).findByText(/收到，已记录/, undefined, { timeout: 3000 })
  expect(tail()).toBeNull()
  expect(within(travel).queryByText('等你决定 · 1 件')).not.toBeInTheDocument()
  const answer = (await bridge.history('travel')).findLast((entry) => entry.kind === 'user')
  if (!answer) throw new Error('Missing reply')
  await act(() => bridge.deleteMessages('travel', [answer.seq]))
  expect(within(messages).getByRole('button', { name: QUESTION })).toBeInTheDocument()
  expect(tail()).toBeInTheDocument()
  expect(within(travel).getByText('等你决定 · 1 件')).toBeInTheDocument()
})

it('opens the island on an ask from its line in the chat, and folds it away with Escape', async () => {
  const { user, messages } = await openTravelChat()
  await user.click(within(messages).getByRole('button', { name: QUESTION }))
  expect(screen.getByRole('button', { name: '忽略' })).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('button', { name: '忽略' })).not.toBeInTheDocument()
})

it('lets an ask go without answering it, and takes that back', async () => {
  const { user, messages, tail } = await openTravelChat()
  await user.click(tail() ?? document.body)
  await user.click(screen.getByRole('button', { name: '忽略' }))
  expect(await within(messages).findByText('你忽略了这件')).toBeInTheDocument()
  expect(tail()).toBeNull()
  await user.click(screen.getByRole('button', { name: '撤销' }))
  expect(await within(messages).findByRole('button', { name: QUESTION })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '先不订' })).toBeInTheDocument()
})

it('keeps the island question and badge while the user asks about another topic', async () => {
  const { user, travel, messages, tail } = await openTravelChat()
  await user.type(screen.getByRole('textbox', { name: /说点什么/ }), '明天几点开会？{enter}')
  await within(messages).findByText(/收到，已记录/, undefined, { timeout: 3000 })
  expect(within(messages).getByRole('button', { name: QUESTION })).toBeInTheDocument()
  expect(tail()).toBeInTheDocument()
  expect(within(travel).getByText('等你决定 · 1 件')).toBeInTheDocument()
})
