import { createMMKV } from 'react-native-mmkv'
import { useSyncExternalStore } from 'react'

const storage = createMMKV({ id: 'steward-pocket-desk' })
const listeners = new Set<() => void>()

export type DeskPrefs = { apiUrl: string; judge: boolean }

/** Build-time proxy. EXPO_PUBLIC_STEWARD_API_URL is inlined by Metro. Settings can still override it. */
export function defaultApiUrl(): string {
  return (process.env.EXPO_PUBLIC_STEWARD_API_URL || process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:8787').replace(/\/$/, '')
}

function read(): DeskPrefs {
  return {
    apiUrl: (storage.getString('apiUrl') || defaultApiUrl()).replace(/\/$/, ''),
    judge: storage.getString('judge') !== '0',
  }
}

let current = read()

function emit() {
  current = read()
  for (const listener of listeners) listener()
}

export function setApiUrl(url: string) {
  storage.set('apiUrl', url.trim())
  emit()
}

export function setJudgeMode(on: boolean) {
  storage.set('judge', on ? '1' : '0')
  emit()
}

export function useDeskPrefs(): DeskPrefs {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => current,
    () => current,
  )
}
