import * as SystemUI from 'expo-system-ui'
import { useEffect } from 'react'
import { Uniwind } from 'uniwind'

/**
 * The app has one look: dark navy with a blue accent. Blue is the colour most
 * people pick as their favourite, and a dark page keeps figures easy to read.
 * Screens use the same values as Tailwind classes, for example bg-[#131C2E].
 */
export const PALETTE = {
  background: '#0B1120',
  surface: '#131C2E',
  border: '#1C2740',
  foreground: '#EEF2FA',
  muted: '#8D9BB5',
  accent: '#5B9BFF',
  accentFill: '#2563EB',
  good: '#34D399',
  bad: '#F87171',
  warn: '#FBBF24',
} as const

// Set once, before the first render, so `dark:` classes and HeroUI read the dark values.
Uniwind.setTheme('dark')

export interface UseThemeResult {
  backgroundColor: string
  borderColor: string
  foregroundColor: string
  isDark: true
  isLight: false
  mutedColor: string
  navigationHeaderOptions: {
    headerShadowVisible: false
    headerStyle: { backgroundColor: string }
    headerTitleAlign: 'left'
    headerTintColor: string
    headerTitleStyle: { color: string }
  }
  theme: 'dark'
  tintColor: string
}

export function useTheme(): UseThemeResult {
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(PALETTE.background).catch(() => undefined)
  }, [])

  return {
    backgroundColor: PALETTE.background,
    borderColor: PALETTE.border,
    foregroundColor: PALETTE.foreground,
    isDark: true,
    isLight: false,
    mutedColor: PALETTE.muted,
    navigationHeaderOptions: {
      headerShadowVisible: false,
      headerStyle: { backgroundColor: PALETTE.background },
      headerTitleAlign: 'left',
      headerTintColor: PALETTE.accent,
      headerTitleStyle: { color: PALETTE.foreground },
    },
    theme: 'dark',
    tintColor: PALETTE.accent,
  }
}
