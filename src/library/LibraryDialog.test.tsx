import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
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
