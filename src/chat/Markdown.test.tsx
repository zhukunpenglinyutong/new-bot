import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { Markdown } from './Markdown'
import { NavigationContext } from '../NavigationContext'
import { MentionContext } from './MentionContext'

afterEach(cleanup)

const LIBRARY_IMAGE = '/Users/me/data/library/UI参考/海报 1.png'
const LIBRARY_IMAGE_URL = 'file:///Users/me/data/library/UI%E5%8F%82%E8%80%83/%E6%B5%B7%E6%8A%A5%201.png'

const SKILL = {
  name: 'pdf',
  description: 'For PDFs.',
  source: { kind: 'local' as const, root: '/x', path: '/x' },
  installedAt: 1,
  fileCount: 1,
  scripts: [],
  isUserInvoked: false,
  uses: 0,
  lastUsedAt: null,
}

function renderReply(text: string, openFile = vi.fn(), openSkill = vi.fn()) {
  render(
    <NavigationContext
      value={{
        openBot: vi.fn(),
        openMessage: vi.fn(),
        openFlow: vi.fn(),
        openFlows: vi.fn(),
        openDuty: vi.fn(),
        openSkill,
        openSkillFiles: vi.fn(),
        openMiniApp: vi.fn(),
        openTask: vi.fn(),
      }}
    >
      <MentionContext
        value={{
          chatBotId: 'chief',
          bots: [],
          open: vi.fn(),
          flows: [],
          miniApps: [],
          thumbUrl: () => '',
          attachmentUrl: (path) => `attachment:${path}`,
          openFile,
          skills: [
            { ...SKILL, botId: 'chief' },
            { ...SKILL, botId: 'balance' },
          ],
        }}
      >
        <Markdown text={text} />
      </MentionContext>
    </NavigationContext>,
  )
  return openFile
}

it('bolds a phrase that ends in Chinese punctuation and runs straight into more text', () => {
  render(<Markdown text="**「没找到」**是指路径写错了" />)
  expect(screen.getByText('「没找到」', { selector: 'strong' })).toBeInTheDocument()
})

it.each([
  [LIBRARY_IMAGE_URL, LIBRARY_IMAGE],
  ['海报/初稿%20%231.PNG', '海报/初稿 #1.PNG'],
  ['</Users/me/海报 1.webp>', '/Users/me/海报 1.webp'],
  ['file:///E:/生图专用/图%201.jpg', 'E:/生图专用/图 1.jpg'],
  ['<E:\\图片\\_草稿\\图 1.jpeg>', 'E:/图片/_草稿/图 1.jpeg'],
  ['E:/project/海报.gif', 'E:/project/海报.gif'],
])('loads %s through the attachment service using the decoded local path', (target, path) => {
  renderReply(`![海报](${target})`)
  expect(screen.getByRole('img', { name: '海报' })).toHaveAttribute('src', `attachment:${path}`)
})

it.each([
  'https://example.com/a.png',
  '//example.com/a.png',
  'file://host/share/a.png',
  '%5C%5Chost%5Cshare%5Ca.png',
  'data:image/png;base64,AAAA',
  'javascript:alert(1)',
  'a%00.png',
  'a%FF.png',
  'file:///library/report.pdf',
  'file:///library/%2e%2e/secret.png',
  'E:\\library\\..\\secret.png',
  'image.svg',
])('leaves %s as the description without loading it or offering a preview', (target) => {
  renderReply(`![海报](${target})`)
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(screen.getByText('海报')).toBeInTheDocument()
})

it('removes the broken preview and keeps the description when an image is unavailable on a device', () => {
  renderReply(`![海报](${LIBRARY_IMAGE_URL})`)
  fireEvent.error(screen.getByRole('img'))
  expect(screen.getByText(/海报/)).toBeVisible()
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.queryByRole('img')).toBeNull()
})

it('opens the file a file:// link points to', () => {
  const openFile = renderReply(`[原图链接](${LIBRARY_IMAGE_URL})`)
  fireEvent.click(screen.getByRole('button', { name: '原图链接' }))
  expect(openFile).toHaveBeenCalledWith(LIBRARY_IMAGE)
})

it.each([
  ['082-平台组件使用说明.md', '082-平台组件使用说明.md'],
  ['报告/周报%20%231.md#摘要', '报告/周报 #1.md'],
  ['notes%5Cfile.md', 'notes\\file.md'],
  ['/Users/me/library/说明.md', '/Users/me/library/说明.md'],
  ['C:/data/library/说明.md', 'C:/data/library/说明.md'],
  ['file:///C:/data/library/说明.md', 'C:/data/library/说明.md'],
  ['C:\\data\\library\\说明.md', 'C:/data/library/说明.md'],
  ['C:\\Users\\alice\\.new-bot\\data\\library\\说明.md', 'C:/Users/alice/.new-bot/data/library/说明.md'],
  ['C:\\_files\\报告%20%231.md', 'C:/_files/报告 #1.md'],
  ['<C:\\Users\\alice\\.new-bot\\项目 1.md>', 'C:/Users/alice/.new-bot/项目 1.md'],
])('opens %s through the library using the target rather than the displayed name', (target, path) => {
  const openFile = renderReply(`[查看说明](${target})`)
  fireEvent.click(screen.getByRole('button', { name: '查看说明' }))
  expect(openFile).toHaveBeenCalledWith(path)
})

it('copies the Windows path from a reference link without changing an inline code sample', async () => {
  const user = userEvent.setup()
  const path = 'D:\\工作\\.new-bot\\data\\library\\周报.md'
  const example = `[示例](${path})`
  renderReply(`[周报][file]\n\n\`${example}\`\n\n[file]: ${path}`)
  expect(screen.getByRole('code')).toHaveTextContent(example)
  await user.pointer({ target: screen.getByRole('button', { name: '周报' }), keys: '[MouseRight]' })
  await user.click(screen.getByRole('menuitem', { name: '复制路径' }))
  expect(await navigator.clipboard.readText()).toBe('D:/工作/.new-bot/data/library/周报.md')
})

it('keeps parent directories in Windows paths out of the library links', () => {
  renderReply('[越界](C:\\library\\..\\私有.md)')
  expect(screen.queryByRole('button')).toBeNull()
})

it('copies the decoded path from the file menu without opening the file', async () => {
  const user = userEvent.setup()
  const openFile = renderReply(`[原图](${LIBRARY_IMAGE_URL})`)
  await user.pointer({ target: screen.getByRole('button', { name: '原图' }), keys: '[MouseRight]' })
  await user.click(screen.getByRole('menuitem', { name: '复制路径' }))
  expect(await navigator.clipboard.readText()).toBe(LIBRARY_IMAGE)
  await waitFor(() => expect(screen.getByRole('menuitem', { name: '已复制' })).toBeVisible())
  expect(openFile).not.toHaveBeenCalled()
})

it('keeps web URLs ending in file extensions as external links', () => {
  const url = 'https://example.com/guide.md'
  renderReply(`[网页](${url})`)
  expect(screen.getByRole('link', { name: '网页' })).toHaveAttribute('href', url)
})

it('leaves invalid and unsafe file targets as plain text', () => {
  renderReply(
    '[无效](%FF.md) [越界](%2e%2e/私有.md) [共享](file://host/share.md) [脚本](javascript:alert(1)) [换行](a%0Ab.md)',
  )
  expect(screen.getByText(/无效/)).toHaveTextContent('无效 越界 共享 脚本 换行')
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
})

it('opens a library image at full size when clicked', () => {
  renderReply(`![海报](${LIBRARY_IMAGE_URL})`)
  fireEvent.click(screen.getByRole('button', { name: '查看 海报' }))
  expect(screen.getByRole('dialog', { name: '海报' })).toBeInTheDocument()
})

it('previews a linked local image without opening the enclosing file link', async () => {
  const openFile = renderReply('[![海报](图片/海报.png)](说明.md)')
  fireEvent.click(screen.getByRole('button', { name: '查看 海报' }))
  expect(openFile).not.toHaveBeenCalled()
  await waitFor(() => expect(screen.getByRole('dialog', { name: '海报' })).toBeVisible())
})

it("opens a skill named in a reply, the chat's own unless the link says whose", () => {
  const openSkill = vi.fn()
  renderReply('用 [pdf](skill:pdf) 和 [pdf](skill:balance/pdf)', vi.fn(), openSkill)
  const [own, theirs] = screen.getAllByRole('button', { name: 'pdf' })
  fireEvent.click(own)
  fireEvent.click(theirs)
  expect(openSkill.mock.calls).toEqual([
    ['chief', 'pdf'],
    ['balance', 'pdf'],
  ])
})

it('leaves a skill no bot has as plain text', () => {
  renderReply('[xlsx](skill:xlsx)')
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.getByText('xlsx')).toBeInTheDocument()
})

it('aligns numeric columns including the header and leaves mixed values alone', () => {
  render(
    <Markdown
      text={
        '| 仓库 | 新增 | 趋势 | 备注 |\n| --- | --- | --- | --- |\n| A | +1,200 | −18.6% | 12 |\n| B | — | 4% | 暂缺 |\n| **合计** | **1,200** | — | |'
      }
    />,
  )
  for (const value of ['新增', '趋势']) {
    expect(screen.getByRole('columnheader', { name: value })).toHaveStyle({ textAlign: 'right' })
  }
  for (const value of ['+1,200', '−18.6%', '1,200']) {
    expect(screen.getByRole('cell', { name: value })).toHaveStyle({ textAlign: 'right' })
  }
  expect(screen.getByRole('cell', { name: '12' })).not.toHaveStyle({ textAlign: 'right' })
})

it('respects explicit Markdown alignment even on numeric columns', () => {
  render(<Markdown text={'| A | B |\n| :--- | :---: |\n| 12 | 34 |'} />)
  expect(screen.getByRole('cell', { name: '12' })).toHaveStyle({ textAlign: 'left' })
  expect(screen.getByRole('cell', { name: '34' })).toHaveStyle({ textAlign: 'center' })
})

it('preserves search highlighting, a nested list and a code sample around a table', () => {
  render(
    <Markdown
      text={
        '## 统计\n\n| 仓库 | 总数 |\n| --- | --- |\n| 桌面端 | **7,901** |\n\n1. 检查\n   - 记录\n\n```\n| a | b |\n|---|---|\n```'
      }
      highlight="901"
    />,
  )
  expect(screen.getAllByRole('table')).toHaveLength(1)
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('统计')
  expect(screen.getByText('901', { selector: 'mark' })).toBeInTheDocument()
  expect(screen.getByRole('columnheader', { name: '总数' })).toHaveStyle({ textAlign: 'right' })
  expect(screen.getAllByRole('list')).toHaveLength(2)
  expect(screen.getByRole('code')).toHaveTextContent('| a | b |')
})

it('turns consecutive bold numbered leads into a list without losing the rest of each paragraph', () => {
  render(<Markdown text={'**1. 桌面端** 有新版本。\n\n**2. 插件** 有修复。\n\n**4. 其他**'} />)
  const items = screen.getAllByRole('listitem')
  expect(items).toHaveLength(2)
  expect(items[0]).toHaveTextContent('桌面端 有新版本。')
  expect(items[1]).toHaveTextContent('插件 有修复。')
  expect(screen.getByText('4. 其他')).toBeVisible()
})

it('leaves a single bold number in a normal paragraph', () => {
  render(<Markdown text={'**1. 这是一行**\n\n**3. 不连续**'} />)
  expect(screen.queryByRole('list')).toBeNull()
  expect(screen.getByText('1. 这是一行')).toBeVisible()
})

it('exposes a search match in a report even when the table would normally be folded', () => {
  render(
    <Markdown
      text={'| 金额 |\n| --- |\n| 10 |\n| 20 |\n| 30 |\n| 40 |\n| 50 |'}
      highlight="50"
      onExpandTable={vi.fn()}
    />,
  )
  expect(screen.getByText('50', { selector: 'mark' })).toBeVisible()
  expect(screen.getByRole('table')).toBeVisible()
})
