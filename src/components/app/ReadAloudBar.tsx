import React, { useEffect, useRef, useState } from 'react'
import { Check, Mic2, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react'
import { VoiceOption, MedicalPaper } from '../../types/paper'

interface AudioPlayerBarProps {
  paper: MedicalPaper | null
  currentIndex: number
  totalSegments: number
  isPlaying: boolean
  speed: number
  voice: string
  voices: VoiceOption[]
  onTogglePlay: () => void
  onPrev: () => void
  onNext: () => void
  onSpeedChange: (s: number) => void
  onVoiceChange: (v: string) => void
  onOpenReader?: (paper: MedicalPaper) => void
  onClose: () => void
  /** Rendered inside the phone island instead of floating on its own */
  embedded?: boolean
}

const SPEEDS = [1.0, 1.25, 1.5, 0.85]

export const ReadAloudBar: React.FC<AudioPlayerBarProps> = ({
  paper,
  currentIndex,
  totalSegments,
  isPlaying,
  speed,
  voice,
  voices,
  onTogglePlay,
  onPrev,
  onNext,
  onSpeedChange,
  onVoiceChange,
  onOpenReader,
  onClose,
  embedded = false,
}) => {
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  // Close the voice menu on outside click or Escape
  useEffect(() => {
    if (!voiceMenuOpen) return
    const onPointer = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setVoiceMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVoiceMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [voiceMenuOpen])

  if (!paper) return null

  const pct = totalSegments > 0 ? Math.round(((currentIndex + 1) / totalSegments) * 100) : 0
  const activeVoice = voices.find((v) => v.id === voice)

  return (
    <div
      ref={menuRef}
      className={
        embedded
          ? 'relative w-full'
          : 'hidden md:block fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-2rem)] max-w-[440px]'
      }
    >
      {/* Voice menu, opens above the bar */}
      {voiceMenuOpen && (
        <div
          role="listbox"
          aria-label="Choose a reading voice"
          className="absolute bottom-full mb-2 right-0 w-64 max-h-[60vh] overflow-y-auto rounded-2xl clio-capsule border border-[var(--clio-border-strong)] shadow-[0_14px_40px_rgba(0,0,0,0.55)] p-1.5"
        >
          <p className="px-2.5 pt-1.5 pb-2 text-[10.5px] uppercase tracking-[0.12em] text-[var(--clio-subtle)]">
            Reading voice
          </p>
          {voices.map((v) => {
            const [name, ...rest] = v.name.split(' · ')
            const selected = v.id === voice
            return (
              <button
                key={v.id}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onVoiceChange(v.id)
                  setVoiceMenuOpen(false)
                }}
                className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl text-left transition-colors ${
                  selected
                    ? 'bg-[#B91C3C]/15 text-[var(--clio-fg)]'
                    : 'text-[var(--clio-muted)] hover:bg-[var(--clio-surface-hover)] hover:text-[var(--clio-fg)]'
                }`}
              >
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium">{name}</span>
                  <span className="block text-[11px] text-[var(--clio-subtle)] truncate">
                    {rest.join(' · ')}
                  </span>
                </span>
                {selected && <Check className="w-3.5 h-3.5 text-[var(--clio-crimson-bright)] shrink-0" />}
              </button>
            )
          })}
        </div>
      )}

      <div
        className={
          embedded
            ? 'rounded-[20px] bg-[var(--clio-surface)] overflow-hidden'
            : 'rounded-full clio-capsule border border-[var(--clio-border-strong)] shadow-[0_14px_40px_rgba(0,0,0,0.55)] overflow-hidden'
        }
      >
        {/* Hairline top progress bar */}
        <div className="h-[2px] w-full bg-[var(--clio-border)]">
          <div
            className="h-full bg-[#B91C3C] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="px-2.5 py-1.5 flex items-center gap-2">
          {/* Play / Pause */}
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="w-8 h-8 rounded-full bg-[#B91C3C] hover:brightness-110 text-[#F4EFE6] flex items-center justify-center shrink-0"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>

          {/* Clean 1-Line Paper Title (clicks through to full reader) */}
          <button
            type="button"
            onClick={() => onOpenReader?.(paper)}
            className="min-w-0 flex-1 text-left px-1"
            title={paper.title}
          >
            <div className="text-xs font-medium text-[var(--clio-fg)] truncate">
              {paper.title}
            </div>
          </button>

          {/* Minimal Controls: Prev, Next, Voice, Speed, Close */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onPrev}
              disabled={currentIndex <= 0}
              aria-label="Previous sentence"
              className="w-7 h-7 rounded-full hover:bg-[var(--clio-surface-hover)] flex items-center justify-center text-[var(--clio-muted)] hover:text-[var(--clio-fg)] disabled:opacity-30"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={currentIndex >= totalSegments - 1}
              aria-label="Next sentence"
              className="w-7 h-7 rounded-full hover:bg-[var(--clio-surface-hover)] flex items-center justify-center text-[var(--clio-muted)] hover:text-[var(--clio-fg)] disabled:opacity-30"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setVoiceMenuOpen((v) => !v)}
              aria-label={`Voice: ${activeVoice?.name.split(' · ')[0] || 'choose'}`}
              aria-expanded={voiceMenuOpen}
              title="Choose voice"
              className={`h-7 px-2 rounded-full flex items-center gap-1 text-[10.5px] transition-colors ${
                voiceMenuOpen
                  ? 'bg-[var(--clio-surface-hover)] text-[var(--clio-fg)]'
                  : 'text-[var(--clio-muted)] hover:bg-[var(--clio-surface-hover)] hover:text-[var(--clio-fg)]'
              }`}
            >
              <Mic2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{activeVoice?.name.split(' · ')[0]}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const idx = SPEEDS.indexOf(speed)
                onSpeedChange(SPEEDS[(idx + 1) % SPEEDS.length])
              }}
              aria-label="Playback speed"
              className="px-2 py-0.5 rounded-full font-mono text-[10.5px] text-[var(--clio-gold)] hover:bg-[var(--clio-surface-hover)]"
            >
              {speed}×
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close player"
              className="w-7 h-7 rounded-full hover:bg-[var(--clio-surface-hover)] flex items-center justify-center text-[var(--clio-muted)] hover:text-[var(--clio-fg)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
