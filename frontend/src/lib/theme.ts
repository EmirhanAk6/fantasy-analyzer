// Açık / koyu tema: html[data-bs-theme]. Tercih tarayıcıda (fp.theme); yoksa sistemin tercihi.
import { useEffect } from 'react'

import { readStorage, useStoredState } from './storage'

export type Theme = 'dark' | 'light'

export function initialTheme(stored: unknown = readStorage<unknown>('fp.theme', null),
  prefersLight = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: light)').matches): Theme {
  if (stored === 'dark' || stored === 'light') return stored
  return prefersLight ? 'light' : 'dark'
}

export function applyTheme(theme: Theme) {
  document.documentElement.setAttribute('data-bs-theme', theme)
}

export function useTheme() {
  const [theme, setTheme] = useStoredState<Theme>('fp.theme', initialTheme())
  useEffect(() => applyTheme(theme), [theme])
  return [theme, setTheme] as const
}
