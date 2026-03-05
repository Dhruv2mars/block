import { describe, expect, it } from 'vitest'
import {
  type ThemeMode,
  getThemeTokens,
  resolveAppliedTheme,
  resolveBootstrapTheme,
  resolveInitialThemeMode,
} from './theme'

describe('theme utils', () => {
  it('defaults to system when storage missing', () => {
    expect(resolveInitialThemeMode(null)).toBe('system')
  })

  it('accepts valid stored mode only', () => {
    expect(resolveInitialThemeMode('light')).toBe('light')
    expect(resolveInitialThemeMode('dark')).toBe('dark')
    expect(resolveInitialThemeMode('system')).toBe('system')
    expect(resolveInitialThemeMode('weird')).toBe('system')
  })

  it('resolves applied theme from mode+system', () => {
    expect(resolveAppliedTheme('light', true)).toBe('light')
    expect(resolveAppliedTheme('dark', false)).toBe('dark')
    expect(resolveAppliedTheme('system', true)).toBe('dark')
    expect(resolveAppliedTheme('system', false)).toBe('light')
  })

  it('resolves bootstrap theme from storage+system', () => {
    expect(resolveBootstrapTheme('light', true)).toBe('light')
    expect(resolveBootstrapTheme('dark', false)).toBe('dark')
    expect(resolveBootstrapTheme('system', true)).toBe('dark')
    expect(resolveBootstrapTheme(null, false)).toBe('light')
    expect(resolveBootstrapTheme('bad', true)).toBe('dark')
  })

  it('returns complete tokens for both themes', () => {
    const light = getThemeTokens('light')
    const dark = getThemeTokens('dark')

    const assertKeys = (tokens: Record<string, string>) => {
      expect(tokens).toHaveProperty('bg')
      expect(tokens).toHaveProperty('grid')
      expect(tokens).toHaveProperty('fill')
      expect(tokens).toHaveProperty('text')
    }

    assertKeys(light)
    assertKeys(dark)
    expect(light.fill).not.toBe(dark.fill)
  })

  it('supports ThemeMode union at compile/use time', () => {
    const mode: ThemeMode = 'system'
    expect(mode).toBe('system')
  })

  it('uses high-contrast text tokens in both themes', () => {
    const light = getThemeTokens('light')
    const dark = getThemeTokens('dark')

    expect(light.text).toBe('#111723')
    expect(dark.text).toBe('#f4f7ff')
  })
})
