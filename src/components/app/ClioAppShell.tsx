import React, { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  ArrowLeft,
  ArrowUp,
  Award,
  BookMarked,
  Clock,
  ExternalLink,
  Flame,
  Layers,
  ListPlus,
  Loader2,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { ThemePreference } from '../../hooks/useTheme'
import {
  FeedTab,
  JournalPlugin,
  LedgerStats,
  LibraryShelf,
  MedicalPaper,
  PluginId,
  ReadEntry,
  TrendingSummary,
  PaperHighlight,
  ReadingBookmark,
} from '../../types/paper'
import { ClioMark } from '../shared/ClioMark'
import { JournalLogo } from '../shared/JournalLogo'
import { ThemeToggle } from '../shared/ThemeToggle'
import { ReadAloudBar } from './ReadAloudBar'
import { MobileIsland } from './MobileIsland'
import { PaperTweetCard } from './PaperTweetCard'
import { PaperReaderModal } from './PaperReaderModal'
import { useReadAloud } from '../../hooks/useReadAloud'
import { clioAudio } from '../../utils/audio'
import { paperParams, setReaderTitle, track } from '../../utils/analytics'

export type AppTab = 'feed' | 'library' | 'plugins' | 'ledger'

interface ClioAppShellProps {
  initialTab: AppTab
  onTabRouteChange?: (tab: AppTab) => void
  onBackToLanding: () => void
  plugins: JournalPlugin[]
  onTogglePlugin: (id: PluginId) => void
  onAddCustomPlugin: (payload: {
    name: string
    issn?: string
    query?: string
    category?: string
  }) => Promise<string>
  onDeleteCustomPlugin: (pluginId: string) => Promise<void>
  allPapers: MedicalPaper[]
  feedPapers: MedicalPaper[]
  feedTotal: number
  hasMore: boolean
  isLoadingFeed: boolean
  isLoadingMore: boolean
  onLoadMore: () => void
  feedTab: FeedTab
  onFeedTabChange: (tab: FeedTab) => void
  topicFilter: string
  onTopicChange: (topic: string) => void
  evidenceFilter: string
  onEvidenceChange: (evidence: string) => void
  pluginFilter: string
  onPluginFilterChange: (pluginId: string) => void
  journalFilter: string
  onJournalFilterChange: (journal: string) => void
  highlights: PaperHighlight[]
  readingBookmarks: ReadingBookmark[]
  onAddHighlight: React.ComponentProps<typeof PaperReaderModal>['onAddHighlight']
  onRemoveHighlight: React.ComponentProps<typeof PaperReaderModal>['onRemoveHighlight']
  onSaveReadingSpot: React.ComponentProps<typeof PaperReaderModal>['onSaveReadingSpot']
  onRemoveReadingSpot: React.ComponentProps<typeof PaperReaderModal>['onRemoveReadingSpot']
  searchQuery: string
  onSearchChange: (q: string) => void
  isSyncing: boolean
  lastSyncedAt: string | null
  pendingNewCount: number
  onApplyPendingNew: () => void
  onSync: (topic?: string) => void
  shelves: LibraryShelf[]
  savedPaperIds: Set<string>
  onToggleShelf: (paperId: string, shelfId: string) => void
  onCreateShelf: (name: string) => void
  onDeleteShelf: (shelfId: string) => void
  queuedPaperIds: Set<string>
  onToggleQueue: (paper: MedicalPaper) => void
  ledger: ReadEntry[]
  ledgerStats: LedgerStats
  readPaperIds: Set<string>
  onToggleRead: (paper: MedicalPaper) => void
  dailyGoal: number
  onDailyGoalChange: (goal: number) => void
  trending: TrendingSummary
  themePreference: ThemePreference
  onThemeChange: (pref: ThemePreference) => void
}

const SPECIALTIES = [
  'All',
  'Cardiology',
  'Neurology',
  'Oncology',
  'Infectious Disease',
  'Endocrinology',
  'Pulmonology',
  'Nephrology',
]

const EVIDENCE_FILTERS = ['All', 'RCT / Trial', 'Meta-Analysis', 'Cohort', 'Preprint'] as const

const TIMELINE_TABS: { id: FeedTab; label: string }[] = [
  { id: 'for-you', label: 'For You' },
  { id: 'latest', label: 'Latest' },
  { id: 'high-impact', label: 'Landmark' },
  { id: 'unread', label: 'Unread' },
]

export const ClioAppShell: React.FC<ClioAppShellProps> = ({
  initialTab,
  onTabRouteChange,
  onBackToLanding,
  plugins,
  onTogglePlugin,
  onAddCustomPlugin,
  onDeleteCustomPlugin,
  allPapers,
  feedPapers,
  feedTotal,
  hasMore,
  isLoadingFeed,
  isLoadingMore,
  onLoadMore,
  feedTab,
  onFeedTabChange,
  topicFilter,
  onTopicChange,
  evidenceFilter,
  onEvidenceChange,
  pluginFilter,
  onPluginFilterChange,
  journalFilter,
  onJournalFilterChange,
  highlights,
  readingBookmarks,
  onAddHighlight,
  onRemoveHighlight,
  onSaveReadingSpot,
  onRemoveReadingSpot,
  searchQuery,
  onSearchChange,
  isSyncing,
  lastSyncedAt,
  pendingNewCount,
  onApplyPendingNew,
  onSync,
  shelves,
  savedPaperIds,
  onToggleShelf,
  onCreateShelf,
  onDeleteShelf,
  queuedPaperIds,
  onToggleQueue,
  ledger,
  ledgerStats,
  readPaperIds,
  onToggleRead,
  dailyGoal,
  onDailyGoalChange,
  trending,
  themePreference,
  onThemeChange,
}) => {
  const [activeTab, setActiveTab] = useState<AppTab>(initialTab)
  const mobileHeaderRef = useRef<HTMLElement>(null)
  const [mobileHeaderH, setMobileHeaderH] = useState(0)
  useEffect(() => {
    const el = mobileHeaderRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setMobileHeaderH(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const [selectedShelfId, setSelectedShelfId] = useState<string>(shelves[0]?.id || 'saved')
  const [newShelfName, setNewShelfName] = useState('')
  const [readerPaper, setReaderPaper] = useState<MedicalPaper | null>(null)
  const [audioOn, setAudioOn] = useState(clioAudio.enabled)
  const [focusedIdx, setFocusedIdx] = useState<number>(-1)
  const readAloud = useReadAloud()

  // Analytics + tab title: a paper opened in the reader, a paper started reading aloud
  useEffect(() => {
    setReaderTitle(readerPaper?.title ?? null, window.location.pathname)
    if (readerPaper) track('open_paper', paperParams(readerPaper))
  }, [readerPaper?.id])
  useEffect(() => {
    if (readAloud.activePaper) track('listen', paperParams(readAloud.activePaper))
  }, [readAloud.activePaper?.id])

  // Custom Open-Access Journal Plugin Builder State
  const [showCustomForm, setShowCustomForm] = useState(false)
  const [customName, setCustomName] = useState('')
  const [customIssn, setCustomIssn] = useState('')
  const [customQuery, setCustomQuery] = useState('')
  const [customError, setCustomError] = useState<string | null>(null)

  const searchInputRef = useRef<HTMLInputElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setActiveTab(initialTab)
  }, [initialTab])

  // Clicking a journal name opens that journal's shelf: every paper we hold from it
  const openJournal = (journal: string) => {
    clioAudio.playClick()
    onJournalFilterChange(journal)
    onPluginFilterChange('')
    onSearchChange('')
    onTopicChange('All')
    onEvidenceChange('All')
    if (feedTab === 'queue') onFeedTabChange('for-you')
    if (activeTab !== 'feed') {
      setActiveTab('feed')
      onTabRouteChange?.('feed')
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const switchAppTab = (next: AppTab) => {
    clioAudio.playClick()
    setActiveTab(next)
    onTabRouteChange?.(next)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Infinite scroll sentinel observer for doomscrolling
  useEffect(() => {
    if (activeTab !== 'feed' || !hasMore) return
    const el = sentinelRef.current
    if (!el) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onLoadMore()
        }
      },
      { rootMargin: '420px 0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [activeTab, hasMore, onLoadMore, feedPapers.length])

  // Twitter-style keyboard shortcuts: j/k navigate, r stamp read, b save, q queue, Enter open reader, / search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (readerPaper) return
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable) {
        return
      }

      if (e.key === '/') {
        e.preventDefault()
        searchInputRef.current?.focus()
        return
      }

      if (activeTab !== 'feed' || feedPapers.length === 0) return

      if (e.key === 'j') {
        e.preventDefault()
        setFocusedIdx((prev) => Math.min(feedPapers.length - 1, prev + 1))
      } else if (e.key === 'k') {
        e.preventDefault()
        setFocusedIdx((prev) => Math.max(0, prev <= 0 ? 0 : prev - 1))
      } else if (focusedIdx >= 0 && focusedIdx < feedPapers.length) {
        const targetPaper = feedPapers[focusedIdx]
        if (!targetPaper) return
        if (e.key === 'r') {
          e.preventDefault()
          clioAudio.playSealStamp()
          onToggleRead(targetPaper)
        } else if (e.key === 'b') {
          e.preventDefault()
          clioAudio.playClick()
          onToggleShelf(targetPaper.id, 'saved')
        } else if (e.key === 'q') {
          e.preventDefault()
          clioAudio.playClick()
          onToggleQueue(targetPaper)
        } else if (e.key === 'Enter' || e.key === 'o') {
          e.preventDefault()
          clioAudio.playClick()
          setReaderPaper(targetPaper)
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    activeTab,
    feedPapers,
    focusedIdx,
    readerPaper,
    onToggleRead,
    onToggleShelf,
    onToggleQueue,
  ])

  useEffect(() => {
    setFocusedIdx(-1)
  }, [feedTab, topicFilter, evidenceFilter, pluginFilter, searchQuery])

  const activeShelf = shelves.find((s) => s.id === selectedShelfId) || shelves[0]
  const shelfPapers = useMemo(() => {
    if (!activeShelf) return []
    const byId = new Map<string, MedicalPaper>()
    allPapers.forEach((p) => byId.set(p.id, p))
    feedPapers.forEach((p) => byId.set(p.id, p))
    return activeShelf.paperIds.map((id) => byId.get(id)).filter((p): p is MedicalPaper => Boolean(p))
  }, [activeShelf, allPapers, feedPapers])

  const totalMinutesRead = ledgerStats.totalMinutes || ledger.reduce((acc, item) => acc + item.readMinutes, 0)
  const pluginsByRegion = useMemo(() => {
    const order = ['Global', 'Africa', 'Asia', 'Europe', 'North America', 'Latin America', 'Oceania']
    const groups = new Map<string, JournalPlugin[]>()
    plugins.forEach((p) => {
      const region = p.region || 'Global'
      groups.set(region, [...(groups.get(region) || []), p])
    })
    return Array.from(groups.entries()).sort(
      ([a], [b]) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99),
    )
  }, [plugins])

  const journalBreakdown = useMemo(() => {
    const map = new Map<string, number>()
    ledger.forEach((e) => map.set(e.journal, (map.get(e.journal) || 0) + 1))
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1])
  }, [ledger])

  const specialtyBreakdown = useMemo(() => {
    const map = new Map<string, number>()
    ledger.forEach((e) => map.set(e.specialty, (map.get(e.specialty) || 0) + 1))
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1])
  }, [ledger])

  const goalCompletedCount = ledgerStats.todayCount > 0 ? ledgerStats.todayCount : ledger.length
  const progressPct = Math.min(100, Math.round((goalCompletedCount / Math.max(1, dailyGoal)) * 100))
  const miniR = 38
  const miniCirc = 2 * Math.PI * miniR
  const miniOffset = miniCirc - (progressPct / 100) * miniCirc

  const activePluginObj = useMemo(
    () => (pluginFilter ? plugins.find((p) => p.id === pluginFilter) : null),
    [pluginFilter, plugins],
  )

  const handleCreateShelf = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newShelfName.trim()) return
    clioAudio.playSealStamp()
    onCreateShelf(newShelfName)
    setNewShelfName('')
  }

  const handleCreateCustomPlugin = async (e: React.FormEvent) => {
    e.preventDefault()
    setCustomError(null)
    if (!customName.trim() || (!customIssn.trim() && !customQuery.trim())) {
      setCustomError('Enter a journal name and either an ISSN (e.g. 2044-6055) or search query.')
      return
    }
    try {
      clioAudio.playSealStamp()
      await onAddCustomPlugin({
        name: customName.trim(),
        issn: customIssn.trim() || undefined,
        query: customQuery.trim() || undefined,
      })
      setCustomName('')
      setCustomIssn('')
      setCustomQuery('')
      setShowCustomForm(false)
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : 'Unable to add journal plugin')
    }
  }

  return (
    <div className="min-h-screen bg-[var(--clio-bg)] text-[var(--clio-fg)] transition-colors duration-300">
      {/* Mobile Top Bar (< md) */}
      <header ref={mobileHeaderRef} className="md:hidden sticky top-0 z-40 bg-[var(--clio-header-scrolled)] backdrop-blur-xl border-b border-[var(--clio-border)] px-4 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => {
                clioAudio.playClick()
                onBackToLanding()
              }}
              className="w-8 h-8 rounded-full bg-[var(--clio-surface)] border border-[var(--clio-border)] flex items-center justify-center text-[var(--clio-muted)]"
              aria-label="Back to home"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <ClioMark className="w-7 h-7" />
              <span className="font-editorial text-xl font-semibold tracking-[0.04em]">Clio</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <ThemeToggle preference={themePreference} onChange={onThemeChange} compact />
            <button
              onClick={() => {
                clioAudio.playClick()
                onSync(searchQuery || undefined)
              }}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#B91C3C] text-[#F4EFE6] text-xs font-medium"
            >
              <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing' : 'Sync'}</span>
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--clio-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search trials, drugs, journals, DOI..."
            className="w-full bg-[var(--clio-surface)] border border-[var(--clio-border)] rounded-full pl-9 pr-8 py-1.5 text-xs text-[var(--clio-fg)] placeholder:text-[var(--clio-subtle)] focus:outline-none focus:border-[var(--clio-border-strong)]"
          />
          {searchQuery && (
            <button
              onClick={() => onSearchChange('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--clio-muted)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Authentic Twitter/X 3-Column Feed Architecture */}
      <div className="max-w-[1320px] mx-auto flex justify-center">
        {/* ================================================================
            COLUMN 1: TWITTER-STYLE PRIMARY LEFT NAVIGATION RAIL
            ================================================================ */}
        <aside className="hidden md:flex md:w-[78px] xl:w-[252px] shrink-0 flex-col justify-between sticky top-0 h-screen px-3 xl:px-4 py-5 select-none">
          <div className="space-y-6">
            {/* Brand Crest & Home Link */}
            <div className="flex items-center justify-between px-1 xl:px-2">
              <button
                onClick={() => {
                  clioAudio.playClick()
                  onBackToLanding()
                }}
                className="flex items-center gap-3 group text-left"
                title="Return to Clio Landing"
              >
                <ClioMark className="w-9 h-9 transition-transform duration-300 group-hover:scale-105" />
                <span className="hidden xl:inline font-editorial text-[28px] font-semibold tracking-[0.04em] text-[var(--clio-fg)]">
                  Clio
                </span>
              </button>

              <button
                onClick={() => {
                  clioAudio.playClick()
                  onBackToLanding()
                }}
                title="Back to Landing"
                className="hidden xl:flex w-8 h-8 rounded-full bg-[var(--clio-surface)] hover:bg-[var(--clio-surface-hover)] border border-[var(--clio-border)] items-center justify-center text-[var(--clio-muted)] hover:text-[var(--clio-fg)] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Primary Navigation Items */}
            <nav className="space-y-1">
              {[
                {
                  id: 'feed' as const,
                  label: 'Stream',
                  icon: ScrollText,
                  badge: trending.totalPapers || feedTotal,
                  active: activeTab === 'feed' && feedTab !== 'queue',
                  onClick: () => {
                    if (feedTab === 'queue') onFeedTabChange('for-you')
                    switchAppTab('feed')
                  },
                },
                {
                  id: 'queue' as const,
                  label: 'Up Next',
                  icon: ListPlus,
                  badge: queuedPaperIds.size,
                  active: activeTab === 'feed' && feedTab === 'queue',
                  onClick: () => {
                    onFeedTabChange('queue')
                    switchAppTab('feed')
                  },
                },
                {
                  id: 'library' as const,
                  label: 'Library',
                  icon: BookMarked,
                  badge: savedPaperIds.size,
                  active: activeTab === 'library',
                  onClick: () => switchAppTab('library'),
                },
                {
                  id: 'plugins' as const,
                  label: 'Plugins',
                  icon: Layers,
                  badge: plugins.filter((p) => p.enabled).length,
                  active: activeTab === 'plugins',
                  onClick: () => switchAppTab('plugins'),
                },
                {
                  id: 'ledger' as const,
                  label: 'Reading Ledger',
                  icon: Award,
                  badge: ledger.length,
                  active: activeTab === 'ledger',
                  onClick: () => switchAppTab('ledger'),
                },
              ].map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.id}
                    onClick={item.onClick}
                    title={item.label}
                    className={`w-full flex items-center justify-center xl:justify-between px-3 xl:px-4 py-3 rounded-full text-[15px] transition-all border ${
                      item.active
                        ? 'bg-[#B91C3C]/14 text-[var(--clio-fg)] border-[#B91C3C]/40 font-semibold'
                        : 'text-[var(--clio-muted)] hover:text-[var(--clio-fg)] hover:bg-[var(--clio-surface-hover)] border-transparent font-normal'
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      <Icon
                        className={`w-[19px] h-[19px] shrink-0 ${
                          item.active
                            ? 'text-[var(--clio-crimson-bright)]'
                            : 'text-[var(--clio-gold)]'
                        }`}
                      />
                      <span className="hidden xl:inline">{item.label}</span>
                    </div>
                    {item.badge > 0 && (
                      <span className="hidden xl:inline font-mono text-[11px] text-[var(--clio-subtle)]">
                        {item.badge}
                      </span>
                    )}
                  </button>
                )
              })}
            </nav>

            {/* Primary Crimson Wax-Seal Action Button (Twitter Primary Post CTA Slot) */}
            <div className="pt-1">
              <button
                onClick={() => {
                  clioAudio.playSealStamp()
                  onSync(searchQuery || undefined)
                }}
                disabled={isSyncing}
                title="Fetch latest manuscripts from open-access medical APIs"
                className="w-full h-11 rounded-full wax-seal text-[#F4EFE6] font-sans text-sm font-semibold flex items-center justify-center gap-2 transition-transform active:scale-[0.98] disabled:opacity-75"
              >
                <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                <span className="hidden xl:inline">
                  {isSyncing ? 'Syncing Archives...' : 'Sync New Scrolls'}
                </span>
              </button>
              {lastSyncedAt && (
                <div className="hidden xl:block text-center font-mono text-[10px] text-[var(--clio-subtle)] mt-2">
                  Synced · {lastSyncedAt}
                </div>
              )}
            </div>
          </div>

          {/* Bottom Controls & Scholar Streak Pod */}
          <div className="space-y-3">
            <div className="flex flex-col xl:flex-row items-center justify-between gap-2 px-1">
              <ThemeToggle preference={themePreference} onChange={onThemeChange} compact />
              <button
                onClick={() => setAudioOn(clioAudio.toggle())}
                aria-label="Toggle tactile chimes"
                title={audioOn ? 'Sound chimes on' : 'Sound chimes muted'}
                className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
                  audioOn
                    ? 'border-[var(--clio-border-strong)] text-[var(--clio-gold)] bg-[#C6A15B]/12'
                    : 'border-[var(--clio-border)] text-[var(--clio-muted)] hover:text-[var(--clio-fg)]'
                }`}
              >
                {audioOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>
            </div>

            <button
              onClick={() => switchAppTab('ledger')}
              className="hidden xl:flex w-full items-center justify-between rounded-2xl bg-[var(--clio-surface)] hover:border-[var(--clio-border-strong)] border border-[var(--clio-border)] px-3.5 py-2.5 text-left transition-colors"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--clio-fg)] flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-[var(--clio-crimson-bright)]" />
                  <span>{ledgerStats.streakDays}-Day Streak</span>
                </div>
                <div className="font-mono text-[10px] text-[var(--clio-muted)] mt-0.5">
                  {ledger.length} read · {totalMinutesRead}m total
                </div>
              </div>
              <span className="font-mono text-xs text-[var(--clio-gold)]">{progressPct}%</span>
            </button>
          </div>
        </aside>

        {/* ================================================================
            COLUMN 2: CENTER TIMELINE / ACTIVE VIEW (660px Twitter Width)
            ================================================================ */}
        <main className={`flex-1 min-w-0 max-w-[660px] border-x border-[var(--clio-border)] min-h-screen ${readAloud.activePaper ? 'pb-40' : 'pb-28'} md:pb-16`}>
          {activeTab === 'feed' && (
            <div>
              {/* Sticky Frosted Twitter-Style Tabbed Timeline Header */}
              <div
                style={{ ['--clio-mh' as string]: `${mobileHeaderH}px` }}
                className="sticky top-[var(--clio-mh)] md:top-0 z-30 bg-[var(--clio-header-scrolled)] backdrop-blur-xl"
              >
                {/* Horizontal Timeline Tabs (For You / Latest / Landmark / Unread) */}
                {feedTab === 'queue' ? (
                  <div className="px-5 py-3.5 flex items-center justify-between border-b border-[var(--clio-border)]">
                    <div className="flex items-center gap-2.5">
                      <ListPlus className="w-4 h-4 text-[var(--clio-verdigris)]" />
                      <h1 className="font-editorial text-2xl font-medium">Up Next Queue</h1>
                    </div>
                    <button
                      onClick={() => onFeedTabChange('for-you')}
                      className="text-xs text-[var(--clio-gold)] hover:underline"
                    >
                      Back to For You
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-4 border-b border-[var(--clio-border)]">
                    {TIMELINE_TABS.map((t) => {
                      const active = feedTab === t.id
                      return (
                        <button
                          key={t.id}
                          onClick={() => {
                            clioAudio.playClick()
                            onFeedTabChange(t.id)
                          }}
                          className={`relative py-3.5 text-center text-[13.5px] transition-colors hover:bg-[var(--clio-surface-hover)] ${
                            active
                              ? 'font-semibold text-[var(--clio-fg)]'
                              : 'font-normal text-[var(--clio-muted)]'
                          }`}
                        >
                          <span>{t.label}</span>
                          {active && (
                            <motion.div
                              layoutId="clioFeedTabIndicator"
                              className="absolute bottom-0 inset-x-0 mx-auto w-14 h-[3px] rounded-full bg-[#B91C3C]"
                            />
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Specialty & study-type filters: scroll away on phones, stay pinned under the tabs on larger screens */}
              <div className="md:sticky md:top-[49px] z-20 bg-[var(--clio-header-scrolled)] backdrop-blur-xl border-b border-[var(--clio-border)]">
                <div className="px-4 sm:px-5 py-2.5 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {SPECIALTIES.map((spec) => {
                      const active = topicFilter === spec
                      return (
                        <button
                          key={spec}
                          onClick={() => {
                            clioAudio.playClick()
                            onTopicChange(spec)
                          }}
                          className={`px-3 py-1 rounded-full text-xs whitespace-nowrap transition-all border ${
                            active
                              ? 'bg-[#B91C3C] text-[#F4EFE6] border-[#B91C3C] font-medium'
                              : 'bg-[var(--clio-surface)] text-[var(--clio-muted)] border-[var(--clio-border)] hover:text-[var(--clio-fg)]'
                          }`}
                        >
                          {spec}
                        </button>
                      )
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
                      {EVIDENCE_FILTERS.map((ef) => (
                        <button
                          key={ef}
                          onClick={() => {
                            clioAudio.playClick()
                            onEvidenceChange(ef)
                          }}
                          className={`px-2.5 py-0.5 rounded-full font-sans text-[11.5px] whitespace-nowrap transition-colors ${
                            evidenceFilter === ef
                              ? 'bg-[#C6A15B]/18 text-[var(--clio-gold)] font-medium'
                              : 'text-[var(--clio-muted)] hover:text-[var(--clio-fg)]'
                          }`}
                        >
                          {ef}
                        </button>
                      ))}

                      {activePluginObj && (
                        <button
                          onClick={() => onPluginFilterChange('')}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#B91C3C]/15 border border-[#B91C3C]/35 text-[11px] text-[var(--clio-crimson-bright)]"
                        >
                          <span>{activePluginObj.name}</span>
                          <X className="w-3 h-3" />
                        </button>
                      )}

                    <span className="ml-auto pl-2 font-mono text-[10.5px] text-[var(--clio-subtle)] shrink-0">
                      {feedTotal} {feedTotal === 1 ? 'scroll' : 'scrolls'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Twitter-style "Show X new manuscripts" banner */}
              {pendingNewCount > 0 && (
                <div className="px-4 py-2.5 border-b border-[var(--clio-border)] bg-[#B91C3C]/[0.06] flex justify-center">
                  <button
                    onClick={() => {
                      clioAudio.playClick()
                      onApplyPendingNew()
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#B91C3C] text-[#F4EFE6] text-xs font-medium shadow-md hover:brightness-110 transition-all"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                    <span>Show {pendingNewCount} new open-access manuscripts</span>
                  </button>
                </div>
              )}

              {/* Journal shelf banner: shown after clicking a journal name */}
              {journalFilter && (
                <div className="px-4 sm:px-5 py-3 border-b border-[var(--clio-border)] bg-[var(--clio-surface)]/55 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      onClick={() => {
                        clioAudio.playClick()
                        onJournalFilterChange('')
                      }}
                      aria-label="Back to all journals"
                      title="Back to all journals"
                      className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--clio-muted)] hover:text-[var(--clio-fg)] hover:bg-[var(--clio-surface-hover)] shrink-0"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <p className="font-editorial text-lg leading-tight text-[var(--clio-fg)] truncate">
                        {journalFilter}
                      </p>
                      <p className="text-[11.5px] text-[var(--clio-muted)]">
                        {feedTotal} {feedTotal === 1 ? 'paper' : 'papers'} in the archive
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      clioAudio.playClick()
                      onJournalFilterChange('')
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full border border-[var(--clio-border)] text-xs text-[var(--clio-muted)] hover:text-[var(--clio-fg)] shrink-0"
                  >
                    <X className="w-3 h-3" />
                    <span>All journals</span>
                  </button>
                </div>
              )}

              {/* Active Search Live Fetch Bar when querying niche topics */}
              {searchQuery.trim().length >= 2 && (
                <div className="px-5 py-2.5 border-b border-[var(--clio-border)] bg-[var(--clio-surface)]/55 flex items-center justify-between gap-3">
                  <span className="text-xs text-[var(--clio-muted)] truncate">
                    Archive results for <strong className="text-[var(--clio-fg)]">“{searchQuery}”</strong>
                  </span>
                  <button
                    onClick={() => {
                      clioAudio.playClick()
                      onSync(searchQuery.trim())
                    }}
                    disabled={isSyncing}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#C6A15B]/16 border border-[#C6A15B]/45 text-xs text-[var(--clio-gold)] hover:brightness-110 shrink-0"
                  >
                    <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>Pull Live APIs</span>
                  </button>
                </div>
              )}

              {/* Timeline Feed Content */}
              {isLoadingFeed && feedPapers.length === 0 ? (
                <div className="py-24 flex flex-col items-center justify-center gap-3 text-[var(--clio-muted)]">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--clio-gold)]" />
                  <span className="font-editorial text-lg">Unrolling manuscripts...</span>
                </div>
              ) : feedPapers.length === 0 ? (
                <div className="px-6 py-20 text-center space-y-3">
                  <p className="font-editorial text-2xl text-[var(--clio-muted)]">
                    {feedTab === 'queue'
                      ? 'Your Up Next queue is clear.'
                      : feedTab === 'unread'
                        ? 'Every manuscript in this filter has been read.'
                        : 'No manuscripts match this filter.'}
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    {searchQuery.trim().length >= 2 && (
                      <button
                        onClick={() => onSync(searchQuery.trim())}
                        disabled={isSyncing}
                        className="px-4 py-2 rounded-full bg-[#B91C3C] text-[#F4EFE6] text-xs font-medium"
                      >
                        Fetch “{searchQuery}” from Open Access APIs
                      </button>
                    )}
                    <button
                      onClick={() => {
                        onSearchChange('')
                        onEvidenceChange('All')
                        onTopicChange('All')
                        onPluginFilterChange('')
                        onJournalFilterChange('')
                        if (feedTab === 'queue') onFeedTabChange('for-you')
                      }}
                      className="px-4 py-2 rounded-full bg-[var(--clio-surface)] border border-[var(--clio-border)] text-xs text-[var(--clio-gold)]"
                    >
                      Reset Filters
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  {feedPapers.map((paper, idx) => (
                    <PaperTweetCard
                      key={paper.id}
                      paper={paper}
                      isRead={readPaperIds.has(paper.id)}
                      isSaved={savedPaperIds.has(paper.id)}
                      isQueued={queuedPaperIds.has(paper.id)}
                      isSpeaking={readAloud.activePaper?.id === paper.id && readAloud.isPlaying}
                      isSynthesizing={readAloud.activePaper?.id === paper.id && readAloud.isSynthesizing}
                      isFocused={idx === focusedIdx}
                      shelves={shelves}
                      onToggleRead={onToggleRead}
                      onToggleShelf={onToggleShelf}
                      onToggleQueue={onToggleQueue}
                      onToggleListen={(p) => readAloud.playPaper(p)}
                      onOpenReader={setReaderPaper}
                      onOpenJournal={openJournal}
                    />
                  ))}

                  {/* Infinite Scroll Sentinel */}
                  <div ref={sentinelRef} className="py-8 flex flex-col items-center justify-center">
                    {isLoadingMore ? (
                      <div className="inline-flex items-center gap-2 text-xs text-[var(--clio-muted)]">
                        <Loader2 className="w-4 h-4 animate-spin text-[var(--clio-gold)]" />
                        <span>Loading more open-access scrolls...</span>
                      </div>
                    ) : hasMore ? (
                      <button
                        onClick={onLoadMore}
                        className="px-4 py-1.5 rounded-full bg-[var(--clio-surface)] border border-[var(--clio-border)] text-xs text-[var(--clio-muted)] hover:text-[var(--clio-fg)]"
                      >
                        Load more manuscripts
                      </button>
                    ) : (
                      <span className="font-editorial italic text-sm text-[var(--clio-subtle)]">
                        End of current archive selection · Sync to pull newer trials
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==============================================================
              TAB 2: PERSONAL LIBRARY SHELVES (/library)
              ============================================================== */}
          {activeTab === 'library' && (
            <div className="p-5 sm:p-7 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="font-editorial text-3xl sm:text-4xl font-light">
                    Library Shelves
                  </h1>
                  <p className="text-xs text-[var(--clio-muted)] mt-1">
                    Curated collections persisted in your local archive.
                  </p>
                </div>

                <form onSubmit={handleCreateShelf} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newShelfName}
                    onChange={(e) => setNewShelfName(e.target.value)}
                    placeholder="New shelf name..."
                    className="bg-[var(--clio-surface)] border border-[var(--clio-border)] focus:border-[var(--clio-border-strong)] rounded-full px-3.5 py-1.5 text-xs text-[var(--clio-fg)] placeholder:text-[var(--clio-subtle)] focus:outline-none w-44"
                  />
                  <button
                    type="submit"
                    className="w-8 h-8 rounded-full bg-[#B91C3C] text-[#F4EFE6] flex items-center justify-center transition-colors hover:brightness-110"
                    aria-label="Create shelf"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </form>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {shelves.map((shelf) => {
                  const active = shelf.id === activeShelf?.id
                  return (
                    <div key={shelf.id} className="inline-flex items-center">
                      <button
                        onClick={() => {
                          clioAudio.playClick()
                          setSelectedShelfId(shelf.id)
                        }}
                        className={`px-4 py-2 rounded-full text-xs border transition-all flex items-center gap-2 ${
                          active
                            ? 'bg-[#C6A15B]/18 border-[#C6A15B]/55 text-[var(--clio-fg)] font-medium'
                            : 'bg-[var(--clio-surface)] border-[var(--clio-border)] text-[var(--clio-muted)] hover:text-[var(--clio-fg)]'
                        }`}
                      >
                        <span className="font-editorial font-semibold text-[var(--clio-gold)]">
                          {shelf.roman}
                        </span>
                        <span>{shelf.name}</span>
                        <span className="font-mono text-[10px] text-[var(--clio-subtle)]">
                          {shelf.paperIds.length}
                        </span>
                      </button>
                      {active && shelf.id !== 'saved' && (
                        <button
                          onClick={() => {
                            clioAudio.playClick()
                            onDeleteShelf(shelf.id)
                            setSelectedShelfId('saved')
                          }}
                          title="Delete shelf"
                          className="ml-1 w-7 h-7 rounded-full hover:bg-[var(--clio-surface-hover)] flex items-center justify-center text-[var(--clio-subtle)] hover:text-[#DF3655]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>

              <div className="border-t border-[var(--clio-border)] -mx-5 sm:-mx-7">
                {shelfPapers.length === 0 ? (
                  <div className="py-16 text-center text-sm text-[var(--clio-muted)]">
                    This shelf is empty. Bookmark any manuscript in the Stream.
                  </div>
                ) : (
                  shelfPapers.map((paper) => (
                    <PaperTweetCard
                      key={paper.id}
                      paper={paper}
                      isRead={readPaperIds.has(paper.id)}
                      isSaved={savedPaperIds.has(paper.id)}
                      isQueued={queuedPaperIds.has(paper.id)}
                      isSpeaking={readAloud.activePaper?.id === paper.id && readAloud.isPlaying}
                      isSynthesizing={readAloud.activePaper?.id === paper.id && readAloud.isSynthesizing}
                      shelves={shelves}
                      onToggleRead={onToggleRead}
                      onToggleShelf={onToggleShelf}
                      onToggleQueue={onToggleQueue}
                      onToggleListen={(p) => readAloud.playPaper(p)}
                      onOpenReader={setReaderPaper}
                    />
                  ))
                )}
              </div>
            </div>
          )}

          {/* ==============================================================
              TAB 3: OPEN-ACCESS JOURNAL PLUGINS & CUSTOM ISSN BUILDER (/plugins)
              ============================================================== */}
          {activeTab === 'plugins' && (
            <div className="p-5 sm:p-7 space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="font-editorial text-3xl sm:text-4xl font-light">
                    Open Journal Plugins
                  </h1>
                  <p className="text-xs text-[var(--clio-muted)] mt-1">
                    Free keyless connectors streaming open-access clinical literature into SQLite.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      clioAudio.playClick()
                      setShowCustomForm((v) => !v)
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--clio-surface)] border border-[var(--clio-border-strong)] font-sans text-xs font-medium text-[var(--clio-gold)]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Journal / ISSN</span>
                  </button>

                  <button
                    onClick={() => onSync()}
                    disabled={isSyncing}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#B91C3C] text-[#F4EFE6] font-sans text-xs font-medium"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>{isSyncing ? 'Syncing...' : 'Sync All'}</span>
                  </button>
                </div>
              </div>

              {/* Add Custom Open-Access Journal Form */}
              {showCustomForm && (
                <form
                  onSubmit={handleCreateCustomPlugin}
                  className="rounded-2xl bg-[var(--clio-surface)] border border-[var(--clio-border-strong)] p-5 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-editorial text-xl font-medium text-[var(--clio-fg)]">
                      Connect Open-Access Journal or Specialty Feed
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCustomForm(false)}
                      className="text-[var(--clio-muted)] hover:text-[var(--clio-fg)]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder="Journal Title (e.g. Circulation OA)"
                      className="bg-[var(--clio-bg)] border border-[var(--clio-border)] rounded-xl px-3.5 py-2 text-xs text-[var(--clio-fg)] placeholder:text-[var(--clio-subtle)] focus:outline-none focus:border-[var(--clio-border-strong)]"
                    />
                    <input
                      type="text"
                      value={customIssn}
                      onChange={(e) => setCustomIssn(e.target.value)}
                      placeholder="ISSN (optional, e.g. 2047-9980)"
                      className="bg-[var(--clio-bg)] border border-[var(--clio-border)] rounded-xl px-3.5 py-2 text-xs font-mono text-[var(--clio-fg)] placeholder:text-[var(--clio-subtle)] focus:outline-none focus:border-[var(--clio-border-strong)]"
                    />
                  </div>

                  <input
                    type="text"
                    value={customQuery}
                    onChange={(e) => setCustomQuery(e.target.value)}
                    placeholder="Topic or Europe PMC query (optional, e.g. heart failure SGLT2 randomized)"
                    className="w-full bg-[var(--clio-bg)] border border-[var(--clio-border)] rounded-xl px-3.5 py-2 text-xs text-[var(--clio-fg)] placeholder:text-[var(--clio-subtle)] focus:outline-none focus:border-[var(--clio-border-strong)]"
                  />

                  {customError && (
                    <p className="text-xs text-[var(--clio-crimson-bright)]">{customError}</p>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isSyncing}
                      className="px-5 py-2 rounded-full bg-[#B91C3C] text-[#F4EFE6] text-xs font-semibold"
                    >
                      {isSyncing ? 'Connecting & Syncing...' : 'Connect & Sync'}
                    </button>
                  </div>
                </form>
              )}

              {pluginsByRegion.map(([region, regionPlugins]) => (
              <section key={region} className="space-y-3">
                <div className="flex items-baseline justify-between border-b border-[var(--clio-border)] pb-2">
                  <h2 className="font-editorial text-xl font-medium text-[var(--clio-fg)]">{region}</h2>
                  <span className="font-mono text-[10.5px] text-[var(--clio-subtle)]">
                    {regionPlugins.filter((p) => p.enabled).length}/{regionPlugins.length} on
                  </span>
                </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {regionPlugins.map((plugin) => (
                  <div
                    key={plugin.id}
                    className={`rounded-2xl p-5 border transition-all flex flex-col justify-between ${
                      plugin.enabled
                        ? 'bg-[var(--clio-surface)] border-[var(--clio-border-strong)]'
                        : 'bg-[var(--clio-surface-hover)] border-[var(--clio-border)] opacity-70'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2.5">
                          {plugin.isCore && (
                            <div className="w-8 h-8 rounded-lg bg-[#F4EFE6] border border-[#C6A15B]/35 p-1 flex items-center justify-center">
                              <JournalLogo id={plugin.id} className="w-full h-full" />
                            </div>
                          )}
                          <span className="font-mono text-xs text-[var(--clio-gold)]">
                            {plugin.romanNumeral} · {plugin.shortCode}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          {plugin.isCustom && (
                            <button
                              onClick={() => onDeleteCustomPlugin(plugin.id)}
                              title="Remove custom plugin"
                              className="text-[var(--clio-subtle)] hover:text-[#DF3655]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            onClick={() => {
                              clioAudio.playClick()
                              onTogglePlugin(plugin.id)
                            }}
                            className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                              plugin.enabled ? 'bg-[#B91C3C]' : 'bg-[var(--clio-border)]'
                            }`}
                            aria-label={`Toggle ${plugin.name}`}
                          >
                            <div
                              className={`w-5 h-5 rounded-full bg-[#F4EFE6] transition-transform ${
                                plugin.enabled ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      </div>

                      <h3 className="font-editorial text-2xl font-medium text-[var(--clio-fg)]">
                        {plugin.name}
                      </h3>
                      <p className="text-xs text-[var(--clio-muted)] mt-1 leading-relaxed">
                        {plugin.description}
                      </p>
                    </div>

                    <div className="flex items-center justify-between mt-4 pt-3 border-t border-[var(--clio-border)] font-mono text-[10px]">
                      <span className="text-[var(--clio-subtle)] truncate pr-2">
                        {plugin.endpointLabel}
                      </span>
                      <button
                        onClick={() => {
                          onPluginFilterChange(plugin.id)
                          switchAppTab('feed')
                        }}
                        className="text-[var(--clio-verdigris)] hover:underline shrink-0"
                      >
                        {plugin.liveCount ? `${plugin.liveCount} scrolls →` : 'Open API'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              </section>
              ))}
            </div>
          )}

          {/* ==============================================================
              TAB 4: CLINICAL READING LEDGER (/ledger)
              ============================================================== */}
          {activeTab === 'ledger' && (
            <div className="p-5 sm:p-7 space-y-7">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="font-editorial text-3xl sm:text-4xl font-light">
                    Reading Ledger
                  </h1>
                  <p className="text-xs text-[var(--clio-muted)] mt-1">
                    Persistent record of manuscripts completed and specialties covered.
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="font-sans text-xs text-[var(--clio-muted)] mr-1">Daily Goal</span>
                  {[3, 5, 8, 12].map((g) => (
                    <button
                      key={g}
                      onClick={() => {
                        clioAudio.playClick()
                        onDailyGoalChange(g)
                      }}
                      className={`w-8 h-8 rounded-full font-mono text-xs border transition-colors ${
                        dailyGoal === g
                          ? 'bg-[#B91C3C] border-[#B91C3C] text-[#F4EFE6] font-semibold'
                          : 'bg-[var(--clio-surface)] border-[var(--clio-border)] text-[var(--clio-muted)] hover:text-[var(--clio-fg)]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              {/* Medallion Summary Card */}
              <div className="rounded-3xl bg-[var(--clio-surface)] border border-[var(--clio-border)] p-6 flex flex-col sm:flex-row items-center gap-6">
                <div className="relative w-28 h-28 flex items-center justify-center shrink-0">
                  <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 92 92">
                    <circle
                      cx="46"
                      cy="46"
                      r={miniR}
                      fill="none"
                      stroke="var(--clio-border)"
                      strokeWidth="3.5"
                    />
                    <circle
                      cx="46"
                      cy="46"
                      r={miniR}
                      fill="none"
                      stroke="#B91C3C"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeDasharray={miniCirc}
                      strokeDashoffset={miniOffset}
                    />
                  </svg>
                  <img
                    src="/assets/laurel-seal-med.jpg"
                    alt="Clio Medallion"
                    className="w-16 h-16 rounded-full object-cover"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 flex-1 w-full text-center sm:text-left">
                  <div>
                    <div className="font-editorial text-4xl font-medium text-[var(--clio-fg)]">
                      {ledger.length}
                    </div>
                    <div className="font-sans text-xs text-[var(--clio-muted)] mt-0.5">
                      Papers Read
                    </div>
                  </div>
                  <div>
                    <div className="font-editorial text-4xl font-medium text-[var(--clio-crimson-bright)]">
                      {ledgerStats.streakDays}d
                    </div>
                    <div className="font-sans text-xs text-[var(--clio-muted)] mt-0.5">
                      Active Streak
                    </div>
                  </div>
                  <div>
                    <div className="font-editorial text-4xl font-medium text-[var(--clio-verdigris)]">
                      {journalBreakdown.length}
                    </div>
                    <div className="font-sans text-xs text-[var(--clio-muted)] mt-0.5">
                      Journals
                    </div>
                  </div>
                  <div>
                    <div className="font-editorial text-4xl font-medium text-[var(--clio-gold)]">
                      {totalMinutesRead}m
                    </div>
                    <div className="font-sans text-xs text-[var(--clio-muted)] mt-0.5">
                      Study Time
                    </div>
                  </div>
                </div>
              </div>

              {/* 14-Day Reading Cadence Chart */}
              {ledgerStats.activity14d.length > 0 && (
                <div className="rounded-2xl bg-[var(--clio-surface)] border border-[var(--clio-border)] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-sans text-xs font-semibold text-[var(--clio-gold)]">
                      14-Day Reading Cadence
                    </span>
                    <span className="font-mono text-[11px] text-[var(--clio-muted)]">
                      Today: {ledgerStats.todayCount} / {dailyGoal}
                    </span>
                  </div>
                  <div className="grid grid-cols-[repeat(14,minmax(0,1fr))] gap-1.5 items-end h-20 pt-2">
                    {ledgerStats.activity14d.map((pt) => {
                      const maxVal = Math.max(
                        dailyGoal,
                        ...ledgerStats.activity14d.map((d) => d.count),
                        1,
                      )
                      const heightPct = pt.count === 0 ? 10 : Math.max(22, Math.round((pt.count / maxVal) * 100))
                      return (
                        <div
                          key={pt.date}
                          title={`${pt.label}: ${pt.count} read`}
                          className="flex flex-col items-center justify-end h-full gap-1"
                        >
                          <div
                            style={{ height: `${heightPct}%` }}
                            className={`w-full rounded-t-md transition-all ${
                              pt.count > 0
                                ? 'bg-gradient-to-t from-[#9E1832] to-[#DF3655]'
                                : 'bg-[var(--clio-border)]'
                            }`}
                          />
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Journals & Specialties Breakdown */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-[var(--clio-surface)] border border-[var(--clio-border)] p-5 space-y-3.5">
                  <div className="font-sans text-xs font-semibold text-[var(--clio-gold)]">
                    Journals Covered
                  </div>
                  {journalBreakdown.length === 0 ? (
                    <p className="text-xs text-[var(--clio-muted)]">No journals recorded yet.</p>
                  ) : (
                    journalBreakdown.slice(0, 8).map(([journal, count]) => (
                      <div key={journal} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <button
                            type="button"
                            onClick={() => openJournal(journal)}
                            className="truncate text-left text-[var(--clio-fg)] hover:text-[var(--clio-crimson-bright)] hover:underline pr-2"
                          >
                            {journal}
                          </button>
                          <span className="font-mono text-[var(--clio-crimson-bright)] shrink-0">
                            {count}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[var(--clio-border)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#B91C3C]"
                            style={{
                              width: `${Math.min(100, (count / Math.max(1, ledger.length)) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="rounded-2xl bg-[var(--clio-surface)] border border-[var(--clio-border)] p-5 space-y-3.5">
                  <div className="font-sans text-xs font-semibold text-[var(--clio-gold)]">
                    Specialties
                  </div>
                  {specialtyBreakdown.length === 0 ? (
                    <p className="text-xs text-[var(--clio-muted)]">
                      Stamp papers read to track specialty coverage.
                    </p>
                  ) : (
                    specialtyBreakdown.slice(0, 8).map(([spec, count]) => (
                      <div key={spec} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[var(--clio-fg)]">{spec}</span>
                          <span className="font-mono text-[var(--clio-gold)]">{count}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[var(--clio-border)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#C6A15B]"
                            style={{
                              width: `${Math.min(100, (count / Math.max(1, ledger.length)) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Chronological Completed Scrolls */}
              <div className="space-y-3">
                <div className="font-sans text-xs font-medium text-[var(--clio-muted)]">
                  Completed Scrolls
                </div>
                {ledger.length === 0 ? (
                  <p className="text-sm text-[var(--clio-muted)] py-8 text-center">
                    Nothing stamped yet. Stamp any manuscript as read in the Stream.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {ledger.map((entry) => {
                      const matchingPaper =
                        allPapers.find((p) => p.id === entry.paperId) ||
                        feedPapers.find((p) => p.id === entry.paperId)
                      return (
                        <div
                          key={entry.paperId}
                          className="flex items-center justify-between gap-4 rounded-2xl bg-[var(--clio-surface)] border border-[var(--clio-border)] px-4 py-3.5"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (matchingPaper) {
                                clioAudio.playClick()
                                setReaderPaper(matchingPaper)
                              }
                            }}
                            className="min-w-0 text-left flex-1"
                          >
                            <div className="flex items-center gap-2 font-mono text-[10px] text-[var(--clio-gold)]">
                              <span className="truncate">{entry.journal}</span>
                              <span>·</span>
                              <span className="text-[var(--clio-muted)]">{entry.specialty}</span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1 text-[var(--clio-muted)]">
                                <Clock className="w-2.5 h-2.5" />
                                {entry.readMinutes}m
                              </span>
                            </div>
                            <div className="font-editorial text-lg text-[var(--clio-fg)] hover:text-[var(--clio-crimson-bright)] transition-colors truncate mt-0.5">
                              {entry.title}
                            </div>
                          </button>

                          <button
                            onClick={() => {
                              clioAudio.playClick()
                              onToggleRead(
                                matchingPaper || {
                                  id: entry.paperId,
                                  pluginId: 'europe-pmc',
                                  journal: entry.journal,
                                  journalAbbrev: 'OA',
                                  title: entry.title,
                                  authors: [],
                                  publishedDate: '',
                                  specialty: entry.specialty,
                                  evidenceLevel: 'Clinical Study',
                                  url: '#',
                                  readMinutes: entry.readMinutes,
                                  isOpenAccess: true,
                                  pico: { population: '', intervention: '', comparison: '', outcome: '' },
                                  abstract: '',
                                  visualMetrics: [],
                                },
                              )
                            }}
                            title="Remove from ledger"
                            className="w-8 h-8 rounded-full hover:bg-[var(--clio-surface-hover)] flex items-center justify-center text-[var(--clio-muted)] hover:text-[#DF3655] shrink-0 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>

        {/* ================================================================
            COLUMN 3: TWITTER-STYLE RIGHT DISCOVERY & PROGRESS RAIL
            ================================================================ */}
        <aside className="hidden lg:flex w-[320px] xl:w-[346px] shrink-0 flex-col gap-4 sticky top-0 h-screen overflow-y-auto px-5 py-4">
          {/* Instant SQLite FTS5 Search Input */}
          <div className="sticky top-0 z-10 pt-1 pb-1 bg-[var(--clio-bg)]">
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--clio-muted)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  onSearchChange(e.target.value)
                  if (activeTab !== 'feed') switchAppTab('feed')
                }}
                placeholder="Search trials, drugs, DOI..."
                className="w-full bg-[var(--clio-surface)] border border-[var(--clio-border)] focus:border-[var(--clio-border-strong)] rounded-full pl-10 pr-10 py-2.5 text-xs text-[var(--clio-fg)] placeholder:text-[var(--clio-subtle)] focus:outline-none transition-colors"
              />
              {searchQuery ? (
                <button
                  onClick={() => onSearchChange('')}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--clio-muted)] hover:text-[var(--clio-fg)]"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <kbd className="absolute right-3.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-[var(--clio-bg)] border border-[var(--clio-border)] font-mono text-[10px] text-[var(--clio-subtle)]">
                  /
                </kbd>
              )}
            </div>
          </div>

          {/* Card 1: Reading Ledger Progress Ring */}
          <button
            onClick={() => switchAppTab('ledger')}
            className="w-full text-left rounded-2xl bg-[var(--clio-surface)] border border-[var(--clio-border)] hover:border-[#B91C3C]/45 p-4 transition-colors"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="font-sans text-xs font-semibold text-[var(--clio-gold)]">
                Reading Ledger
              </span>
              <span className="font-mono text-[11px] text-[var(--clio-crimson-bright)]">
                {ledgerStats.streakDays}d streak · {progressPct}%
              </span>
            </div>

            <div className="flex items-center gap-3.5">
              <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
                <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 92 92">
                  <circle
                    cx="46"
                    cy="46"
                    r={miniR}
                    fill="none"
                    stroke="var(--clio-border)"
                    strokeWidth="4.5"
                  />
                  <circle
                    cx="46"
                    cy="46"
                    r={miniR}
                    fill="none"
                    stroke="#B91C3C"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeDasharray={miniCirc}
                    strokeDashoffset={miniOffset}
                  />
                </svg>
                <img
                  src="/assets/laurel-seal-med.jpg"
                  alt=""
                  className="w-9 h-9 rounded-full object-cover"
                />
              </div>

              <div>
                <div className="text-2xl font-editorial font-semibold text-[var(--clio-fg)] leading-none">
                  {goalCompletedCount}{' '}
                  <span className="text-xs font-sans font-normal text-[var(--clio-muted)]">
                    / {dailyGoal} daily goal
                  </span>
                </div>
                <div className="font-mono text-[10.5px] text-[var(--clio-muted)] mt-1.5">
                  {ledger.length} total · {journalBreakdown.length} journals · {totalMinutesRead}m
                </div>
              </div>
            </div>
          </button>

          {/* Card 2: Clinical Pulse (Twitter "What's Happening" Equivalent) */}
          {trending.specialties.length > 0 && (
            <div className="rounded-2xl bg-[var(--clio-surface)] border border-[var(--clio-border)] overflow-hidden">
              <div className="px-4 pt-4 pb-2 flex items-center justify-between">
                <span className="font-editorial text-lg font-semibold text-[var(--clio-fg)]">
                  Clinical Pulse
                </span>
                <span className="font-mono text-[10px] text-[var(--clio-subtle)]">
                  {trending.totalPapers} OA trials
                </span>
              </div>

              <div className="divide-y divide-[var(--clio-border)]">
                {trending.specialties.slice(0, 5).map((item) => {
                  const isActive = topicFilter === item.specialty
                  return (
                    <button
                      key={item.specialty}
                      onClick={() => {
                        clioAudio.playClick()
                        onTopicChange(isActive ? 'All' : item.specialty)
                        if (activeTab !== 'feed') switchAppTab('feed')
                      }}
                      className={`w-full text-left px-4 py-2.5 hover:bg-[var(--clio-surface-hover)] transition-colors ${
                        isActive ? 'bg-[#B91C3C]/10' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono text-[10px] text-[var(--clio-muted)]">
                        <span>
                          {item.journalAbbrev} · {item.evidenceLevel}
                        </span>
                        <span className="text-[var(--clio-gold)]">{item.count} scrolls</span>
                      </div>
                      <div className="font-sans text-xs font-semibold text-[var(--clio-fg)] mt-0.5">
                        {item.specialty}
                      </div>
                      {item.headline && (
                        <p className="text-[11px] text-[var(--clio-muted)] line-clamp-1 mt-0.5">
                          {item.headline}
                        </p>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Card 3: Active Open-Access Journal Plugins */}
          <div className="rounded-2xl bg-[var(--clio-surface)] border border-[var(--clio-border)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-editorial text-lg font-semibold text-[var(--clio-fg)]">
                Open Archives
              </span>
              <button
                onClick={() => switchAppTab('plugins')}
                className="font-sans text-xs text-[var(--clio-gold)] hover:underline"
              >
                Manage
              </button>
            </div>

            <div className="space-y-1">
              {plugins.slice(0, 8).map((plugin) => {
                const filteredToThis = pluginFilter === plugin.id
                return (
                  <div
                    key={plugin.id}
                    className={`flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-xl transition-colors ${
                      filteredToThis
                        ? 'bg-[#B91C3C]/12 border border-[#B91C3C]/35'
                        : 'hover:bg-[var(--clio-surface-hover)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        clioAudio.playClick()
                        onPluginFilterChange(filteredToThis ? '' : plugin.id)
                        if (activeTab !== 'feed') switchAppTab('feed')
                      }}
                      className="min-w-0 flex-1 text-left flex items-center gap-2 pr-1"
                      title={`Filter stream to ${plugin.name}`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          plugin.enabled ? 'bg-[var(--clio-verdigris)]' : 'bg-[var(--clio-border)]'
                        }`}
                      />
                      <span
                        className={`text-xs truncate ${
                          plugin.enabled ? 'text-[var(--clio-fg)]' : 'text-[var(--clio-subtle)]'
                        }`}
                      >
                        {plugin.name}
                      </span>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      {plugin.liveCount !== undefined && plugin.liveCount > 0 && (
                        <span className="font-mono text-[10px] text-[var(--clio-subtle)]">
                          {plugin.liveCount}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          clioAudio.playClick()
                          onTogglePlugin(plugin.id)
                        }}
                        className={`w-7 h-4 rounded-full p-0.5 transition-colors ${
                          plugin.enabled ? 'bg-[#B91C3C]' : 'bg-[var(--clio-border)]'
                        }`}
                        aria-label={`Toggle ${plugin.name}`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-[#F4EFE6] transition-transform ${
                            plugin.enabled ? 'translate-x-3' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Subtle Keyboard Shortcut Legend */}
          <div className="px-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-[var(--clio-subtle)]">
            <span>j/k move</span>
            <span>·</span>
            <span>r read</span>
            <span>·</span>
            <span>b save</span>
            <span>·</span>
            <span>q queue</span>
            <span>·</span>
            <a
              href="https://europepmc.org"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 hover:text-[var(--clio-gold)]"
            >
              <span>OA APIs</span>
              <ExternalLink className="w-2.5 h-2.5" />
            </a>
          </div>
        </aside>
      </div>

      {/* Phones: floating island holding the menu and the read-aloud player */}
      <MobileIsland
        activeTab={activeTab}
        onSwitchTab={(tab) => switchAppTab(tab)}
        showNav={!readerPaper}
        paper={readAloud.activePaper}
        isPlaying={readAloud.isPlaying}
        progressPct={
          readAloud.segments.length > 0
            ? Math.round(((readAloud.currentIndex + 1) / readAloud.segments.length) * 100)
            : 0
        }
        onTogglePlay={readAloud.togglePlayPause}
        fullPlayer={
          <ReadAloudBar
            embedded
            paper={readAloud.activePaper}
            currentIndex={readAloud.currentIndex}
            totalSegments={readAloud.segments.length}
            isPlaying={readAloud.isPlaying}
            speed={readAloud.speed}
            voice={readAloud.voice}
            voices={readAloud.voices}
            onVoiceChange={readAloud.changeVoice}
            onTogglePlay={readAloud.togglePlayPause}
            onPrev={readAloud.prevSegment}
            onNext={readAloud.nextSegment}
            onSpeedChange={readAloud.changeSpeed}
            onOpenReader={(p) => setReaderPaper(p)}
            onClose={readAloud.stop}
          />
        }
      />

      {/* Larger screens: floating read-aloud player */}
      <ReadAloudBar
        paper={readAloud.activePaper}
        currentIndex={readAloud.currentIndex}
        totalSegments={readAloud.segments.length}
        isPlaying={readAloud.isPlaying}
        speed={readAloud.speed}
        voice={readAloud.voice}
        voices={readAloud.voices}
        onVoiceChange={readAloud.changeVoice}
        onTogglePlay={readAloud.togglePlayPause}
        onPrev={readAloud.prevSegment}
        onNext={readAloud.nextSegment}
        onSpeedChange={readAloud.changeSpeed}
        onOpenReader={(p) => setReaderPaper(p)}
        onClose={readAloud.stop}
      />

      {/* Full In-House Manuscript Reader */}
      <PaperReaderModal
        paper={readerPaper}
        isRead={readerPaper ? readPaperIds.has(readerPaper.id) : false}
        isQueued={readerPaper ? queuedPaperIds.has(readerPaper.id) : false}
        shelves={shelves}
        highlights={readerPaper ? highlights.filter((h) => h.paperId === readerPaper.id) : []}
        readingBookmark={
          readerPaper ? readingBookmarks.find((b) => b.paperId === readerPaper.id) || null : null
        }
        onAddHighlight={onAddHighlight}
        onRemoveHighlight={onRemoveHighlight}
        onSaveReadingSpot={onSaveReadingSpot}
        onRemoveReadingSpot={onRemoveReadingSpot}
        isSpeakingThisPaper={
          Boolean(readerPaper && readAloud.activePaper?.id === readerPaper.id && readAloud.isPlaying)
        }
        isSynthesizing={readAloud.isSynthesizing}
        activeSegment={readAloud.currentSegment}
        voice={readAloud.voice}
        voices={readAloud.voices}
        speed={readAloud.speed}
        onPlayManuscript={readAloud.playPaper}
        onVoiceChange={readAloud.changeVoice}
        onSpeedChange={readAloud.changeSpeed}
        onUpdateManuscriptSegments={readAloud.updateManuscriptSegments}
        onClose={() => setReaderPaper(null)}
        onToggleRead={onToggleRead}
        onToggleShelf={onToggleShelf}
        onToggleQueue={onToggleQueue}
        onSelectPaper={setReaderPaper}
      />
    </div>
  )
}
