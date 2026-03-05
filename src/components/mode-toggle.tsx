import { Laptop, Moon, Sun } from 'lucide-react'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { Button } from './ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/tooltip'

import type { ThemeMode } from '../lib/types'

type Props = {
  value: ThemeMode
  onChange: (mode: ThemeMode) => void
}

const ThemeIcon = ({ mode }: { mode: ThemeMode }) => {
  if (mode === 'light') {
    return <Sun className="h-4 w-4" aria-hidden="true" />
  }
  if (mode === 'dark') {
    return <Moon className="h-4 w-4" aria-hidden="true" />
  }
  return <Laptop className="h-4 w-4" aria-hidden="true" />
}

export function ModeToggle({ value, onChange }: Props) {
  return (
    <TooltipProvider delayDuration={180}>
      <Tooltip>
        <DropdownMenu>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="rounded-full"
                aria-label="Toggle theme"
              >
                <ThemeIcon mode={value} />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <DropdownMenuContent align="end" className="w-36">
            <DropdownMenuRadioGroup
              value={value}
              onValueChange={(next) => onChange(next as ThemeMode)}
            >
              <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <TooltipContent>Theme</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

