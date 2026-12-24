import React from 'react'
import { motion } from 'framer-motion'
import { ResolvedTheme, ThemePreference } from '../../hooks/useTheme'
import { ClioMark } from './ClioMark'
import { ThemeToggle } from './ThemeToggle'
import { clioAudio } from '../../utils/audio'

interface NotFoundPageProps {
  requestedPath: string
  themePreference: ThemePreference
  resolvedTheme: ResolvedTheme
  onThemeChange: (pref: ThemePreference) => void
  onGoHome: () => void
  onOpenFeed: () => void
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({
  requestedPath,
  themePreference,
  resolvedTheme,
  onThemeChange,
  onGoHome,
  onOpenFeed,
}) => {
  const isLight = resolvedTheme === 'light'

  return (
    <div className="min-h-screen bg-[var(--clio-bg)] text-[var(--clio-fg)] flex flex-col justify-between transition-colors duration-300 relative overflow-hidden">
      {/* Subtle architectural ambient light */}
      <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[560px] h-[560px] rounded-full bg-[#B91C3C]/[0.07] blur-[120px]" />

      {/* Minimal Header */}
      <header className="relative z-20 max-w-[1440px] w-full mx-auto px-6 md:px-10 py-5 flex items-center justify-between">
        <button
          onClick={() => {
            clioAudio.playClick()
            onGoHome()
          }}
          className="flex items-center gap-3 group focus:outline-none"
        >
          <ClioMark className="w-10 h-10 transition-transform duration-700 group-hover:scale-105" />
          <span className="font-editorial text-2xl font-semibold tracking-[0.06em] text-[var(--clio-fg)]">
            Clio
          </span>
        </button>

        <ThemeToggle preference={themePreference} onChange={onThemeChange} />
      </header>

      {/* Center Editorial 404 Chamber */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-6 py-12">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="max-w-xl w-full text-center flex flex-col items-center"
        >
          {/* Sculpted Medallion Seal Emblem */}
          <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden mb-8 ring-1 ring-[var(--clio-border-strong)] shadow-[0_20px_50px_rgba(0,0,0,0.45)]">
            <img
              src="/assets/laurel-seal-med.jpg"
              alt="Clio laurel medallion"
              className="w-full h-full object-cover scale-105"
            />
          </div>

          {/* Monumental 404 Numerals */}
          <div className="font-editorial text-8xl sm:text-[9rem] font-light leading-none tracking-[0.06em] text-[var(--clio-fg)] select-none">
            4<span className="italic text-[var(--clio-crimson-bright)]">0</span>4
          </div>

          {/* Fine Antique Gold Divider */}
          <div className="flex items-center gap-3 my-6">
            <span className="w-14 h-px bg-[var(--clio-border-strong)]" />
            <span className="w-1.5 h-1.5 rotate-45 bg-[var(--clio-gold)]" />
            <span className="w-14 h-px bg-[var(--clio-border-strong)]" />
          </div>

          <h1 className="font-editorial text-3xl sm:text-4xl font-medium text-[var(--clio-fg)] leading-tight mb-3">
            This scroll is missing from the archive.
          </h1>

          <p className="text-sm text-[var(--clio-muted)] max-w-md leading-relaxed mb-4">
            The manuscript you requested may have been moved, unsealed, or never cataloged in Clio.
          </p>

          {requestedPath && requestedPath !== '/' && (
            <div className="font-mono text-xs text-[var(--clio-subtle)] px-3.5 py-1.5 rounded-full bg-[var(--clio-surface)] border border-[var(--clio-border)] mb-9 max-w-full truncate">
              {requestedPath}
            </div>
          )}

          {/* Clean CTA Buttons (Zero Arrows) */}
          <div className="flex flex-wrap items-center justify-center gap-3.5">
            <button
              onClick={() => {
                clioAudio.playSealStamp()
                onGoHome()
              }}
              className="px-7 py-3 rounded-full wax-seal border border-[#E5C88B]/45 text-[#F4EFE6] text-xs font-semibold tracking-[0.04em] transition-all duration-300 hover:-translate-y-0.5 hover:brightness-110"
            >
              Return Home
            </button>

            <button
              onClick={() => {
                clioAudio.playClick()
                onOpenFeed()
              }}
              className={`px-7 py-3 rounded-full text-xs font-medium tracking-[0.04em] border transition-all ${
                isLight
                  ? 'bg-[var(--clio-surface)] border-[var(--clio-border-strong)] text-[var(--clio-fg)] hover:border-[#9E1832]'
                  : 'bg-white/[0.04] border-white/15 text-[#F4EFE6]/85 hover:text-[#E5C88B] hover:border-[#C6A15B]/45'
              }`}
            >
              Open Stream
            </button>
          </div>
        </motion.div>
      </main>

      {/* Minimal Footer */}
      <footer className="relative z-20 border-t border-[var(--clio-border)] py-7 px-6 md:px-10">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between font-sans text-xs text-[var(--clio-muted)]">
          <span className="font-editorial text-base font-medium text-[var(--clio-fg)]">Clio</span>
          <span>2026</span>
        </div>
      </footer>
    </div>
  )
}
