import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { DEMO_SIDEBAR } from '../demo/demoData'
import type { MenuEntry } from '../ui/ContextMenu'
import { Composer } from './Composer'

afterEach(cleanup)

// jsdom has no scrollIntoView; it lays nothing out, so there is nothing to scroll
Element.prototype.scrollIntoView = () => {}
// jsdom loads no Tailwind: the box needs its line height to tell one line from several
document.head.insertAdjacentHTML('beforeend', '<style>[role="textbox"] { line-height: 24px }</style>')

interface ComposerOptions {
  isReplying?: boolean
  menu?: MenuEntry[]
  history?: string[]
  initialDraft?: string
}

function renderComposer({ isReplying = false, menu = [], history = [], initialDraft = '' }: ComposerOptions = {}) {
  const onSend = vi.fn(() => true)
  const onAddFiles = vi.fn()
  const onStop = vi.fn()
  const onDraftChange = vi.fn()
  render(
    <Composer
      placeholder="说点什么"
      initialDraft={initialDraft}
      history={history}
      inputRef={createRef()}
      sidebar={DEMO_SIDEBAR}
      botId="chief"
      files={[]}
      menu={menu}
      sendKey="enter"
      isReplying={isReplying}
      onStop={onStop}
      onAddFiles={onAddFiles}
      onRemoveFile={() => {}}
      onCancelQuote={() => {}}
      onDraftChange={onDraftChange}
      onSend={onSend}
    />,
  )
  return {
    user: userEvent.setup(),
    input: screen.getByRole('textbox', { name: '说点什么' }),
    onSend,
    onAddFiles,
    onStop,
    onDraftChange,
  }
}

it('offers to stop the reply while the bot replies and the box is empty', async () => {
  const { user, onStop } = renderComposer({ isReplying: true })
  await user.click(screen.getByRole('button', { name: '停止回复' }))
  expect(onStop).toHaveBeenCalled()
})

it('does not stop the reply with the second click of a double-click on send', async () => {
  const { user, input, onSend, onStop } = renderComposer({ isReplying: true })
  await user.type(input, '再加一句')
  await user.dblClick(screen.getByRole('button', { name: '发送' }))
  expect(onSend).toHaveBeenCalledTimes(1)
  expect(onStop).not.toHaveBeenCalled()
})

it('sends what is written while the bot replies, instead of offering to stop', async () => {
  const { user, input, onSend } = renderComposer({ isReplying: true })
  await user.type(input, '再加一句')
  expect(screen.queryByRole('button', { name: '停止回复' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '发送' }))
  expect(onSend).toHaveBeenCalledWith('再加一句')
})

it('lists the other bots with their sidebar group after an @, and no group for 其他', async () => {
  const { user, input } = renderComposer()
  await user.type(input, '@')
  const menu = screen.getByRole('listbox', { name: '提到 Bot' })
  expect(within(menu).queryByRole('option', { name: /小满/ })).not.toBeInTheDocument()
  expect(within(menu).getByRole('option', { name: /^GitHub 数据日报/ })).toHaveTextContent('我的 App')
  expect(within(menu).getByRole('option', { name: '点子收集箱' })).toBeInTheDocument()
})

it('narrows the list as the user types and puts the highlighted bot in as a chip on Enter, without sending', async () => {
  const { user, input, onSend } = renderComposer()
  await user.type(input, '问问 @g{arrowdown}{enter}')
  expect(within(input).getByText('Bug 反馈整理')).toBeInTheDocument()
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  expect(onSend).not.toHaveBeenCalled()
})

it('sends a picked bot as @name followed by what was typed after it', async () => {
  const { user, input, onSend } = renderComposer()
  await user.type(input, '@')
  await user.click(screen.getByRole('option', { name: /健身教练/ }))
  await user.keyboard('你好{enter}')
  expect(onSend).toHaveBeenCalledWith('@健身教练 你好')
  expect(input).toBeEmptyDOMElement()
})

it('closes the list on Escape, after which Enter sends again', async () => {
  const { user, input, onSend } = renderComposer()
  await user.type(input, '@gi{escape}')
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  await user.keyboard('{enter}')
  expect(onSend).toHaveBeenCalledWith('@gi')
})

it('lists the plus menu after the bots, and picking one runs it and takes the @ out', async () => {
  const onSelect = vi.fn()
  const { user, input } = renderComposer({ menu: [{ label: '规划职责', icon: 'target', onSelect }] })
  await user.type(input, '先 @')
  const options = within(screen.getByRole('listbox')).getAllByRole('option')
  expect(options.at(-2)).toHaveAccessibleName('添加附件')
  expect(options.at(-1)).toHaveAccessibleName('规划职责')
  await user.type(input, '规划{enter}')
  expect(onSelect).toHaveBeenCalled()
  expect(input).toHaveTextContent(/^先$/)
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
})

it('pastes rich text as plain text', async () => {
  const { input } = renderComposer()
  const insertText = vi.fn(() => true)
  document.execCommand = insertText
  const pasted = new Event('paste', { bubbles: true, cancelable: true })
  Object.assign(pasted, { clipboardData: { types: ['text/html', 'text/plain'], getData: () => '纯文本', files: [] } })
  input.dispatchEvent(pasted)
  expect(pasted.defaultPrevented).toBe(true)
  expect(insertText).toHaveBeenCalledWith('insertText', false, '纯文本')
})

it('attaches a pasted screenshot without also putting the picture in the input', () => {
  const { input, onAddFiles } = renderComposer()
  const screenshot = new File([''], 'image.png', { type: 'image/png' })
  const pasted = new Event('paste', { bubbles: true, cancelable: true })
  Object.assign(pasted, { clipboardData: { types: ['Files'], getData: () => '', files: [screenshot] } })
  input.dispatchEvent(pasted)
  expect(pasted.defaultPrevented).toBe(true)
  expect(onAddFiles).toHaveBeenCalledWith([screenshot])
})

it('recalls older messages on Up and newer ones on Down without sending them', async () => {
  const { user, input, onSend, onDraftChange } = renderComposer({ history: ['第一句', '第二句'] })
  await user.click(input)
  await user.keyboard('{arrowup}')
  expect(input).toHaveTextContent('第二句')
  expect(onDraftChange).toHaveBeenLastCalledWith('第二句')
  await user.keyboard('{arrowup}{arrowup}')
  expect(input).toHaveTextContent('第一句')
  await user.keyboard('{arrowdown}')
  expect(input).toHaveTextContent('第二句')
  await user.keyboard('{arrowdown}{arrowdown}')
  expect(input).toBeEmptyDOMElement()
  expect(onSend).not.toHaveBeenCalled()
})

it('returns from a recalled line on Down even when small text leaves room in the box', async () => {
  const { user, input } = renderComposer({ history: ['历史消息'] })
  input.style.lineHeight = '21.6px'
  input.style.paddingBlock = '6px'
  input.style.minHeight = '36px'
  Object.defineProperty(input, 'scrollHeight', { value: 36 })
  await user.click(input)
  await user.keyboard('{arrowup}')
  expect(input).toHaveTextContent('历史消息')
  await user.keyboard('{arrowdown}')
  expect(input).toBeEmptyDOMElement()
})

it('leaves a written draft alone on Up, even with the caret at its beginning', () => {
  const { input, onDraftChange } = renderComposer({ history: ['以前发过的'], initialDraft: '写到一半' })
  document.getSelection()?.collapse(input, 0)
  expect(fireEvent.keyDown(input, { key: 'ArrowUp' })).toBe(true)
  expect(input).toHaveTextContent('写到一半')
  expect(onDraftChange).not.toHaveBeenCalled()
})

it('leaves arrows alone while writing a draft away from its beginning', async () => {
  const { user, input, onDraftChange } = renderComposer({ history: ['以前发过的'] })
  await user.type(input, '正在写')
  const up = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true })
  input.dispatchEvent(up)
  expect(up.defaultPrevented).toBe(false)
  expect(input).toHaveTextContent('正在写')
  expect(onDraftChange).toHaveBeenLastCalledWith('正在写')
})

it('lets a recalled message be edited and sent', async () => {
  const { user, input, onSend } = renderComposer({ history: ['历史消息'] })
  await user.click(input)
  await user.keyboard('{arrowup} 新补充{enter}')
  expect(onSend).toHaveBeenCalledWith('历史消息 新补充')
  expect(input).toBeEmptyDOMElement()
  await user.keyboard('{arrowdown}')
  expect(input).toBeEmptyDOMElement()
})

it('stops browsing when the recalled text is edited so Down does not discard the edit', async () => {
  const { user, input } = renderComposer({ history: ['历史消息'] })
  await user.click(input)
  await user.keyboard('{arrowup}{end} 修改{arrowdown}')
  expect(input).toHaveTextContent('历史消息 修改')
})

it('keeps the recalled text when sending is refused', async () => {
  const { user, input, onSend } = renderComposer({ history: ['历史消息'] })
  onSend.mockReturnValue(false)
  await user.click(input)
  await user.keyboard('{arrowup}{enter}')
  expect(input).toHaveTextContent('历史消息')
  await user.keyboard('{arrowdown}')
  expect(input).toBeEmptyDOMElement()
})

it('rebuilds bot mention chips when a message is recalled', async () => {
  const { user, input, onSend } = renderComposer({ history: ['问问 @健身教练 今天练什么'] })
  await user.click(input)
  await user.keyboard('{arrowup}')
  expect(within(input).getByText('健身教练')).toBeInTheDocument()
  await user.keyboard('{enter}')
  expect(onSend).toHaveBeenCalledWith('问问 @健身教练 今天练什么')
})

it('leaves Up and Down to the mention menu while it is open', async () => {
  const { user, input, onDraftChange } = renderComposer({ history: ['历史消息'] })
  await user.type(input, '@g{arrowup}{arrowdown}')
  expect(screen.getByRole('listbox')).toBeInTheDocument()
  expect(input).toHaveTextContent('@g')
  expect(onDraftChange).not.toHaveBeenCalledWith('历史消息')
})

it('does not recall history while a mention query has no candidates', async () => {
  const { user, input } = renderComposer({ history: ['历史消息'] })
  await user.type(input, '@不存在的名字{arrowup}')
  expect(input).toHaveTextContent('@不存在的名字')
})

it('leaves Up and Down to the input method while composing', async () => {
  const { user, input } = renderComposer({ history: ['历史消息'] })
  await user.click(input)
  expect(fireEvent.keyDown(input, { key: 'ArrowUp', isComposing: true })).toBe(true)
  expect(input).toBeEmptyDOMElement()
  await user.keyboard('{arrowup}')
  expect(fireEvent.keyDown(input, { key: 'ArrowDown', isComposing: true })).toBe(true)
  expect(input).toHaveTextContent('历史消息')
})

it('leaves modified arrows and text selections to the editor', async () => {
  const { user, input } = renderComposer({ history: ['历史消息'] })
  await user.click(input)
  for (const modifier of ['shiftKey', 'ctrlKey', 'metaKey', 'altKey']) {
    expect(fireEvent.keyDown(input, { key: 'ArrowUp', [modifier]: true })).toBe(true)
  }
  await user.keyboard('{arrowup}')
  document.getSelection()?.selectAllChildren(input)
  expect(fireEvent.keyDown(input, { key: 'ArrowDown' })).toBe(true)
  expect(input).toHaveTextContent('历史消息')
})

it('moves through multiline history only at the beginning and end of the text', async () => {
  const { user, input } = renderComposer({ history: ['较早的消息', '第一行\n第二行'] })
  await user.click(input)
  await user.keyboard('{arrowup}')
  expect(input).toHaveTextContent('第一行 第二行')
  const node = input.firstChild
  if (!node) throw new Error('The recalled text is missing')
  document.getSelection()?.collapse(node, 4)
  expect(fireEvent.keyDown(input, { key: 'ArrowUp' })).toBe(true)
  expect(fireEvent.keyDown(input, { key: 'ArrowDown' })).toBe(true)
  document.getSelection()?.collapse(input, 0)
  await user.keyboard('{arrowup}')
  expect(input).toHaveTextContent('较早的消息')
  await user.keyboard('{arrowdown}')
  expect(input).toHaveTextContent('第一行 第二行')
  await user.keyboard('{arrowdown}')
  expect(input).toBeEmptyDOMElement()
})

it('leaves an empty history unchanged', async () => {
  const { user, input } = renderComposer()
  await user.click(input)
  expect(fireEvent.keyDown(input, { key: 'ArrowUp' })).toBe(true)
  expect(fireEvent.keyDown(input, { key: 'ArrowDown' })).toBe(true)
  expect(input).toBeEmptyDOMElement()
})
