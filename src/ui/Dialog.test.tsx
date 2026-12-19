import { fireEvent, render, screen } from '@testing-library/react'
import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'
import { Dialog } from './Dialog'

function Nested() {
  const [isOuterOpen, setIsOuterOpen] = useState(true)
  const [isInnerOpen, setIsInnerOpen] = useState(true)
  return (
    <AnimatePresence>
      {isOuterOpen && (
        <Dialog labelledBy="outer" onClose={() => setIsOuterOpen(false)} className="">
          <h2 id="outer">外层</h2>
          <AnimatePresence>
            {isInnerOpen && (
              <Dialog labelledBy="inner" onClose={() => setIsInnerOpen(false)} className="">
                <h2 id="inner">内层</h2>
              </Dialog>
            )}
          </AnimatePresence>
        </Dialog>
      )}
    </AnimatePresence>
  )
}

it('closes only the inner dialog on Esc when one dialog was opened from another', async () => {
  render(<Nested />)
  fireEvent(screen.getByRole('dialog', { name: '内层' }), new Event('cancel', { cancelable: true }))
  expect(await screen.findByRole('dialog', { name: '外层' })).toBeInTheDocument()
  await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: '内层' })).not.toBeInTheDocument())
})

it('refuses to open outside an AnimatePresence, which it needs to animate out', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  expect(() =>
    render(
      <Dialog labelledBy="title" onClose={() => undefined} className="">
        <h2 id="title">标题</h2>
      </Dialog>,
    ),
  ).toThrow('AnimatePresence')
  vi.restoreAllMocks()
})

it('refuses to open inside another dialog without an AnimatePresence of its own', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  expect(() =>
    render(
      <AnimatePresence>
        <Dialog labelledBy="outer" onClose={() => undefined} className="">
          <h2 id="outer">外层</h2>
          <Dialog labelledBy="inner" onClose={() => undefined} className="">
            <h2 id="inner">内层</h2>
          </Dialog>
        </Dialog>
      </AnimatePresence>,
    ),
  ).toThrow('AnimatePresence')
  vi.restoreAllMocks()
})

const DIALOG_RECT = {
  left: 100,
  top: 100,
  right: 400,
  bottom: 300,
  width: 300,
  height: 200,
  x: 100,
  y: 100,
  toJSON: () => ({}),
}

it('stays open when a drag starts inside the dialog and ends on the backdrop', () => {
  const onClose = vi.fn()
  render(
    <AnimatePresence>
      <Dialog labelledBy="form-title" onClose={onClose} className="">
        <h2 id="form-title">连接账号</h2>
        <input aria-label="API Key" defaultValue="sk-test-123456" />
      </Dialog>
    </AnimatePresence>,
  )
  const dialog = screen.getByRole('dialog', { name: '连接账号' })
  const input = screen.getByRole('textbox', { name: 'API Key' })

  fireEvent.pointerDown(input, { button: 0 })
  fireEvent.click(dialog)

  expect(onClose).not.toHaveBeenCalled()
})

it('closes when a click lands on the empty area inside a full-window dialog', () => {
  const onClose = vi.fn()
  render(
    <AnimatePresence>
      <Dialog labelledBy="preview-title" onClose={onClose} className="size-full max-h-none max-w-none">
        <h2 id="preview-title">图片预览</h2>
      </Dialog>
    </AnimatePresence>,
  )
  const dialog = screen.getByRole('dialog', { name: '图片预览' })
  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(DIALOG_RECT)

  fireEvent.pointerDown(dialog, { button: 0, clientX: 105, clientY: 105 })
  fireEvent.click(dialog, { clientX: 105, clientY: 105 })

  expect(onClose).toHaveBeenCalledTimes(1)
})

it('closes when a click starts and ends on the backdrop outside the dialog box', () => {
  const onClose = vi.fn()
  render(
    <AnimatePresence>
      <Dialog labelledBy="backdrop-title" onClose={onClose} className="p-5">
        <h2 id="backdrop-title">遮罩弹窗</h2>
      </Dialog>
    </AnimatePresence>,
  )
  const dialog = screen.getByRole('dialog', { name: '遮罩弹窗' })
  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(DIALOG_RECT)

  fireEvent.pointerDown(dialog, { button: 0, clientX: 20, clientY: 20 })
  fireEvent.click(dialog, { clientX: 20, clientY: 20 })

  expect(onClose).toHaveBeenCalledTimes(1)
})
