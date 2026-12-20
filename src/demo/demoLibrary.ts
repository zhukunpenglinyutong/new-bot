import type { LibraryFile, LibraryVersion, AppBridge } from '../../shared/bridge'
import { strings } from '../../shared/strings'

const DAY_MS = 86_400_000

type LibraryMethods = Pick<AppBridge, 'readLibraryFile' | 'saveLibraryFile' | 'libraryVersions' | 'revealLibraryItem'>

/** The library files of the browser demo that have text: each written once by its bot; saving works, in memory only. */
export function demoLibrary(webOnly: () => Promise<never>): LibraryMethods {
  const { library: paths, libraryTexts: texts } = strings().demo
  const written = Date.now() - DAY_MS
  let versions = new Map<string, LibraryVersion[]>(
    [
      [paths.export, texts.export],
      [paths.syncPlan, texts.syncPlan],
      [paths.feedback, texts.feedback],
      ['release/v0.8.md', texts.releaseNotes],
    ].map(([path, content]) => [path, [{ at: written, isByUser: false, content }]]),
  )
  const fileOf = (path: string): LibraryFile => {
    const last = versions.get(path)?.at(-1)
    return { path, text: last?.content ?? null, modifiedAt: last?.at ?? written }
  }
  return {
    readLibraryFile: async (path) => fileOf(path),
    async saveLibraryFile(_botId, path, content, modifiedAt) {
      if (modifiedAt !== null && modifiedAt !== fileOf(path).modifiedAt) return { kind: 'changed' }
      const at = Date.now()
      versions = new Map([...versions, [path, [...(versions.get(path) ?? []), { at, isByUser: true, content }]]])
      return { kind: 'saved', file: fileOf(path), writtenAt: at }
    },
    libraryVersions: async (_botId, path) => versions.get(path) ?? [],
    revealLibraryItem: webOnly,
  }
}
