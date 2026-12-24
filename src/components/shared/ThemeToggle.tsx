import React from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { ThemePreference } from '../../hooks/useTheme'
import { clioAudio } from '../../utils/audio'

interface ThemeToggleProps {
  preference: ThemePreference
  onChange: (pref: ThemePreference) => void
  /** Force dark translucent chrome when floating over the dark Hero artwork */
  forceDarkChrome?: boolean
  compact?: boolean
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({
  preference,
  onChange,
  forceDarkChrome = false,
  compact = false,
}) => {
  const options: Array<{ id: ThemePreference; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'light', label: 'Light mode', icon: Sun },
    { id: 'dark', label: 'Dark mode', icon: Moon },
    { id: 'system', label: 'System theme', icon: Monitor },
  ]

  return (
    <div
      role="group"
      aria-label="Theme mode"
      className={`inline-flex items-center p-0.5 rounded-full border transition-colors ${
        forceDarkChrome
          ? 'bg-black/60 border-white/15 backdrop-blur-md'
          : 'bg-[var(--clio-glass)] border-[var(--clio-border)] backdrop-blur-md'
      }`}
    >
      {options.map((opt) => {
        const Icon = opt.icon
        const active = preference === opt.id
        return (
          <button
            key={opt.id}
            type="button"
            title={opt.label}
            aria-label={opt.label}
            aria-pressed={active}
            onClick={() => {
              clioAudio.playClick()
              onChange(opt.id)
            }}
            className={`${compact ? 'w-6 h-6' : 'w-7 h-7'} rounded-full flex items-center justify-center transition-all ${
              active
                ? 'bg-[#B91C3C] text-[#F4EFE6] shadow-sm'
                : forceDarkChrome
                  ? 'text-[#F4EFE6]/65 hover:text-[#F4EFE6]'
                  : 'text-[var(--clio-muted)] hover:text-[var(--clio-fg)]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
          </button>
        )
      })}
    </div>
  )
}
