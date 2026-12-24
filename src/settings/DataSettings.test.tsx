import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { strings } from '../../shared/strings'
import { DataSettings } from './DataSettings'

afterEach(cleanup)
afterEach(() => vi.restoreAllMocks())

const words = strings().settings.data

async function renderPage() {
  const bridge = {
    getDataDir: async () => 'C:\\Users\\me\\.new-bot\\data',
    openDataDir: vi.fn(),
    moveDataDir: vi.fn(async () => {}),
    exportData: vi.fn(),
    importData: vi.fn(),
    getBackup: async () => ({
      localDir: 'C:\\Users\\me\\.new-bot\\backups',
      local: { lastAt: null, failure: null },
      targets: [],
      hasPassword: false,
      progress: null,
    }),
    runBackup: vi.fn(),
    openBackupDir: vi.fn(),
    moveBackupDir: vi.fn(),
    saveBackupTarget: vi.fn(),
    removeBackupTarget: vi.fn(),
    pauseBackupTarget: vi.fn(),
    changeBackupPassword: vi.fn(),
    backupSnapshots: vi.fn(),
    restoreBackup: vi.fn(),
    onEvent: () => () => {},
  }
  await act(async () => {
    render(<DataSettings bridge={bridge} />)
  })
  return bridge
}

it('shows a folder conflict in the data directory section and scrolls the alert into view', async () => {
  const bridge = await renderPage()
  const data = strings().main.data
  const message = data.folderExists(`E:\\Data\\.newbot\\data\\${data.folderName}`)
  bridge.moveDataDir.mockRejectedValueOnce(new Error(message))
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')

  await userEvent.click(screen.getByRole('button', { name: words.change }))

  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(message)
  expect(screen.getByText(words.dataDir).closest('section')).toContainElement(alert)
  expect(scroll.mock.contexts).toContain(alert)
})

it('enables the change button again when the folder picker is cancelled', async () => {
  const bridge = await renderPage()
  const picker = Promise.withResolvers<void>()
  bridge.moveDataDir.mockReturnValueOnce(picker.promise)
  const change = screen.getByRole('button', { name: words.change })
  await userEvent.click(change)
  expect(change).toBeDisabled()
  await act(async () => picker.resolve())
  expect(change).toBeEnabled()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('reports the destination after exporting data', async () => {
  const bridge = await renderPage()
  const destination = 'E:\\Backup'
  bridge.exportData.mockResolvedValueOnce(destination)
  await userEvent.click(screen.getByRole('button', { name: words.exportButton }))
  expect(await screen.findByRole('status')).toHaveTextContent(words.exported(destination))
})

it('keeps export errors in the section with the export button', async () => {
  const bridge = await renderPage()
  bridge.exportData.mockRejectedValueOnce(new Error(strings().main.data.exportInside))
  const button = screen.getByRole('button', { name: words.exportButton })
  await userEvent.click(button)
  expect(button.closest('section')).toContainElement(await screen.findByRole('alert'))
})
