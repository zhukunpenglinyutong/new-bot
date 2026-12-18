import { AnimatePresence } from 'motion/react'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot'
import type { PlatformView } from '../../shared/platform/view'
import { createDemoBridge } from '../demo/demoBridge'
import { EMPTY_THREAD } from '../harnessState'
import { PlatformDialog } from './PlatformDialog'
import { EMPTY_PLATFORM_VIEW, INITIAL_PLATFORM } from './platformState'
import { platformActions } from './usePlatform'

afterEach(cleanup)

const BUTLER: Bot = { id: 'platform-butler', name: '平台管家', shape: 'bell', color: '#4A8CFF' }
const INSTALLED: PlatformView = { ...EMPTY_PLATFORM_VIEW(), isInstalled: true }
const WITH_BUTLER: PlatformView = {
  ...INSTALLED,
  exposure: [{ localBotId: BUTLER.id, bio: '主人的平台管家', isDefaultReceiving: true }],
  receivingBotId: BUTLER.id,
}
const EMPTY_HINT = '还没有添加 Bot。从下面挑要给同事看的，至少加一个。'

/** The dialog with a platform state to swap: the harness hands the dialog a new state object each time. */
function setup() {
  const bridge = createDemoBridge()
  const handle = platformActions(bridge, { ...INITIAL_PLATFORM, view: INSTALLED }, vi.fn())
  const dialog = (view: PlatformView) => (
    <AnimatePresence>
      <PlatformDialog
        bridge={bridge}
        platform={{ ...handle, state: { ...handle.state, view } }}
        bots={[BUTLER]}
        threadOf={() => EMPTY_THREAD}
        hasModel
        onOpenBot={() => undefined}
        onClose={() => undefined}
      />
    </AnimatePresence>
  )
  const page = render(dialog(INSTALLED))
  return { show: (view: PlatformView) => page.rerender(dialog(view)) }
}

describe('PlatformDialog', () => {
  it('starts the wizard over from the exposure the plugin saved once that arrives after the wizard opened', () => {
    const page = setup()
    expect(screen.getByText(EMPTY_HINT)).toBeInTheDocument()
    page.show(WITH_BUTLER)
    expect(screen.getByRole('radio', { name: '由 平台管家 接收不点名的委派' })).toBeChecked()
    expect(screen.queryByText(EMPTY_HINT)).not.toBeInTheDocument()
  })

  it('keeps what the user typed while the saved exposure stays the same', async () => {
    const user = userEvent.setup()
    const page = setup()
    await user.type(screen.getByRole('textbox', { name: '平台地址' }), 'http://platform.test')
    page.show({ ...INSTALLED, serverUrl: 'http://platform.test' })
    expect(screen.getByRole('textbox', { name: '平台地址' })).toHaveValue('http://platform.test')
  })
})
