import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { REPOSITORY_URL } from '../../shared/appIdentity'
import { GuidePage } from './GuidePage'
import { GUIDE_TASKS, type Guide } from './guideState'

afterEach(() => {
  cleanup()
})

const guide: Guide = { startedAt: 0, done: ['hello'], seenTabs: [], isGraduated: false, hasOpenedRepository: false }

function renderPage(overrides: Partial<Parameters<typeof GuidePage>[0]> = {}) {
  const props = {
    guide,
    mainName: 'CEO',
    opened: 'island' as const,
    tabs: null,
    onToggle: vi.fn(),
    onStart: vi.fn(),
    onGraduate: vi.fn(),
    isOpeningRepository: false,
    openRepository: vi.fn(async () => {}),
    ...overrides,
  }
  render(<GuidePage {...props} />)
  return { ...props, user: userEvent.setup() }
}

describe('GuidePage', () => {
  it('lists the seven tasks, saying which are done and how long the rest take', () => {
    renderPage()
    expect(screen.getByRole('button', { name: /跟 CEO 打个招呼.*做成了/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /招一个生活助手.*约 30 秒/ })).toBeInTheDocument()
    expect(screen.getByText(/还剩约 2 分钟/)).toBeInTheDocument()
  })

  it('unfolds the opened task with how to do it and a way to be shown', async () => {
    const { user, onStart } = renderPage()
    expect(screen.getByRole('button', { name: /点一下灵动岛/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('看完点外面收起')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '带我去做' }))
    expect(onStart).toHaveBeenCalledWith('island')
  })

  it('folds or unfolds a task when its row is clicked', async () => {
    const { user, onToggle } = renderPage()
    await user.click(screen.getByRole('button', { name: /建一个分组/ }))
    expect(onToggle).toHaveBeenCalledWith('section')
  })

  it('offers no way to be shown a task already done', () => {
    renderPage({ opened: 'hello' })
    expect(screen.queryByRole('button', { name: '带我去做' })).not.toBeInTheDocument()
  })

  it('offers the project page separately from the seven required tasks', () => {
    renderPage({ opened: null })
    expect(screen.getAllByRole('listitem')).toHaveLength(7)
    const link = screen.getByRole('link', { name: '去 GitHub' })
    expect(link).toHaveAttribute('href', REPOSITORY_URL)
    expect(link).toHaveAccessibleDescription('打开项目页就算完成，跳过也能毕业。')
    expect(screen.getByText('选修')).toBeInTheDocument()
  })

  it('lets the user retry if the browser could not open the project page', async () => {
    const openRepository = vi.fn(async () => {}).mockRejectedValueOnce(new Error('浏览器未能打开'))
    const { user } = renderPage({ openRepository })
    const link = screen.getByRole('link', { name: '去 GitHub' })
    await user.click(link)
    expect(await screen.findByRole('alert')).toHaveTextContent('浏览器未能打开')
    expect(screen.queryByText('已完成')).not.toBeInTheDocument()
    await user.click(link)
    expect(openRepository).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('offers to graduate once all seven are done', async () => {
    const { user, onGraduate } = renderPage({ guide: { ...guide, done: [...GUIDE_TASKS] }, opened: null })
    expect(screen.getByRole('heading', { name: '7 件都做成了' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '毕业' }))
    expect(onGraduate).toHaveBeenCalled()
  })
})
