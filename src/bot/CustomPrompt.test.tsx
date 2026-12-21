import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { MAIN_BOT } from '../../shared/bot'
import { CUSTOM_PROMPT_MAX_CHARS } from '../../shared/limits'
import { CustomPrompt } from './CustomPrompt'
import { createPromptDrafts } from './promptDrafts'

afterEach(cleanup)

const bot = { ...MAIN_BOT, id: 'editor', name: '编辑助手' }
const button = (name: string) => screen.getByRole('button', { name })
const field = () => screen.getByRole('textbox', { name: '自定义提示词' })

function mountPrompt(getCustomPrompt = vi.fn(async (_id: string) => '简短回复')) {
  const bridge = { getCustomPrompt, setCustomPrompt: vi.fn(async (_id: string, _text: string) => {}) }
  const drafts = createPromptDrafts()
  const view = render(<CustomPrompt key={bot.id} bot={bot} bridge={bridge} drafts={drafts} />)
  return { user: userEvent.setup(), bridge, drafts, ...view }
}

it('waits for a successful read before offering to add or edit a prompt', async () => {
  const read = Promise.withResolvers<string>()
  const { user, bridge } = mountPrompt(vi.fn(async () => '已有内容').mockReturnValueOnce(read.promise))
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  read.reject(new Error('无法读取'))
  expect(await screen.findByRole('alert')).toHaveTextContent('无法读取')
  await user.click(button('重试'))
  await user.click(await screen.findByRole('button', { name: '编辑' }))
  expect(bridge.getCustomPrompt).toHaveBeenCalledWith(bot.id)
  expect(field()).toHaveValue('已有内容')
})

it('previews the built-in prompt first and saves only the exact addition for this chat', async () => {
  const { user, bridge } = mountPrompt(vi.fn(async () => ''))
  await user.click(await screen.findByRole('button', { name: '添加' }))
  expect(field()).toHaveAttribute('autofocus')
  expect(button('保存')).toBeDisabled()
  const text = '  先说建议\n\n  再给理由。  '
  await user.type(field(), text)
  await user.click(button('预览提示词'))
  const preview = screen.getByRole('dialog', { name: '提示词预览' })
  expect(preview).toHaveTextContent(/内置系统提示词.*自定义提示词.*先说建议 再给理由。/)
  expect(bridge.setCustomPrompt).not.toHaveBeenCalled()
  await user.click(button('返回编辑'))
  expect(field()).toHaveValue(text)
  fireEvent.keyDown(field(), { key: 'Enter', metaKey: true, isComposing: true })
  expect(bridge.setCustomPrompt).not.toHaveBeenCalled()
  fireEvent.keyDown(field(), { key: 'Enter', metaKey: true })
  expect(await screen.findByRole('status')).toHaveTextContent('已保存')
  expect(bridge.setCustomPrompt).toHaveBeenCalledExactlyOnceWith(bot.id, text)
  await user.click(button('编辑编辑助手的自定义提示词'))
  expect(field()).toHaveValue(text)
})

it('restores the unsaved draft after undoing a clear and deletes only on save', async () => {
  const { user, bridge } = mountPrompt()
  await user.click(await screen.findByRole('button', { name: '编辑' }))
  await user.type(field(), '。')
  await user.click(button('清空'))
  expect(field()).toHaveValue('')
  await user.click(button('撤销清空'))
  expect(field()).toHaveValue('简短回复。')
  await user.click(button('清空'))
  expect(bridge.setCustomPrompt).not.toHaveBeenCalled()
  await user.click(button('保存'))
  expect(bridge.setCustomPrompt).toHaveBeenCalledExactlyOnceWith(bot.id, '')
  expect(await screen.findByRole('status')).toHaveTextContent('已清空')
  expect(button('添加')).toBeInTheDocument()
})

it('asks before discarding a changed draft and leaves the saved text alone', async () => {
  const { user, bridge } = mountPrompt()
  await user.click(await screen.findByRole('button', { name: '编辑' }))
  await user.click(button('清空'))
  await user.click(button('关闭'))
  const confirm = screen.getByRole('dialog', { name: '放弃这次修改？' })
  await user.click(within(confirm).getByRole('button', { name: '取消' }))
  expect(field()).toHaveValue('')
  await user.click(button('取消'))
  await user.click(button('放弃修改'))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await user.click(button('编辑'))
  expect(field()).toHaveValue('简短回复')
  expect(bridge.setCustomPrompt).not.toHaveBeenCalled()
})

it('returns from preview on Escape and asks before dismissing a draft from the backdrop', async () => {
  const { user } = mountPrompt()
  await user.click(await screen.findByRole('button', { name: '编辑' }))
  await user.click(button('清空'))
  await user.click(button('预览提示词'))
  const preview = screen.getByRole('dialog')
  expect(within(preview).queryByText('自定义提示词')).not.toBeInTheDocument()
  fireEvent.keyDown(preview, { key: 'Escape' })
  expect(field()).toHaveValue('')
  await user.click(button('撤销清空'))
  await user.type(field(), '。')
  await user.click(screen.getByRole('dialog'))
  expect(screen.getByRole('dialog', { name: '放弃这次修改？' })).toBeInTheDocument()
})

it('prevents duplicate saves or closing while a save is in flight', async () => {
  const { user, bridge } = mountPrompt()
  const saving = Promise.withResolvers<void>()
  bridge.setCustomPrompt.mockReturnValueOnce(saving.promise)
  await user.click(await screen.findByRole('button', { name: '编辑' }))
  await user.click(button('清空'))
  fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true })
  expect(button('保存中…')).toBeDisabled()
  fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true })
  await user.click(screen.getByRole('dialog'))
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(bridge.setCustomPrompt).toHaveBeenCalledExactlyOnceWith(bot.id, '')
  await act(async () => saving.resolve())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('keeps the full input visible and blocks saving over the limit', async () => {
  const { user, bridge } = mountPrompt()
  await user.click(await screen.findByRole('button', { name: '编辑' }))
  const text = '字'.repeat(CUSTOM_PROMPT_MAX_CHARS + 1)
  fireEvent.change(field(), { target: { value: text } })
  expect(field()).toHaveValue(text)
  expect(screen.getByRole('alert')).toHaveTextContent('最多')
  expect(button('保存')).toBeDisabled()
  fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true })
  expect(bridge.setCustomPrompt).not.toHaveBeenCalled()
})

it('keeps the draft available for retry after a failed save', async () => {
  const { user, bridge } = mountPrompt()
  bridge.setCustomPrompt.mockRejectedValueOnce(new Error('磁盘已满'))
  await user.click(await screen.findByRole('button', { name: '编辑' }))
  await user.type(field(), '。')
  await user.click(button('保存'))
  expect(await screen.findByRole('alert')).toHaveTextContent('磁盘已满')
  expect(field()).toHaveValue('简短回复。')
  await user.click(button('保存'))
  expect(await screen.findByRole('status')).toHaveTextContent('已保存')
})

it('keeps the undo action when a bot is reopened after its draft was cleared', async () => {
  const { user, bridge, drafts, rerender } = mountPrompt()
  await user.click(await screen.findByRole('button', { name: '编辑' }))
  await user.type(field(), '。')
  await user.click(button('清空'))
  rerender(<CustomPrompt key={MAIN_BOT.id} bot={MAIN_BOT} bridge={bridge} drafts={drafts} />)
  rerender(<CustomPrompt key={bot.id} bot={bot} bridge={bridge} drafts={drafts} />)
  await user.click(await screen.findByRole('button', { name: '编辑' }))
  expect(field()).toHaveValue('')
  await user.click(button('撤销清空'))
  expect(field()).toHaveValue('简短回复。')
})

it('does not let an earlier bot’s slow read replace the new bot’s prompt', async () => {
  const slow = Promise.withResolvers<string>()
  const { user, bridge, drafts, rerender } = mountPrompt(
    vi.fn(async () => '另一份提示词').mockReturnValueOnce(slow.promise),
  )
  rerender(<CustomPrompt key={MAIN_BOT.id} bot={MAIN_BOT} bridge={bridge} drafts={drafts} />)
  await user.click(await screen.findByRole('button', { name: '编辑' }))
  await act(async () => slow.resolve('旧提示词'))
  expect(field()).toHaveValue('另一份提示词')
  await user.click(button('清空'))
  await user.click(button('保存'))
  expect(bridge.setCustomPrompt).toHaveBeenCalledExactlyOnceWith(MAIN_BOT.id, '')
})
