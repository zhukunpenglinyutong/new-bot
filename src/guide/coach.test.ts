import { describe, expect, it } from 'vitest'
import { MAIN_BOT, secretary } from '../../shared/bot'
import { type CoachView, coachOf } from './coach'

const view: CoachView = {
  task: 'hello',
  botId: MAIN_BOT.id,
  isGuidePage: false,
  isPanelOpen: false,
  panelTab: 'feed',
  seenTabs: [],
  mainBot: MAIN_BOT,
  taskBot: secretary(),
}
const tips = (targets: ReturnType<typeof coachOf>) => targets.map((target) => target.tip)

describe('coachOf', () => {
  it('leads to the main bot first when a chat task starts in another chat', () => {
    expect(tips(coachOf({ ...view, botId: 'secretary' }))).toEqual(['打开CEO'])
  })

  it('leads from the guide page back to the chat', () => {
    expect(tips(coachOf({ ...view, isGuidePage: true }))).toEqual(['切到「对话」'])
  })

  it('points at send once the main chat is open', () => {
    expect(coachOf(view)).toEqual([{ selector: 'button[aria-label="发送"]', tip: '点发送' }])
  })

  it('points to usage in settings when open, or the sidebar shortcut', () => {
    expect(coachOf({ ...view, task: 'usage' })).toEqual([
      { selector: 'dialog nav button', text: '用量', tip: '点这里，查看用量' },
      { selector: 'button[aria-label="用量"]', tip: '点这里，查看用量' },
    ])
  })

  it('walks the bot menu from its deepest open step back to the right-click', () => {
    expect(tips(coachOf({ ...view, task: 'section' }))).toEqual(['选「新开一个分组」', '选「移至」', '在它上面点右键'])
  })

  it('sends the reminder from the task bot, opening its chat first', () => {
    expect(tips(coachOf({ ...view, task: 'routine' }))).toEqual(['打开秘书Bot'])
    expect(tips(coachOf({ ...view, task: 'routine', botId: 'secretary' }))).toEqual(['点发送'])
  })

  it('says what the shown tab holds and which one to click next', () => {
    const panel: CoachView = { ...view, task: 'panel', isPanelOpen: true, panelTab: 'feed', seenTabs: ['feed'] }
    expect(coachOf(panel)).toEqual([
      {
        selector: '[role="group"][aria-label="面板内容"] button',
        text: 'Bot 核心',
        tip: '近况：它在做的事和例行任务。接着点「Bot 核心」',
      },
    ])
  })

  it('asks for the panel to be opened before any tab', () => {
    expect(tips(coachOf({ ...view, task: 'panel' }))).toEqual(['打开面板'])
  })

  it('has nothing to point at once every tab was seen', () => {
    const seenTabs = ['feed', 'abilities', 'custom', 'library'] as const
    expect(coachOf({ ...view, task: 'panel', isPanelOpen: true, seenTabs: [...seenTabs] })).toEqual([])
  })
})
