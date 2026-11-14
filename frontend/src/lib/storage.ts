// localStorage bazı tarayıcı modlarında hata verebilir; hepsi try/catch ile.
import { useEffect, useState } from 'react'

export function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* yoksay */
  }
}

/** Tarayıcıda hatırlanan durum. */
export function useStoredState<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => readStorage(key, fallback))
  useEffect(() => writeStorage(key, value), [key, value])
  return [value, setValue] as const
}
