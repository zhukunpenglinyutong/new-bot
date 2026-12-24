import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Flow } from '../shared/flow'
import { createDemoBridge } from './demo/demoBridge'
import { renderDemoApp } from './demo/renderDemoApp'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it('keeps a pending change in the original chat until approval and shows the receipt to both bots', async () => {
  const bridge = createDemoBridge()
  const first = renderDemoApp(bridge)
  await first.user.type(screen.getByRole('textbox', { name: /说点什么/ }), '交接发版{enter}')
  await screen.findByText('请确认两项交接。', undefined, { timeout: 3000 })
  first.unmount()

  const { user } = renderDemoApp(bridge)
  const messages = within(screen.getByTestId('messages'))
  expect(await messages.findByText(/^\+ .*附上本版已解决的 Issue 清单/)).toBeInTheDocument()
  await user.click(messages.getByRole('button', { name: '确认更新流程' }))
  expect(await messages.findByText('流程已更新')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '展开面板' }))
  const log = within(await screen.findByRole('list', { name: '交接记录' }))
  expect(log.getByText('流程已更新')).toBeInTheDocument()
  const sidebar = within(screen.getByRole('complementary', { name: '' }))
  await user.click(sidebar.getByRole('button', { name: /发版助理/ }))
  const recipient = within(await screen.findByRole('list', { name: '交接记录' }))
  expect(recipient.getByText('流程已更新')).toBeInTheDocument()
  await user.click(recipient.getByRole('button', { name: /核对本版 Issue/ }))
  expect(recipient.queryByRole('button', { name: '确认跟进' })).not.toBeInTheDocument()
  expect(recipient.getByRole('button', { name: '回到原消息' })).toBeInTheDocument()
})

it('can decline a change and cancel an approved follow-up before the trigger', async () => {
  const { user } = renderDemoApp()
  await user.type(screen.getByRole('textbox', { name: /说点什么/ }), '交接发版{enter}')
  await user.click(await screen.findByRole('button', { name: '不更新' }))
  expect(await screen.findByText('已拒绝')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '确认跟进' }))
  expect(await screen.findByText('等待条件满足')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '取消跟进' }))
  expect(await screen.findByText('已取消')).toBeInTheDocument()
})

it('asks the sender to check for earlier execution before resuming an imported follow-up', async () => {
  const answerCollaboration = vi.fn(async () => {})
  const { user } = renderDemoApp({
    ...createDemoBridge(),
    answerCollaboration,
    collaborations: async () => [
      {
        id: 'restored',
        kind: 'follow-up',
        from: 'chief',
        to: 'release',
        sourceSeq: 2,
        condition: { kind: 'time', at: 1 },
        request: '核对工单',
        title: '检查发版情况',
        createdAt: 1,
        updatedAt: 2,
        status: 'pending',
        isRestored: true,
      },
    ],
  })
  expect(await screen.findByText(/先核对是否已经执行或取消/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: '不跟进' }))
  expect(answerCollaboration).toHaveBeenCalledExactlyOnceWith('chief', 'restored', false, 'pending')
})

it('shows a save failure in place without claiming that the flow changed', async () => {
  const bridge = createDemoBridge()
  const { user } = renderDemoApp({ ...bridge, answerCollaboration: vi.fn().mockRejectedValue(new Error('已过期')) })
  await user.type(screen.getByRole('textbox', { name: /说点什么/ }), '交接发版{enter}')
  await user.click(await screen.findByRole('button', { name: '确认更新流程' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('已过期')
  expect(screen.queryByText('流程已更新')).not.toBeInTheDocument()
})

it.each(['present', 'deleted'])('opens a follow-up for review when the source message is %s', async (source) => {
  const answerCollaboration = vi.fn(async () => {})
  const bridge = createDemoBridge()
  if (source === 'deleted') await bridge.deleteMessages('chief', [2])
  const { user } = renderDemoApp({
    ...bridge,
    answerCollaboration,
    collaborations: async () => [
      {
        id: 'follow-up',
        kind: 'follow-up',
        from: 'chief',
        to: 'release',
        sourceSeq: 2,
        isSourceDeleted: source === 'deleted' ? true : undefined,
        condition: { kind: 'task', taskId: 'check' },
        request: '整理本周报告',
        title: '跟进本周报告',
        createdAt: 12,
        updatedAt: 20,
        status: 'review',
        result: '报告缺少周五的数据',
      },
    ],
  })
  await user.click(await screen.findByRole('button', { name: '1 项交接等你确认' }))
  if (source === 'deleted') {
    const history = within(await screen.findByRole('list', { name: '交接记录' }))
    await user.click(history.getByRole('button', { name: /跟进本周报告/ }))
    expect(history.queryByRole('button', { name: '回到原消息' })).not.toBeInTheDocument()
  }
  expect(screen.getByText('任务 check 交回结论后执行一次，实际结果仍需核实。')).toBeInTheDocument()
  expect(screen.getByText('报告缺少周五的数据')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '标记未完成' }))
  expect(answerCollaboration).toHaveBeenCalledExactlyOnceWith('chief', 'follow-up', false, 'review')
})

function showFlowChange(before: Flow, after: Flow, own?: { before: Flow; after: Flow }) {
  return renderDemoApp({
    ...createDemoBridge(),
    collaborations: async () => [
      {
        id: 'flow-change',
        kind: 'flow-change',
        from: 'chief',
        to: 'release',
        sourceSeq: 2,
        request: '发版后由发版助理统一关闭问题',
        flowName: before.name,
        createdAt: 12,
        updatedAt: 20,
        status: 'pending',
        before,
        after,
        own,
      },
    ],
  })
}

const releaseFlow: Flow = { id: 'release', name: '发版', when: '准备发版时', steps: ['检查'], notes: [], updatedAt: 10 }

it('shows the changes to both flows before a single approval', async () => {
  const own = { ...releaseFlow, id: 'own', name: '问题跟进', steps: ['关闭已解决的问题'] }
  const { user } = showFlowChange(
    releaseFlow,
    { ...releaseFlow, steps: [...releaseFlow.steps, '发版后统一关单'] },
    {
      before: own,
      after: { ...own, steps: ['标记已发布'] },
    },
  )
  expect(await screen.findByText('+ 发版后统一关单')).toBeInTheDocument()
  expect(screen.getByText('− 关闭已解决的问题')).toBeInTheDocument()
  expect(screen.getByText('+ 标记已发布')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '确认更新流程' })).toBeInTheDocument()
  await user.click(screen.getAllByRole('button', { name: '查看完整流程' })[0])
  expect(screen.getByText(releaseFlow.when)).toBeInTheDocument()
})

it('distinguishes two separate steps from a single step with a line break', async () => {
  showFlowChange({ ...releaseFlow, steps: ['检查', '再关闭'] }, { ...releaseFlow, steps: ['检查\n再关闭'] })
  expect(await screen.findByText('− 检查')).toBeInTheDocument()
  expect(screen.getByText('− 再关闭')).toBeInTheDocument()
  expect(screen.getByText('+ 检查 ↵ 再关闭')).toBeInTheDocument()
})

it('identifies moving an item from steps to notes even when its text matches the heading', async () => {
  showFlowChange({ ...releaseFlow, steps: ['检查', '注意事项'] }, { ...releaseFlow, notes: ['注意事项'] })
  const steps = await screen.findByRole('group', { name: '步骤' })
  const notes = screen.getByRole('group', { name: '注意事项' })
  expect(within(steps).getByText('− 注意事项')).toBeInTheDocument()
  expect(within(notes).getByText('+ 注意事项')).toBeInTheDocument()
})
