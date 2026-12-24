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
    // Only a network failure falls back to the API directly (e.g. no Vite proxy in preview).
    // A real HTTP error such as 404 is an answer, not a reason to retry elsewhere.
    if (!path.startsWith('/api/')) throw networkErr
    res = await fetch(`http://127.0.0.1:8787${path}`, { ...init, headers })
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw new Error(errBody.error || `HTTP ${res.status}`)
  }
  return (await res.json()) as T
}

export const clioApi = {
  bootstrap(): Promise<BootstrapResponse> {
    return apiRequest<BootstrapResponse>('/api/bootstrap')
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
    const qs = new URLSearchParams()
    if (params.tab) qs.set('tab', params.tab)
    if (params.specialty) qs.set('specialty', params.specialty)
    if (params.evidence) qs.set('evidence', params.evidence)
    if (params.pluginId) qs.set('pluginId', params.pluginId)
    if (params.journal) qs.set('journal', params.journal)
    if (params.q) qs.set('q', params.q)
    qs.set('offset', String(params.offset ?? 0))
    qs.set('limit', String(params.limit ?? 15))
    return apiRequest<FeedResponse>(`/api/feed?${qs.toString()}`)
  },

  fetchPaperDetail(paperId: string): Promise<{ paper: MedicalPaper; related: MedicalPaper[] }> {
    return apiRequest(`/api/papers/${encodeURIComponent(paperId)}`)
  },

  fetchPaperManuscript(
    paperId: string,
  ): Promise<{
    paper: MedicalPaper
    manuscript: FullManuscript
    highlights?: PaperHighlight[]
    readingBookmark?: ReadingBookmark | null
  }> {
    return apiRequest(`/api/papers/${encodeURIComponent(paperId)}/manuscript`)
  },

  fetchHighlights(paperId?: string): Promise<{ highlights: PaperHighlight[] }> {
    const qs = paperId ? `?paperId=${encodeURIComponent(paperId)}` : ''
    return apiRequest(`/api/highlights${qs}`)
  },

  createHighlight(payload: {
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
    return apiRequest('/api/highlights', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  deleteHighlight(
    highlightId: string,
    paperId?: string,
  ): Promise<{ highlights: PaperHighlight[]; allHighlights: PaperHighlight[] }> {
    const qs = paperId ? `?paperId=${encodeURIComponent(paperId)}` : ''
    return apiRequest(`/api/highlights/${encodeURIComponent(highlightId)}${qs}`, {
      method: 'DELETE',
    })
  },

  saveReadingBookmark(
    paperId: string,
    payload: {
      paperTitle: string
      journal: string
      sectionId: string
      sectionHeading: string
      scrollPct: number
    },
  ): Promise<{ readingBookmarks: ReadingBookmark[] }> {
    return apiRequest(`/api/papers/${encodeURIComponent(paperId)}/bookmark`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  deleteReadingBookmark(paperId: string): Promise<{ readingBookmarks: ReadingBookmark[] }> {
    return apiRequest(`/api/papers/${encodeURIComponent(paperId)}/bookmark`, {
      method: 'DELETE',
    })
  },


  syncJournals(opts?: {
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
    return apiRequest('/api/sync', {
      method: 'POST',
      body: JSON.stringify(opts || {}),
    })
  },

  togglePlugin(pluginId: string, enabled?: boolean): Promise<{ plugins: JournalPlugin[] }> {
    return apiRequest(`/api/plugins/${encodeURIComponent(pluginId)}`, {
      method: 'PATCH',
      body: JSON.stringify(typeof enabled === 'boolean' ? { enabled } : {}),
    })
  },

  addCustomPlugin(payload: {
    name: string
    issn?: string
    query?: string
    category?: string
    description?: string
  }): Promise<{ plugins: JournalPlugin[]; addedId: string }> {
    return apiRequest('/api/plugins/custom', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  deleteCustomPlugin(pluginId: string): Promise<{ plugins: JournalPlugin[] }> {
    return apiRequest(`/api/plugins/${encodeURIComponent(pluginId)}`, {
      method: 'DELETE',
    })
  },

  toggleRead(paper: MedicalPaper): Promise<{ read: boolean; ledgerData: LedgerStats }> {
    return apiRequest(`/api/papers/${encodeURIComponent(paper.id)}/read`, {
      method: 'POST',
      body: JSON.stringify({
        journal: paper.journal,
        specialty: paper.specialty,
        readMinutes: paper.readMinutes,
        title: paper.title,
      }),
    })
  },

  toggleQueue(paperId: string): Promise<{ queued: boolean; queuedPaperIds: string[] }> {
    return apiRequest(`/api/papers/${encodeURIComponent(paperId)}/queue`, {
      method: 'POST',
    })
  },

  createShelf(name: string): Promise<{ shelves: LibraryShelf[]; createdId: string }> {
    return apiRequest('/api/shelves', {
      method: 'POST',
      body: JSON.stringify({ name }),
    })
  },

  deleteShelf(shelfId: string): Promise<{ shelves: LibraryShelf[] }> {
    return apiRequest(`/api/shelves/${encodeURIComponent(shelfId)}`, {
      method: 'DELETE',
    })
  },

  toggleShelfPaper(
    shelfId: string,
    paperId: string,
  ): Promise<{ shelves: LibraryShelf[]; saved: boolean }> {
    return apiRequest(`/api/shelves/${encodeURIComponent(shelfId)}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ paperId }),
    })
  },

  updateDailyGoal(dailyGoal: number): Promise<LedgerStats> {
    return apiRequest('/api/ledger/goal', {
      method: 'PATCH',
      body: JSON.stringify({ dailyGoal }),
    })
  },
}
