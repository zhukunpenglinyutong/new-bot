import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { HarnessEvent, LibraryFile, LibrarySave } from '../../shared/bridge'
import { createDemoBridge } from '../demo/demoBridge'
import { renderDemoApp } from '../demo/renderDemoApp'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

async function openSyncPlan() {
  const { user } = renderDemoApp()
  await user.click(screen.getByRole('button', { name: '展开面板' }))
  const panel = screen.getByRole('complementary', { name: 'Bot 详情' })
  await user.click(within(panel).getByRole('button', { name: '资料库' }))
  await user.click(await within(panel).findByRole('button', { name: /同步方案草稿\.md/ }))
  return { user, dialog: await screen.findByRole('dialog', { name: /的资料库/ }) }
}

it('opens a library file in the app, its Markdown laid out as a document', async () => {
  const { dialog } = await openSyncPlan()
  expect(await within(dialog).findByRole('heading', { name: '冲突怎么处理' })).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: /同步相关反馈清单\.md/ })).toBeInTheDocument()
})

it('opens the linked document from a task result menu with a single read', async () => {
  const bridge = createDemoBridge()
  const read = vi.spyOn(bridge, 'readLibraryFile')
  const { user } = renderDemoApp({
    ...bridge,
    history: async () => [
      {
        seq: 1,
        at: 1,
        kind: 'task-result',
        taskId: 't1',
        title: '整理文档',
        status: 'done',
        text: '已新建 [同步方案草稿.md](sync/同步方案草稿.md)',
      },
    ],
  })
  await user.click(await screen.findByRole('button', { name: '整理文档 · 已完成' }))
  const file = screen.getByRole('button', { name: '同步方案草稿.md' })
  await user.pointer({ target: file, keys: '[MouseRight]' })
  expect(read).not.toHaveBeenCalled()
  await user.click(screen.getByRole('menuitem', { name: '打开文件' }))
  const dialog = await screen.findByRole('dialog', { name: '小满的资料库' })
  const heading = await within(dialog).findByRole('heading', { name: '冲突怎么处理' })
  await waitFor(() => expect(heading).toBeVisible())
  expect(read).toHaveBeenCalledExactlyOnceWith('sync/同步方案草稿.md')
})

it('shows a failed chat link in the library and lets the user open another document', async () => {
  const bridge = createDemoBridge()
  vi.spyOn(bridge, 'readLibraryFile').mockRejectedValueOnce(new Error('资料库里没有这个文件'))
  const { user } = renderDemoApp(bridge)
  await user.click(await screen.findByRole('button', { name: '同步方案草稿.md' }))
  const dialog = within(await screen.findByRole('dialog', { name: '小满的资料库' }))
  expect(await dialog.findByRole('alert')).toHaveTextContent('资料库里没有这个文件')
  await user.click(dialog.getByRole('button', { name: '同步相关反馈清单.md' }))
  expect(await dialog.findByRole('heading', { name: '同步相关反馈清单' })).toBeInTheDocument()
})

it('keeps a late failure from moving another bot’s edit to the wrong chat', async () => {
  const first = Promise.withResolvers<LibraryFile>()
  const bridge = createDemoBridge()
  vi.spyOn(bridge, 'readLibraryFile')
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ path: '日报.md', text: '初稿', modifiedAt: 12 })
  const save = vi.spyOn(bridge, 'saveLibraryFile').mockResolvedValue({ kind: 'changed' })
  const { user } = renderDemoApp({
    ...bridge,
    history: async (botId) => [
      { seq: 1, at: 1, kind: 'bot', text: botId === 'chief' ? '[旧链接](旧.md)' : '[日报](日报.md)' },
    ],
  })
  await user.click(await screen.findByRole('button', { name: '旧链接' }))
  const previous = screen.getByRole('dialog', { name: '小满的资料库' })
  await user.click(within(previous).getByRole('button', { name: '关闭' }))
  await user.click(screen.getByRole('button', { name: /GitHub 数据日报/ }))
  await user.click(await screen.findByRole('button', { name: '日报' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'GitHub 数据日报的资料库' }))
  await user.click(await dialog.findByRole('button', { name: '源码' }))
  await user.type(dialog.getByRole('textbox', { name: '源码' }), '改')
  await act(async () => first.reject(new Error('文件不存在')))
  await user.click(dialog.getByRole('button', { name: '保存' }))
  expect(save).toHaveBeenCalledExactlyOnceWith('repo', '日报.md', '初稿改', 12)
})

it('does not reopen a closed library when the requested file arrives', async () => {
  const read = Promise.withResolvers<LibraryFile>()
  const bridge = createDemoBridge()
  vi.spyOn(bridge, 'readLibraryFile').mockReturnValueOnce(read.promise)
  const { user } = renderDemoApp(bridge)
  await user.click(await screen.findByRole('button', { name: '同步方案草稿.md' }))
  const dialog = screen.getByRole('dialog', { name: '小满的资料库' })
  await user.click(within(dialog).getByRole('button', { name: '关闭' }))
  await waitFor(() => expect(dialog).not.toBeInTheDocument())
  await act(async () => read.resolve({ path: 'sync/同步方案草稿.md', text: '草稿', modifiedAt: 1 }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('keeps the current draft when a save for another file completes with the same text', async () => {
  const pending = Promise.withResolvers<LibrarySave>()
  const bridge = createDemoBridge()
  const save = vi.spyOn(bridge, 'saveLibraryFile').mockReturnValueOnce(pending.promise)
  const { user } = renderDemoApp(bridge)
  await user.click(await screen.findByRole('button', { name: '同步方案草稿.md' }))
  const dialog = within(screen.getByRole('dialog', { name: '小满的资料库' }))
  async function edit() {
    await user.click(await dialog.findByRole('button', { name: '源码' }))
    fireEvent.change(dialog.getByRole('textbox', { name: '源码' }), { target: { value: '新内容' } })
  }
  await edit()
  await user.click(dialog.getByRole('button', { name: '保存' }))
  await user.click(dialog.getByRole('button', { name: '放弃修改' }))
  await user.click(dialog.getByRole('button', { name: '同步相关反馈清单.md' }))
  await edit()
  await act(async () =>
    pending.resolve({
      kind: 'saved',
      file: { path: 'sync/同步方案草稿.md', text: '新内容', modifiedAt: 2 },
      writtenAt: Date.now(),
    }),
  )
  await user.click(dialog.getByRole('button', { name: '保存' }))
  expect(save).toHaveBeenLastCalledWith(
    'chief',
    expect.stringContaining('同步相关反馈清单.md'),
    '新内容',
    expect.any(Number),
  )
})

it('reads the latest version when a bot rewrites the linked file during the first read', async () => {
  const first = Promise.withResolvers<LibraryFile>()
  const listeners = new Set<(event: HarnessEvent) => void>()
  const path = '报告/周报.md'
  const bridge = createDemoBridge()
  const read = vi
    .spyOn(bridge, 'readLibraryFile')
    .mockReturnValueOnce(first.promise)
    .mockResolvedValue({ path, text: '# 新版周报', modifiedAt: 2 })
  const { user } = renderDemoApp({
    ...bridge,
    history: async () => [{ seq: 1, at: 1, kind: 'bot', text: `[周报](file:///library/${path})` }],
    panel: async (botId) => ({ ...(await bridge.panel(botId)), library: [{ kind: 'doc', path, writtenAt: 1 }] }),
    onEvent: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  })
  await user.click(await screen.findByRole('button', { name: '周报' }))
  await act(async () => {
    for (const listener of listeners)
      listener({ kind: 'library', botId: 'chief', library: [{ kind: 'doc', path, writtenAt: 2 }] })
    first.resolve({ path, text: '# 旧版周报', modifiedAt: 1 })
  })
  expect(await screen.findByRole('heading', { name: '新版周报' })).toBeInTheDocument()
  expect(read).toHaveBeenCalledTimes(2)
  expect(read).toHaveBeenLastCalledWith(path)
})

it('shows a PDF in the library dialog without offering the source editor', async () => {
  const path = '合作方案 #1.PDF'
  const bridge = createDemoBridge()
  const { user } = renderDemoApp({
    ...bridge,
    panel: async (botId) => ({
      ...(await bridge.panel(botId)),
      library: [{ path, kind: 'file', writtenAt: 1 }],
    }),
    attachmentUrl: (file) => `attachment:${encodeURIComponent(file)}`,
  })
  await user.click(screen.getByRole('button', { name: '展开面板' }))
  const panel = within(screen.getByRole('complementary', { name: 'Bot 详情' }))
  await user.click(panel.getByRole('button', { name: '资料库' }))
  await user.click(await panel.findByRole('button', { name: /合作方案/ }))
  const dialog = within(await screen.findByRole('dialog', { name: /的资料库/ }))
  const preview = within(await dialog.findByRole('region', { name: path }))
  expect(preview.getByTitle(path).getAttribute('src')).toContain(`attachment:${encodeURIComponent(path)}`)
  expect(dialog.queryByRole('textbox')).not.toBeInTheDocument()
  expect(dialog.queryByRole('button', { name: '版本历史' })).not.toBeInTheDocument()
})

it('edits the source and saves it as a version of the user', async () => {
  const { user, dialog } = await openSyncPlan()
  await user.click(await within(dialog).findByRole('button', { name: '源码' }))
  const source = within(dialog).getByRole('textbox', { name: '源码' })
  await user.type(source, '补一句')
  expect(within(dialog).getByText('有修改，还没保存')).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: '保存' }))
  expect(await within(dialog).findByRole('status')).toHaveTextContent(/已保存/)
  await user.click(within(dialog).getByRole('button', { name: '版本历史' }))
  expect(await within(dialog).findByRole('button', { name: /第 2 版.*你改的/ })).toBeInTheDocument()
  expect(within(dialog).getByText(/\+ 补一句/)).toBeInTheDocument()
})

it('asks before closing over changes that are not saved', async () => {
  const { user, dialog } = await openSyncPlan()
  await user.click(await within(dialog).findByRole('button', { name: '源码' }))
  await user.type(within(dialog).getByRole('textbox', { name: '源码' }), '改')
  await user.click(within(dialog).getByRole('button', { name: '关闭' }))
  expect(await screen.findByRole('dialog', { name: '放弃没保存的修改？' })).toBeInTheDocument()
})

it('hands the selected lines to the message box for the bot to change', async () => {
  const { user, dialog } = await openSyncPlan()
  await user.click(await within(dialog).findByRole('button', { name: '源码' }))
  const source = within(dialog).getByRole('textbox', { name: '源码' })
  if (!(source instanceof HTMLTextAreaElement)) throw new Error('the source is not a text area')
  source.setSelectionRange(source.value.indexOf('## 冲突'), source.value.indexOf('| 情况'))
  fireEvent.mouseUp(source)
  await user.click(within(dialog).getByRole('button', { name: '让它改这段' }))
  expect(screen.getByRole('textbox', { name: /说点什么|发消息/ })).toHaveTextContent(
    '「sync/同步方案草稿.md」第 8–10 行这段',
  )
})
