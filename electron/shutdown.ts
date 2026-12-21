import { app, dialog } from 'electron'
import { strings } from '../shared/strings'

interface Options {
  closeAccess: () => void
  stopTasks: () => Promise<boolean> | undefined
  restart: () => void
}

export type ChangeData = (failureTitle: string, change: () => void, cleanup?: () => void) => Promise<void>

/** Keep the current library and database in place while commands finish their last writes. */
export function createShutdown({ closeAccess, stopTasks, restart }: Options) {
  let isStopping = false
  let isFinished = false

  function onQuit(event: Pick<Electron.Event, 'preventDefault'>) {
    if (isFinished) return
    if (isStopping) return event.preventDefault()
    closeAccess()
    const pending = stopTasks()
    if (!pending) return
    event.preventDefault()
    isStopping = true
    void pending
      .catch((error: unknown) => console.error(error))
      .then(() => {
        isFinished = true
        app.quit()
      })
  }

  const changeData: ChangeData = async (title, change, cleanup) => {
    if (isStopping) return cleanup?.()
    isStopping = true
    try {
      closeAccess()
      if ((await stopTasks()) === false) throw new Error(strings().harness.tasks.stopFailed)
      change()
    } catch (error) {
      dialog.showErrorBox(title, error instanceof Error ? error.message : String(error))
    } finally {
      try {
        cleanup?.()
      } finally {
        restart() // the store may be closed even when the change failed
      }
    }
  }

  return { onQuit, changeData }
}
