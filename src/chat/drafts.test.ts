import { expect, it, vi } from 'vitest'
import { createDrafts, dropQuotes, fillWith, recoverReply, switchDraft } from './drafts'

it("keeps each bot's draft apart and tells subscribers when one changes", () => {
  const drafts = createDrafts()
  const listener = vi.fn()
  drafts.subscribe(listener)
  drafts.edit('chief', () => ({ quote: { seq: 3, text: '那条' } }))
  expect(drafts.of('chief').quote).toEqual({ seq: 3, text: '那条' })
  expect(drafts.of('secretary').quote).toBeNull()
  expect(listener).toHaveBeenCalledTimes(1)
})

it('keeps what is typed without telling subscribers, so a keystroke does not re-render the chat', () => {
  const drafts = createDrafts()
  const listener = vi.fn()
  drafts.subscribe(listener)
  drafts.edit('chief', () => ({ text: '写到一半' }))
  expect(drafts.of('chief').text).toBe('写到一半')
  expect(listener).not.toHaveBeenCalled()
  drafts.edit('chief', fillWith('换一句'))
  expect(listener).toHaveBeenCalledTimes(1)
})

it('starts the box over each time a text is filled in from outside it', () => {
  const drafts = createDrafts()
  drafts.edit('chief', fillWith('第一句'))
  drafts.edit('chief', fillWith('第二句'))
  expect(drafts.of('chief')).toMatchObject({ text: '第二句', fills: 2 })
})

it('drops an empty alternate draft when its only quote is deleted', () => {
  const drafts = createDrafts()
  drafts.edit('chief', () => ({ quote: { seq: 1, text: '原话' } }))
  drafts.edit('chief', recoverReply({ text: '未发送', files: [], quote: { seq: 2, text: '问题' } }))
  drafts.edit('chief', switchDraft)
  drafts.edit('chief', dropQuotes([1]))
  expect(drafts.of('chief')).toMatchObject({ text: '未发送', saved: [], quote: { seq: 2 } })
})
