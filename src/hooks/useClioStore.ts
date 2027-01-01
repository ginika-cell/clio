import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CURATED_PAPERS, DEFAULT_PLUGINS } from '../data/curatedPapers'
import { clioApi } from '../services/clioApi'
import { localData } from '../services/localData'
import { track } from '../utils/analytics'
import {
  FeedTab,
  HighlightColor,
  JournalPlugin,
  LedgerStats,
  LibraryShelf,
  MedicalPaper,
  PaperHighlight,
  PluginId,
  ReadEntry,
  ReadingBookmark,
  TrendingSummary,
} from '../types/paper'

function formatTimeLabel(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

const EVIDENCE_GROUPS: Record<string, string[]> = {
  'RCT / Trial': ['Double-Blind RCT', 'Phase III Trial'],
  'Meta-Analysis': ['Meta-Analysis', 'Systematic Review'],
  Cohort: ['Prospective Cohort'],
  Preprint: ['Preprint'],
}

// Offline mirror of the server's feed filter, so search and journal filters still work without the API
function filterPapersLocally(
  papers: MedicalPaper[],
  opts: { specialty: string; evidence: string; pluginId: string; journal: string; q: string },
): MedicalPaper[] {
  const tokens = opts.q
    .toLowerCase()
    .replace(/["'*^():]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2)
  const spec = opts.specialty.toLowerCase()
  const evidenceSet = EVIDENCE_GROUPS[opts.evidence]

  return papers
    .filter((p) => {
      if (opts.pluginId && p.pluginId !== opts.pluginId) return false
      if (opts.journal && p.journal.toLowerCase() !== opts.journal.toLowerCase()) return false
      if (evidenceSet && !evidenceSet.includes(p.evidenceLevel)) return false
      if (opts.specialty && opts.specialty !== 'All') {
        const hit =
          p.specialty.toLowerCase() === spec ||
          p.title.toLowerCase().includes(spec) ||
          (p.abstract || '').toLowerCase().includes(spec)
        if (!hit) return false
      }
      if (tokens.length) {
        const haystack = [
          p.title,
          p.abstract,
          p.tldr,
          p.journal,
          p.journalAbbrev,
          p.specialty,
          p.doi,
          ...(p.authors || []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!tokens.every((t) => haystack.includes(t))) return false
      }
      return true
    })
    .sort((a, b) => (b.publishedDate || '').localeCompare(a.publishedDate || ''))
}

export function useClioStore() {
  const [plugins, setPlugins] = useState<JournalPlugin[]>(() =>
    DEFAULT_PLUGINS.map((p) => ({ ...p, isCore: true })),
  )
  // The visitor's own data, saved in this browser only
  const [initialLocal] = useState(() => localData.snapshot())
  const [shelves, setShelves] = useState<LibraryShelf[]>(initialLocal.shelves)
  const [ledgerStats, setLedgerStats] = useState<LedgerStats>(initialLocal.ledgerData)
  const [queuedIdsList, setQueuedIdsList] = useState<string[]>(initialLocal.queuedPaperIds)
  const [allHighlights, setAllHighlights] = useState<PaperHighlight[]>(initialLocal.highlights)
  const [readingBookmarks, setReadingBookmarks] = useState<ReadingBookmark[]>(initialLocal.readingBookmarks)
  const [trending, setTrending] = useState<TrendingSummary>({
    totalPapers: CURATED_PAPERS.length,
    specialties: [],
    topJournals: [],
  })

  // Master cache of known hydrated papers (used by LandingPage preview, shelves, & instant lookup)
  const [paperDirectory, setPaperDirectory] = useState<Map<string, MedicalPaper>>(() => {
    const map = new Map<string, MedicalPaper>()
    CURATED_PAPERS.forEach((p) => map.set(p.id, p))
    return map
  })

  // Active paginated timeline state
  const [feedTab, setFeedTab] = useState<FeedTab>('for-you')
  const [topicFilter, setTopicFilter] = useState<string>('All')
  const [evidenceFilter, setEvidenceFilter] = useState<string>('All')
  const [pluginFilter, setPluginFilter] = useState<string>('')
  const [journalFilter, setJournalFilter] = useState<string>('')
  const [searchQuery, setSearchQuery] = useState<string>('')

  const [feedPapers, setFeedPapers] = useState<MedicalPaper[]>(CURATED_PAPERS)
  const [feedTotal, setFeedTotal] = useState<number>(CURATED_PAPERS.length)
  const [hasMore, setHasMore] = useState<boolean>(false)
  const [nextOffset, setNextOffset] = useState<number>(CURATED_PAPERS.length)
  const [isLoadingFeed, setIsLoadingFeed] = useState<boolean>(false)
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false)

  const [isSyncing, setIsSyncing] = useState<boolean>(false)
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)
  const [pendingNewCount, setPendingNewCount] = useState<number>(0)
  const [backendOnline, setBackendOnline] = useState<boolean>(false)

  const mergeIntoDirectory = useCallback((items: MedicalPaper[]) => {
    if (!items.length) return
    setPaperDirectory((prev) => {
      const next = new Map(prev)
      items.forEach((p) => next.set(p.id, p))
      return next
    })
  }, [])

  // Initial bootstrap from SQLite backend
  useEffect(() => {
    let cancelled = false
    clioApi
      .bootstrap()
      .then((data) => {
        if (cancelled) return
        setBackendOnline(true)
        setPlugins(data.plugins)
        setShelves(data.shelves)
        setLedgerStats(data.ledgerData)
        setQueuedIdsList(data.queuedPaperIds || [])
        setAllHighlights(data.highlights || [])
        setReadingBookmarks(data.readingBookmarks || [])
        setTrending(data.trending)
        setLastSyncedAt(formatTimeLabel(data.lastSyncedAt))
        mergeIntoDirectory([...(data.initialPapers || []), ...(data.feed?.papers || [])])
        if (data.feed?.papers?.length) {
          setFeedPapers(data.feed.papers)
          setFeedTotal(data.feed.total)
          setHasMore(data.feed.hasMore)
          setNextOffset(data.feed.nextOffset)
        }
      })
      .catch(() => {
        // Offline fallback gracefully retains curated papers
      })
    return () => {
      cancelled = true
    }
  }, [mergeIntoDirectory])

  const queryVersionRef = useRef(0)
  const paperDirectoryRef = useRef(paperDirectory)
  paperDirectoryRef.current = paperDirectory

  const refreshFeed = useCallback(
    async (opts?: {
      tab?: FeedTab
      specialty?: string
      evidence?: string
      pluginId?: string
      journal?: string
      q?: string
    }) => {
      const tab = opts?.tab ?? feedTab
      const specialty = opts?.specialty ?? topicFilter
      const evidence = opts?.evidence ?? evidenceFilter
      const pluginId = opts?.pluginId ?? pluginFilter
      const journal = opts?.journal ?? journalFilter
      const q = opts?.q ?? searchQuery

      const reqId = ++queryVersionRef.current
      setIsLoadingFeed(true)
      try {
        const res = await clioApi.fetchFeed({
          tab,
          specialty,
          evidence,
          pluginId,
          journal,
          q,
          offset: 0,
          limit: 16,
        })
        if (reqId !== queryVersionRef.current) return
        setBackendOnline(true)
        setFeedPapers(res.papers)
        setFeedTotal(res.total)
        setHasMore(res.hasMore)
        setNextOffset(res.nextOffset)
        setPendingNewCount(0)
        mergeIntoDirectory(res.papers)
      } catch {
        // Backend unreachable: filter the papers we already hold locally
        if (reqId !== queryVersionRef.current) return
        const local = filterPapersLocally(Array.from(paperDirectoryRef.current.values()), {
          specialty,
          evidence,
          pluginId,
          journal,
          q,
        })
        setFeedPapers(local)
        setFeedTotal(local.length)
        setHasMore(false)
        setNextOffset(local.length)
      } finally {
        if (reqId === queryVersionRef.current) {
          setIsLoadingFeed(false)
        }
      }
    },
    [feedTab, topicFilter, evidenceFilter, pluginFilter, journalFilter, searchQuery, mergeIntoDirectory],
  )

  // Re-query SQLite FTS5 & Ranked Feed whenever filters or active plugins change (debounced slightly for typing)
  const enabledKey = useMemo(
    () => plugins.filter((p) => p.enabled).map((p) => p.id).join(','),
    [plugins],
  )

  // Offline: apply search / journal / topic filters to the papers already loaded
  useEffect(() => {
    if (backendOnline) return
    const local = filterPapersLocally(Array.from(paperDirectory.values()), {
      specialty: topicFilter,
      evidence: evidenceFilter,
      pluginId: pluginFilter,
      journal: journalFilter,
      q: searchQuery,
    })
    setFeedPapers(local)
    setFeedTotal(local.length)
    setHasMore(false)
    setNextOffset(local.length)
  }, [backendOnline, paperDirectory, topicFilter, evidenceFilter, pluginFilter, journalFilter, searchQuery])

  useEffect(() => {
    if (!backendOnline) return
    const delay = searchQuery ? 140 : 0
    const timer = setTimeout(() => {
      refreshFeed()
    }, delay)
    return () => clearTimeout(timer)
  }, [backendOnline, feedTab, topicFilter, evidenceFilter, pluginFilter, journalFilter, searchQuery, enabledKey, refreshFeed])

  const loadMoreFeed = useCallback(async () => {
    if (!backendOnline || !hasMore || isLoadingMore || isLoadingFeed) return
    setIsLoadingMore(true)
    try {
      const res = await clioApi.fetchFeed({
        tab: feedTab,
        specialty: topicFilter,
        evidence: evidenceFilter,
        pluginId: pluginFilter,
        journal: journalFilter,
        q: searchQuery,
        offset: nextOffset,
        limit: 16,
      })
      setFeedPapers((prev) => {
        const seen = new Set(prev.map((p) => p.id))
        const appended = res.papers.filter((p) => !seen.has(p.id))
        return [...prev, ...appended]
      })
      setFeedTotal(res.total)
      setHasMore(res.hasMore)
      setNextOffset(res.nextOffset)
      mergeIntoDirectory(res.papers)
    } finally {
      setIsLoadingMore(false)
    }
  }, [
    backendOnline,
    hasMore,
    isLoadingMore,
    isLoadingFeed,
    feedTab,
    topicFilter,
    evidenceFilter,
    pluginFilter,
    journalFilter,
    searchQuery,
    nextOffset,
    mergeIntoDirectory,
  ])

  const syncLiveJournals = useCallback(
    async (topic?: string) => {
      setIsSyncing(true)
      try {
        const res = await clioApi.syncJournals({
          topic: topic && topic !== 'All' ? topic : undefined,
          force: true,
        })
        setBackendOnline(true)
        setPlugins(res.plugins)
        setTrending(res.trending)
        setLastSyncedAt(formatTimeLabel(res.lastSyncedAt))
        if (topic && topic !== 'All') {
          await refreshFeed({ q: topic })
        } else if (res.newCount > 0) {
          setPendingNewCount((c) => c + res.newCount)
        } else {
          await refreshFeed()
        }
      } finally {
        setIsSyncing(false)
      }
    },
    [refreshFeed],
  )

  const applyPendingNewPapers = useCallback(() => {
    setPendingNewCount(0)
    refreshFeed()
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [refreshFeed])

  const togglePlugin = useCallback((id: PluginId) => {
    setPlugins((prev) => prev.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p)))
    clioApi
      .togglePlugin(id)
      .then((res) => setPlugins(res.plugins))
      .catch(() => {})
  }, [])

  const addCustomPlugin = useCallback(
    async (payload: { name: string; issn?: string; query?: string; category?: string }) => {
      setIsSyncing(true)
      try {
        const res = await clioApi.addCustomPlugin(payload)
        setPlugins(res.plugins)
        await refreshFeed()
        return res.addedId
      } finally {
        setIsSyncing(false)
      }
    },
    [refreshFeed],
  )

  const deleteCustomPlugin = useCallback(
    async (pluginId: string) => {
      const res = await clioApi.deleteCustomPlugin(pluginId)
      setPlugins(res.plugins)
      if (pluginFilter === pluginId) setPluginFilter('')
    },
    [pluginFilter],
  )

  const ledger = ledgerStats.entries
  const dailyGoal = ledgerStats.dailyGoal
  const readPaperIds = useMemo(() => new Set(ledger.map((e) => e.paperId)), [ledger])

  const toggleReadPaper = useCallback(
    (paper: MedicalPaper) => {
      // Optimistic instant UI stamp
      setLedgerStats((prev) => {
        const exists = prev.entries.some((e) => e.paperId === paper.id)
        const nextEntries = exists
          ? prev.entries.filter((e) => e.paperId !== paper.id)
          : [
              {
                paperId: paper.id,
                journal: paper.journal,
                specialty: paper.specialty,
                readAt: new Date().toISOString(),
                readMinutes: paper.readMinutes,
                title: paper.title,
              },
              ...prev.entries,
            ]
        return {
          ...prev,
          entries: nextEntries,
          todayCount: Math.max(0, prev.todayCount + (exists ? -1 : 1)),
          totalMinutes: nextEntries.reduce((acc, item) => acc + item.readMinutes, 0),
        }
      })

      clioApi
        .toggleRead(paper)
        .then((res) => {
          setLedgerStats(res.ledgerData)
          if (feedTab === 'unread' || feedTab === 'for-you') {
            // Keep card visible until next refresh unless on unread tab
          }
        })
        .catch(() => {})
    },
    [feedTab],
  )

  const setDailyGoal = useCallback((goal: number) => {
    setLedgerStats((prev) => ({ ...prev, dailyGoal: goal }))
    clioApi
      .updateDailyGoal(goal)
      .then((stats) => setLedgerStats(stats))
      .catch(() => {})
  }, [])

  const queuedPaperIds = useMemo(() => new Set(queuedIdsList), [queuedIdsList])

  const toggleQueuePaper = useCallback((paper: MedicalPaper) => {
    mergeIntoDirectory([paper])
    setQueuedIdsList((prev) =>
      prev.includes(paper.id) ? prev.filter((id) => id !== paper.id) : [paper.id, ...prev],
    )
    clioApi
      .toggleQueue(paper.id)
      .then((res) => setQueuedIdsList(res.queuedPaperIds))
      .catch(() => {})
  }, [mergeIntoDirectory])

  const savedPaperIds = useMemo(() => {
    const set = new Set<string>()
    shelves.forEach((s) => s.paperIds.forEach((id) => set.add(id)))
    return set
  }, [shelves])

  // Analytics: report when something is added (read, queued, saved, highlighted).
  // Watching the totals catches every button and shortcut that does it, and skips the first load.
  const prevCounts = useRef<Record<string, number> | null>(null)
  useEffect(() => {
    const now = {
      mark_read: ledgerStats.entries.length,
      add_to_queue: queuedIdsList.length,
      save_paper: savedPaperIds.size,
      create_highlight: allHighlights.length,
    }
    const prev = prevCounts.current
    prevCounts.current = now
    if (!prev) return
    for (const [event, n] of Object.entries(now)) {
      if (n > (prev[event] ?? n)) track(event)
    }
  }, [ledgerStats.entries.length, queuedIdsList.length, savedPaperIds.size, allHighlights.length])

  // Analytics: searches, once the visitor stops typing
  useEffect(() => {
    const q = searchQuery.trim()
    if (q.length < 3) return
    const t = window.setTimeout(() => track('search', { search_term: q.slice(0, 100) }), 1500)
    return () => window.clearTimeout(t)
  }, [searchQuery])

  const toggleSaveToShelf = useCallback((paperId: string, shelfId = 'saved') => {
    setShelves((prev) =>
      prev.map((s) => {
        if (s.id !== shelfId) return s
        const has = s.paperIds.includes(paperId)
        return {
          ...s,
          paperIds: has ? s.paperIds.filter((id) => id !== paperId) : [paperId, ...s.paperIds],
        }
      }),
    )
    clioApi
      .toggleShelfPaper(shelfId, paperId)
      .then((res) => setShelves(res.shelves))
      .catch(() => {})
  }, [])

  const createShelf = useCallback((name: string) => {
    const trimmed = name.trim()
    if (!trimmed) return
    clioApi
      .createShelf(trimmed)
      .then((res) => setShelves(res.shelves))
      .catch(() => {
        const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
        setShelves((prev) => [
          ...prev,
          {
            id: `shelf-${Date.now()}`,
            name: trimmed,
            roman: romans[prev.length] || `${prev.length + 1}`,
            paperIds: [],
          },
        ])
      })
  }, [])

  const deleteShelf = useCallback((shelfId: string) => {
    if (shelfId === 'saved') return
    setShelves((prev) => prev.filter((s) => s.id !== shelfId))
    clioApi
      .deleteShelf(shelfId)
      .then((res) => setShelves(res.shelves))
      .catch(() => {})
  }, [])

  const addHighlight = useCallback(
    async (payload: {
      paperId: string
      paperTitle: string
      journal: string
      sectionId: string
      sectionHeading: string
      quote: string
      color: HighlightColor
    }) => {
      const optimistic: PaperHighlight = {
        id: `hl-temp-${Date.now()}`,
        ...payload,
        createdAt: new Date().toISOString(),
      }
      setAllHighlights((prev) => [optimistic, ...prev])
      try {
        const res = await clioApi.createHighlight(payload)
        if (res.allHighlights) setAllHighlights(res.allHighlights)
      } catch {
        // Retain optimistic highlight locally if offline
      }
    },
    [],
  )

  const removeHighlight = useCallback(async (highlightId: string, paperId?: string) => {
    setAllHighlights((prev) => prev.filter((h) => h.id !== highlightId))
    try {
      const res = await clioApi.deleteHighlight(highlightId, paperId)
      if (res.allHighlights) setAllHighlights(res.allHighlights)
    } catch {
      // Ignore offline error
    }
  }, [])

  const saveReadingSpot = useCallback(
    async (
      paperId: string,
      payload: {
        paperTitle: string
        journal: string
        sectionId: string
        sectionHeading: string
        scrollPct: number
      },
    ) => {
      const optimistic: ReadingBookmark = {
        paperId,
        ...payload,
        updatedAt: new Date().toISOString(),
      }
      setReadingBookmarks((prev) => [
        optimistic,
        ...prev.filter((b) => b.paperId !== paperId),
      ])
      try {
        const res = await clioApi.saveReadingBookmark(paperId, payload)
        setReadingBookmarks(res.readingBookmarks)
      } catch {
        // Ignore offline error
      }
    },
    [],
  )

  const removeReadingSpot = useCallback(async (paperId: string) => {
    setReadingBookmarks((prev) => prev.filter((b) => b.paperId !== paperId))
    try {
      const res = await clioApi.deleteReadingBookmark(paperId)
      setReadingBookmarks(res.readingBookmarks)
    } catch {
      // Ignore offline error
    }
  }, [])

  const corePlugins = useMemo(() => {
    const cores = plugins.filter((p) => p.isCore)
    return cores.length > 0 ? cores : plugins.slice(0, 6)
  }, [plugins])

  const allPapers = useMemo(() => {
    const list = Array.from(paperDirectory.values())
    return list.length > 0 ? list : CURATED_PAPERS
  }, [paperDirectory])

  return {
    plugins,
    corePlugins,
    togglePlugin,
    addCustomPlugin,
    deleteCustomPlugin,
    allPapers,
    feedPapers,
    feedTotal,
    hasMore,
    isLoadingFeed,
    isLoadingMore,
    loadMoreFeed,
    refreshFeed,
    feedTab,
    setFeedTab,
    topicFilter,
    setTopicFilter,
    evidenceFilter,
    setEvidenceFilter,
    pluginFilter,
    setPluginFilter,
    journalFilter,
    setJournalFilter,
    searchQuery,
    setSearchQuery,
    isSyncing,
    lastSyncedAt,
    pendingNewCount,
    applyPendingNewPapers,
    syncLiveJournals,
    shelves,
    savedPaperIds,
    toggleSaveToShelf,
    createShelf,
    deleteShelf,
    allHighlights,
    addHighlight,
    removeHighlight,
    readingBookmarks,
    saveReadingSpot,
    removeReadingSpot,
    queuedPaperIds,
    toggleQueuePaper,
    ledger,
    ledgerStats,
    readPaperIds,
    toggleReadPaper,
    dailyGoal,
    setDailyGoal,
    trending,
    backendOnline,
  }
}
