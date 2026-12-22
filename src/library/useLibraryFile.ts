import { useState } from 'react'
import type { AppBridge, LibraryFile, LibraryItem } from '../../shared/bridge'
import { newId } from '../../shared/newId'
import { type Loaded, settle } from '../ipcErrorMessage'

export interface LibraryRequest {
  key: string
  botId: string
  file: Loaded<LibraryFile> | null
  library: LibraryItem[]
}

export function useLibraryFile(reader: Pick<AppBridge, 'readLibraryFile'>, botId: string, library: LibraryItem[]) {
  const [request, setRequest] = useState<LibraryRequest | null>(null)
  async function open(path: string) {
    const pending = { key: newId(''), botId, library, file: null }
    setRequest(pending)
    const file = await settle(reader.readLibraryFile(path))
    setRequest((current) => (current === pending ? { ...pending, file } : current))
  }

  return { request, open, close: () => setRequest(null) }
}
