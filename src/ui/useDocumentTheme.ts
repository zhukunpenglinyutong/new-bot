import { useCallback, useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import type { Preferences, Theme } from '../preferences'

/** Dialogs render into <body>, so the theme and font size must apply to the whole document. */
export function useDocumentTheme({ theme: preference, fontSize }: Pick<Preferences, 'theme' | 'fontSize'>): Theme {
  const media = useMemo(
    () => (preference === 'system' ? matchMedia('(prefers-color-scheme: dark)') : null),
    [preference],
  )
  const subscribe = useCallback(
    (onChange: () => void) => {
      media?.addEventListener('change', onChange)
      return () => media?.removeEventListener('change', onChange)
    },
    [media],
  )
  const isSystemDark = useSyncExternalStore(subscribe, () => media?.matches ?? false)
  const theme = preference === 'system' ? (isSystemDark ? 'dark' : 'light') : preference
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.dataset.fontSize = fontSize
  }, [theme, fontSize])
  return theme
}
