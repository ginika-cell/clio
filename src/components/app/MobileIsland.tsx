import React, { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Award, BookMarked, ChevronUp, Layers, Pause, Play, ScrollText } from 'lucide-react'
import { MedicalPaper } from '../../types/paper'

export type IslandTab = 'feed' | 'library' | 'plugins' | 'ledger'

const NAV_ITEMS: { id: IslandTab; label: string; icon: typeof ScrollText }[] = [
  { id: 'feed', label: 'Stream', icon: ScrollText },
  { id: 'library', label: 'Library', icon: BookMarked },
  { id: 'plugins', label: 'Plugins', icon: Layers },
  { id: 'ledger', label: 'Ledger', icon: Award },
]

const SPRING = { type: 'spring' as const, stiffness: 420, damping: 34, mass: 0.8 }

interface MobileIslandProps {
  activeTab: string
  onSwitchTab: (tab: IslandTab) => void
  /** Hide the menu (e.g. while the full-screen reader is open); the player still shows */
  showNav: boolean
  paper: MedicalPaper | null
  isPlaying: boolean
  progressPct: number
  onTogglePlay: () => void
  /** The full player, shown when the island is expanded */
  fullPlayer: React.ReactNode
}

/**
 * Phone-only floating "island": the bottom menu as a capsule that grows to hold
 * the read-aloud player. Tap the title to open the full controls, the handle to fold them away.
 */
export const MobileIsland: React.FC<MobileIslandProps> = ({
  activeTab,
  onSwitchTab,
  showNav,
  paper,
  isPlaying,
  progressPct,
  onTogglePlay,
  fullPlayer,
}) => {
  const [expanded, setExpanded] = useState(false)
  const islandRef = useRef<HTMLDivElement>(null)

  // A new paper starts folded; closing the player resets it
  useEffect(() => {
    setExpanded(false)
  }, [paper?.id])

  // Tapping outside the island folds the full player away
  useEffect(() => {
    if (!expanded) return
    const onPointer = (e: PointerEvent) => {
      if (islandRef.current && !islandRef.current.contains(e.target as Node)) setExpanded(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [expanded])

  if (!showNav && !paper) return null

  return (
    <div className="md:hidden fixed inset-x-0 bottom-0 z-[60] flex justify-center px-3 pb-[calc(env(safe-area-inset-bottom,0px)+10px)] pointer-events-none">
      <motion.div
        ref={islandRef}
        layout
        transition={SPRING}
        style={{ borderRadius: 26 }}
        className="pointer-events-auto relative w-full max-w-[420px] clio-capsule !border-[var(--clio-border-strong)] shadow-[0_14px_40px_rgba(0,0,0,0.5)]"
      >
        <AnimatePresence initial={false} mode="popLayout">
          {paper && (
            <motion.div
              key={expanded ? 'full' : 'mini'}
              layout="position"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.18 }}
            >
              {expanded ? (
                <div className="px-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setExpanded(false)}
                    aria-label="Fold player away"
                    className="mx-auto mb-1 flex h-4 w-14 items-center justify-center"
                  >
                    <span className="h-1 w-9 rounded-full bg-[var(--clio-border-strong)]" />
                  </button>
                  {fullPlayer}
                </div>
              ) : (
                <div className="relative flex items-center gap-2 px-2 pt-2 pb-1.5">
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="w-9 h-9 rounded-full bg-[#B91C3C] text-[#F4EFE6] flex items-center justify-center shrink-0 active:scale-95 transition-transform"
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpanded(true)}
                    aria-label="Show player controls"
                    className="min-w-0 flex-1 flex items-center gap-2 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-[10px] uppercase tracking-[0.12em] text-[var(--clio-subtle)]">
                        {isPlaying ? 'Reading aloud' : 'Paused'}
                      </span>
                      <span className="block text-[12.5px] font-medium text-[var(--clio-fg)] truncate">
                        {paper.title}
                      </span>
                    </span>
                    <SoundBars active={isPlaying} />
                    <ChevronUp className="w-4 h-4 text-[var(--clio-muted)] shrink-0" />
                  </button>
                  <span
                    aria-hidden
                    className="absolute left-4 right-4 bottom-0 h-[2px] rounded-full bg-[var(--clio-border)] overflow-hidden"
                  >
                    <span
                      className="block h-full bg-[#B91C3C] transition-[width] duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </span>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {showNav && (
          <motion.nav layout="position" aria-label="Main" className="grid grid-cols-4 gap-1 p-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon
              const active = activeTab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSwitchTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex flex-col items-center justify-center gap-0.5 h-11 rounded-[20px] text-[10.5px] transition-colors ${
                    active ? 'text-[var(--clio-crimson-bright)] font-medium' : 'text-[var(--clio-muted)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="island-active-tab"
                      transition={SPRING}
                      className="absolute inset-0 rounded-[20px] bg-[#B91C3C]/12 border border-[#B91C3C]/25"
                    />
                  )}
                  <Icon className="relative w-4 h-4" />
                  <span className="relative">{item.label}</span>
                </button>
              )
            })}
          </motion.nav>
        )}
      </motion.div>
    </div>
  )
}

const SoundBars: React.FC<{ active: boolean }> = ({ active }) => (
  <span aria-hidden className="flex items-end gap-[2px] h-3.5 shrink-0">
    {[0, 1, 2, 3].map((i) => (
      <motion.span
        key={i}
        className="w-[2.5px] rounded-full bg-[var(--clio-gold)]"
        animate={active ? { height: ['30%', '100%', '45%', '80%', '30%'] } : { height: '30%' }}
        transition={
          active ? { duration: 1.1, repeat: Infinity, delay: i * 0.15, ease: 'easeInOut' } : { duration: 0.2 }
        }
        style={{ height: '30%' }}
      />
    ))}
  </span>
)
