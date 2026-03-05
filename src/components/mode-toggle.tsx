import { Moon } from 'lucide-react'

import type { ThemeMode } from '../lib/types'

type Props = {
  appliedTheme: 'light' | 'dark'
  onChange: (mode: ThemeMode) => void
}

export function ModeToggle({ appliedTheme, onChange }: Props) {
  const nextMode: ThemeMode = appliedTheme === 'dark' ? 'light' : 'dark'
  return (
    <button
      type="button"
      className={`mode-toggle ${appliedTheme}`}
      aria-label="Toggle theme"
      title={`Switch to ${nextMode} mode`}
      onClick={() => onChange(nextMode)}
    >
      <Moon className="mode-toggle-icon" aria-hidden="true" />
    </button>
  )
}
