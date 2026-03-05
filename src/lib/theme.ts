import type { AppliedTheme, ThemeMode, ThemeTokens } from './types'

const TOKENS: Record<AppliedTheme, ThemeTokens> = {
  light: {
    bg: '#eff2f3',
    grid: '#2f3944',
    fill: '#8b98a5',
    text: '#111723',
  },
  dark: {
    bg: '#0d1117',
    grid: '#d6dde6',
    fill: '#3f4b57',
    text: '#f4f7ff',
  },
}

export const resolveInitialThemeMode = (storedValue: string | null): ThemeMode => {
  if (storedValue === 'light' || storedValue === 'dark' || storedValue === 'system') {
    return storedValue
  }

  return 'system'
}

export const resolveAppliedTheme = (
  mode: ThemeMode,
  systemPrefersDark: boolean,
): AppliedTheme => {
  if (mode === 'system') {
    return systemPrefersDark ? 'dark' : 'light'
  }

  return mode
}

export const resolveBootstrapTheme = (
  storedValue: string | null,
  systemPrefersDark: boolean,
): AppliedTheme => resolveAppliedTheme(resolveInitialThemeMode(storedValue), systemPrefersDark)

export const getThemeTokens = (theme: AppliedTheme): ThemeTokens => TOKENS[theme]

export type { ThemeMode, ThemeTokens, AppliedTheme }
