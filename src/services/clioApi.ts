import {
  FeedTab,
  FullManuscript,
  HighlightColor,
  JournalPlugin,
  LedgerStats,
  LibraryShelf,
  MedicalPaper,
  PaperHighlight,
  ReadingBookmark,
  TrendingSummary,
} from '../types/paper'
import { localData } from './localData'

export interface FeedResponse {
  papers: MedicalPaper[]
  total: number
  hasMore: boolean
  nextOffset: number
}

export interface BootstrapResponse {
  plugins: JournalPlugin[]
  shelves: LibraryShelf[]
  ledgerData: LedgerStats
  queuedPaperIds: string[]
  highlights?: PaperHighlight[]
  readingBookmarks?: ReadingBookmark[]
  trending: TrendingSummary
  feed: FeedResponse
  initialPapers: MedicalPaper[]
  isSyncing: boolean
  lastSyncedAt: string | null
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
  }

  let res: Response
  try {
    res = await fetch(path, { ...init, headers })
  } catch (networkErr) {
    // In local development only: fall back to the API directly if the Vite proxy is missing
    if (!import.meta.env.DEV || !path.startsWith('/api/')) throw networkErr
    res = await fetch(`http://127.0.0.1:8787${path}`, { ...init, headers })
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw new Error(errBody.error || `HTTP ${res.status}`)
  }
  return (await res.json()) as T
}

let lastPlugins: JournalPlugin[] = []
const withLocalPrefs = (plugins: JournalPlugin[]): JournalPlugin[] => {
  lastPlugins = plugins
  const disabled = new Set(localData.disabledPlugins())
  return plugins.map((p) => (disabled.has(p.id) ? { ...p, enabled: false } : p))
}

export const clioApi = {
  async bootstrap(): Promise<BootstrapResponse> {
    const data = await apiRequest<BootstrapResponse>('/api/bootstrap')
    const mine = localData.snapshot()
    return {
      ...data,
      plugins: withLocalPrefs(data.plugins),
      shelves: mine.shelves,
      ledgerData: mine.ledgerData,
      queuedPaperIds: mine.queuedPaperIds,
      highlights: mine.highlights,
      readingBookmarks: mine.readingBookmarks,
    }
  },

  fetchFeed(params: {
    tab?: FeedTab
    specialty?: string
    evidence?: string
    pluginId?: string
    journal?: string
    q?: string
    offset?: number
    limit?: number
  }): Promise<FeedResponse> {
    const tab = params.tab || 'for-you'
    const body: Record<string, unknown> = {
      tab,
      specialty: params.specialty || 'All',
      evidence: params.evidence || 'All',
      pluginId: params.pluginId || '',
      journal: params.journal || '',
      q: params.q || '',
      offset: params.offset ?? 0,
      limit: params.limit ?? 15,
    }
    // The visitor's own reading data shapes their feed, but is only sent with the request, never stored
    const disabled = localData.disabledPlugins()
    if (disabled.length) body.disabled = disabled
    if (tab === 'unread') body.exclude = localData.readIds()
    if (tab === 'queue') body.only = localData.queueIds()
    if (tab === 'for-you') {
      const affinity = localData.specialtyAffinity()
      if (Object.keys(affinity).length) body.affinity = affinity
    }
    const personal = body.disabled || body.exclude || body.only || body.affinity
    if (!personal) {
      // Plain requests use GET so the host's CDN can cache them for everyone
      const qs = new URLSearchParams()
      for (const [k, v] of Object.entries(body)) if (v !== '' && v !== 'All') qs.set(k, String(v))
      return apiRequest<FeedResponse>(`/api/feed?${qs.toString()}`)
    }
    return apiRequest<FeedResponse>('/api/feed', { method: 'POST', body: JSON.stringify(body) })
  },

  fetchPaperDetail(paperId: string): Promise<{ paper: MedicalPaper; related: MedicalPaper[] }> {
    return apiRequest(`/api/papers/${encodeURIComponent(paperId)}`)
  },

  async fetchPaperManuscript(
    paperId: string,
  ): Promise<{
    paper: MedicalPaper
    manuscript: FullManuscript
    highlights?: PaperHighlight[]
    readingBookmark?: ReadingBookmark | null
  }> {
    const res = await apiRequest<{ paper: MedicalPaper; manuscript: FullManuscript }>(
      `/api/papers/${encodeURIComponent(paperId)}/manuscript`,
    )
    return {
      ...res,
      highlights: localData.highlightsFor(paperId),
      readingBookmark: localData.bookmarkFor(paperId),
    }
  },

  async fetchHighlights(paperId?: string): Promise<{ highlights: PaperHighlight[] }> {
    return { highlights: localData.highlightsFor(paperId) }
  },

  async createHighlight(payload: {
    paperId: string
    paperTitle: string
    journal: string
    sectionId: string
    sectionHeading: string
    quote: string
    color: HighlightColor
  }): Promise<{
    createdId: string
    highlights: PaperHighlight[]
    allHighlights: PaperHighlight[]
  }> {
    return localData.createHighlight(payload)
  },

  async deleteHighlight(
    highlightId: string,
    paperId?: string,
  ): Promise<{ highlights: PaperHighlight[]; allHighlights: PaperHighlight[] }> {
    return localData.deleteHighlight(highlightId, paperId)
  },

  async saveReadingBookmark(
    paperId: string,
    payload: {
      paperTitle: string
      journal: string
      sectionId: string
      sectionHeading: string
      scrollPct: number
    },
  ): Promise<{ readingBookmarks: ReadingBookmark[] }> {
    return localData.saveBookmark(paperId, payload)
  },

  async deleteReadingBookmark(paperId: string): Promise<{ readingBookmarks: ReadingBookmark[] }> {
    return localData.deleteBookmark(paperId)
  },

  async syncJournals(opts?: {
    pluginIds?: string[]
    topic?: string
    force?: boolean
  }): Promise<{
    syncedCount: number
    newCount: number
    lastSyncedAt: string
    plugins: JournalPlugin[]
    trending: TrendingSummary
  }> {
    const res = await apiRequest<{
      syncedCount: number
      newCount: number
      lastSyncedAt: string
      plugins: JournalPlugin[]
      trending: TrendingSummary
    }>('/api/sync', {
      method: 'POST',
      body: JSON.stringify(opts || {}),
    })
    return { ...res, plugins: withLocalPrefs(res.plugins) }
  },

  async togglePlugin(pluginId: string, enabled?: boolean): Promise<{ plugins: JournalPlugin[] }> {
    localData.togglePlugin(pluginId, enabled)
    return { plugins: withLocalPrefs(lastPlugins) }
  },

  async addCustomPlugin(payload: {
    name: string
    issn?: string
    query?: string
    category?: string
    description?: string
  }): Promise<{ plugins: JournalPlugin[]; addedId: string }> {
    const res = await apiRequest<{ plugins: JournalPlugin[]; addedId: string }>('/api/plugins/custom', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return { ...res, plugins: withLocalPrefs(res.plugins) }
  },

  async deleteCustomPlugin(pluginId: string): Promise<{ plugins: JournalPlugin[] }> {
    const res = await apiRequest<{ plugins: JournalPlugin[] }>(`/api/plugins/${encodeURIComponent(pluginId)}`, {
      method: 'DELETE',
    })
    return { plugins: withLocalPrefs(res.plugins) }
  },

  async toggleRead(paper: MedicalPaper): Promise<{ read: boolean; ledgerData: LedgerStats }> {
    return localData.toggleRead(paper)
  },

  async toggleQueue(paperId: string): Promise<{ queued: boolean; queuedPaperIds: string[] }> {
    return localData.toggleQueue(paperId)
  },

  async createShelf(name: string): Promise<{ shelves: LibraryShelf[]; createdId: string }> {
    return localData.createShelf(name)
  },

  async deleteShelf(shelfId: string): Promise<{ shelves: LibraryShelf[] }> {
    return localData.deleteShelf(shelfId)
  },

  async toggleShelfPaper(
    shelfId: string,
    paperId: string,
  ): Promise<{ shelves: LibraryShelf[]; saved: boolean }> {
    return localData.toggleShelfPaper(shelfId, paperId)
  },

  async updateDailyGoal(dailyGoal: number): Promise<LedgerStats> {
    return localData.setDailyGoal(dailyGoal)
  },
}
