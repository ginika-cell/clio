// Each visitor's personal data lives only in their own browser (localStorage):
// reading log, queue, shelves, highlights, reading positions and journal preferences.
// Nothing personal is ever sent to or stored on the server.
import {
  HighlightColor,
  LedgerStats,
  LibraryShelf,
  MedicalPaper,
  PaperHighlight,
  ReadEntry,
  ReadingBookmark,
} from '../types/paper'

const STORAGE_KEY = 'clio_user_v1'
const MAX_LEDGER = 5000
const MAX_HIGHLIGHTS = 2000
const MAX_BOOKMARKS = 500
const MAX_SHELVES = 50

interface UserData {
  ledger: ReadEntry[]
  dailyGoal: number
  queue: string[]
  shelves: LibraryShelf[]
  highlights: PaperHighlight[]
  bookmarks: ReadingBookmark[]
  disabledPlugins: string[]
}

const DEFAULT_SHELVES: LibraryShelf[] = [{ id: 'saved', name: 'Saved Scrolls', roman: 'I', paperIds: [] }]

function emptyData(): UserData {
  return {
    ledger: [],
    dailyGoal: 5,
    queue: [],
    shelves: DEFAULT_SHELVES.map((s) => ({ ...s, paperIds: [] })),
    highlights: [],
    bookmarks: [],
    disabledPlugins: [],
  }
}

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])
const strs = (v: unknown): string[] => arr<unknown>(v).filter((x): x is string => typeof x === 'string')

function load(): UserData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyData()
    const p = JSON.parse(raw) as Partial<UserData>
    const shelves = arr<LibraryShelf>(p.shelves).filter((s) => s && typeof s.id === 'string')
    return {
      ledger: arr<ReadEntry>(p.ledger).filter((e) => e && typeof e.paperId === 'string'),
      dailyGoal: Math.max(1, Math.min(50, Number(p.dailyGoal) || 5)),
      queue: strs(p.queue),
      shelves: shelves.some((s) => s.id === 'saved')
        ? shelves.map((s) => ({ ...s, paperIds: strs(s.paperIds) }))
        : [...DEFAULT_SHELVES.map((s) => ({ ...s, paperIds: [] })), ...shelves],
      highlights: arr<PaperHighlight>(p.highlights).filter((h) => h && typeof h.id === 'string'),
      bookmarks: arr<ReadingBookmark>(p.bookmarks).filter((b) => b && typeof b.paperId === 'string'),
      disabledPlugins: strs(p.disabledPlugins),
    }
  } catch {
    return emptyData()
  }
}

function save(data: UserData) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    // Storage full or blocked (private mode): keep working in memory for this visit
  }
}

function update<T>(fn: (d: UserData) => T): T {
  const data = load()
  const result = fn(data)
  save(data)
  return result
}

const ROMANS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV']

function ledgerStats(data: UserData): LedgerStats {
  const entries = [...data.ledger].sort((a, b) => (b.readAt || '').localeCompare(a.readAt || ''))
  const dayKey = (d: Date) => d.toISOString().slice(0, 10)
  const byDay = new Map<string, number>()
  for (const e of entries) {
    const day = (e.readAt || '').slice(0, 10)
    if (day) byDay.set(day, (byDay.get(day) || 0) + 1)
  }
  const todayKey = dayKey(new Date())
  let streakDays = 0
  const cursor = new Date()
  if (!byDay.has(todayKey)) cursor.setUTCDate(cursor.getUTCDate() - 1)
  for (let i = 0; i < 365 && byDay.has(dayKey(cursor)); i++) {
    streakDays++
    cursor.setUTCDate(cursor.getUTCDate() - 1)
  }
  const activity14d = []
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400 * 1000)
    activity14d.push({
      date: dayKey(d),
      label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      count: byDay.get(dayKey(d)) || 0,
    })
  }
  return {
    entries,
    dailyGoal: data.dailyGoal,
    todayCount: byDay.get(todayKey) || 0,
    streakDays: Math.max(streakDays, entries.length > 0 ? 1 : 0),
    totalMinutes: entries.reduce((sum, e) => sum + (Number(e.readMinutes) || 0), 0),
    activity14d,
  }
}

const sortedHighlights = (list: PaperHighlight[]) =>
  [...list].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
const sortedBookmarks = (list: ReadingBookmark[]) =>
  [...list].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))

export const localData = {
  snapshot() {
    const d = load()
    return {
      shelves: d.shelves,
      ledgerData: ledgerStats(d),
      queuedPaperIds: d.queue,
      highlights: sortedHighlights(d.highlights),
      readingBookmarks: sortedBookmarks(d.bookmarks),
      disabledPlugins: d.disabledPlugins,
    }
  },

  readIds(): string[] {
    return load().ledger.map((e) => e.paperId)
  },
  queueIds(): string[] {
    return load().queue
  },
  disabledPlugins(): string[] {
    return load().disabledPlugins
  },
  /** How often the visitor reads each specialty, used to personalise "For You" */
  specialtyAffinity(): Record<string, number> {
    const out: Record<string, number> = {}
    for (const e of load().ledger) if (e.specialty) out[e.specialty] = (out[e.specialty] || 0) + 1
    return out
  },

  toggleRead(paper: MedicalPaper) {
    return update((d) => {
      const exists = d.ledger.some((e) => e.paperId === paper.id)
      d.ledger = exists
        ? d.ledger.filter((e) => e.paperId !== paper.id)
        : [
            {
              paperId: paper.id,
              journal: paper.journal,
              specialty: paper.specialty,
              readAt: new Date().toISOString(),
              readMinutes: paper.readMinutes,
              title: paper.title,
            },
            ...d.ledger,
          ].slice(0, MAX_LEDGER)
      return { read: !exists, ledgerData: ledgerStats(d) }
    })
  },

  setDailyGoal(goal: number) {
    return update((d) => {
      d.dailyGoal = Math.max(1, Math.min(50, Math.round(goal) || 5))
      return ledgerStats(d)
    })
  },

  toggleQueue(paperId: string) {
    return update((d) => {
      const queued = !d.queue.includes(paperId)
      d.queue = queued ? [paperId, ...d.queue] : d.queue.filter((id) => id !== paperId)
      return { queued, queuedPaperIds: d.queue }
    })
  },

  createShelf(name: string) {
    return update((d) => {
      const id = `shelf-${Date.now().toString(36)}`
      if (d.shelves.length < MAX_SHELVES) {
        d.shelves.push({
          id,
          name: name.trim().slice(0, 60),
          roman: ROMANS[d.shelves.length] || String(d.shelves.length + 1),
          paperIds: [],
        })
      }
      return { shelves: d.shelves, createdId: id }
    })
  },

  deleteShelf(shelfId: string) {
    return update((d) => {
      if (shelfId !== 'saved') d.shelves = d.shelves.filter((s) => s.id !== shelfId)
      return { shelves: d.shelves }
    })
  },

  toggleShelfPaper(shelfId: string, paperId: string) {
    return update((d) => {
      let saved = false
      d.shelves = d.shelves.map((s) => {
        if (s.id !== shelfId) return s
        const has = s.paperIds.includes(paperId)
        saved = !has
        return { ...s, paperIds: has ? s.paperIds.filter((id) => id !== paperId) : [paperId, ...s.paperIds] }
      })
      return { shelves: d.shelves, saved }
    })
  },

  highlightsFor(paperId?: string): PaperHighlight[] {
    const all = sortedHighlights(load().highlights)
    return paperId ? all.filter((h) => h.paperId === paperId).reverse() : all
  },

  createHighlight(payload: {
    paperId: string
    paperTitle: string
    journal: string
    sectionId: string
    sectionHeading: string
    quote: string
    color: HighlightColor
  }) {
    return update((d) => {
      const quote = String(payload.quote || '').trim().slice(0, 1200)
      const existing = d.highlights.find((h) => h.paperId === payload.paperId && h.quote === quote)
      let createdId = existing?.id || ''
      if (existing) {
        existing.color = payload.color
      } else if (quote.length >= 4) {
        createdId = `hl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
        d.highlights.unshift({ ...payload, quote, id: createdId, createdAt: new Date().toISOString() })
        d.highlights = d.highlights.slice(0, MAX_HIGHLIGHTS)
      }
      const all = sortedHighlights(d.highlights)
      return {
        createdId,
        highlights: all.filter((h) => h.paperId === payload.paperId).reverse(),
        allHighlights: all,
      }
    })
  },

  deleteHighlight(highlightId: string, paperId?: string) {
    return update((d) => {
      d.highlights = d.highlights.filter((h) => h.id !== highlightId)
      const all = sortedHighlights(d.highlights)
      return {
        highlights: paperId ? all.filter((h) => h.paperId === paperId).reverse() : all,
        allHighlights: all,
      }
    })
  },

  bookmarkFor(paperId: string): ReadingBookmark | null {
    return load().bookmarks.find((b) => b.paperId === paperId) || null
  },

  saveBookmark(
    paperId: string,
    payload: { paperTitle: string; journal: string; sectionId: string; sectionHeading: string; scrollPct: number },
  ) {
    return update((d) => {
      d.bookmarks = [
        {
          paperId,
          ...payload,
          scrollPct: Math.max(0, Math.min(100, Math.round(Number(payload.scrollPct) || 0))),
          updatedAt: new Date().toISOString(),
        },
        ...d.bookmarks.filter((b) => b.paperId !== paperId),
      ].slice(0, MAX_BOOKMARKS)
      return { readingBookmarks: sortedBookmarks(d.bookmarks) }
    })
  },

  deleteBookmark(paperId: string) {
    return update((d) => {
      d.bookmarks = d.bookmarks.filter((b) => b.paperId !== paperId)
      return { readingBookmarks: sortedBookmarks(d.bookmarks) }
    })
  },

  togglePlugin(pluginId: string, enabled?: boolean) {
    return update((d) => {
      const isDisabled = d.disabledPlugins.includes(pluginId)
      const disable = typeof enabled === 'boolean' ? !enabled : !isDisabled
      d.disabledPlugins = disable
        ? Array.from(new Set([...d.disabledPlugins, pluginId]))
        : d.disabledPlugins.filter((id) => id !== pluginId)
      return d.disabledPlugins
    })
  },
}
