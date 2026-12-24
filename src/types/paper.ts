export type EvidenceLevel =
  | 'Double-Blind RCT'
  | 'Meta-Analysis'
  | 'Prospective Cohort'
  | 'Systematic Review'
  | 'Phase III Trial'
  | 'Preprint'
  | 'Clinical Study'

export type CorePluginId =
  | 'europe-pmc'
  | 'openalex'
  | 'pubmed'
  | 'medrxiv'
  | 'plos-med'
  | 'bmj-open'

export type PluginId = CorePluginId | (string & {})

export type FeedTab = 'for-you' | 'latest' | 'high-impact' | 'unread' | 'queue'

export interface JournalPlugin {
  id: PluginId
  name: string
  shortCode: string
  romanNumeral: string
  sourceType?: string
  endpointLabel: string
  officialUrl?: string
  category: string
  description: string
  region?: string
  enabled: boolean
  isCore?: boolean
  isCustom?: boolean
  liveCount?: number
  lastSyncedAt?: string | null
  lastError?: string | null
  accent: string
}

export interface PicoData {
  population: string
  intervention: string
  comparison: string
  outcome: string
}

export interface StructuredSection {
  label: string
  text: string
}

export interface VisualMetric {
  label: string
  /** e.g. "HR 0.74" or "RR 0.81" or "AUC 0.91" */
  value: string
  /** Normalized 0..100 for graphical abstract forest/bar render */
  effectPosition: number
  /** Confidence interval low..high (0..100 scale, 50 = null line) */
  ciLow: number
  ciHigh: number
  favorsTreatment: boolean
  pValue?: string
}

export interface MedicalPaper {
  id: string
  pluginId: PluginId
  journal: string
  journalAbbrev: string
  title: string
  authors: string[]
  publishedDate: string
  specialty: string
  evidenceLevel: EvidenceLevel
  sampleSize?: string
  sampleN?: number
  doi?: string
  pmid?: string
  pmcid?: string
  url: string
  oaPdfUrl?: string
  imageUrl?: string
  fallbackImageUrl?: string
  license?: string
  citations?: number
  readMinutes: number
  isOpenAccess: boolean
  isLive?: boolean
  isCurated?: boolean
  tldr?: string
  pico: PicoData
  abstract: string
  structuredAbstract?: StructuredSection[]
  visualMetrics: VisualMetric[]
}

export interface LibraryShelf {
  id: string
  name: string
  roman: string
  paperIds: string[]
}

export interface ReadEntry {
  paperId: string
  journal: string
  specialty: string
  readAt: string
  readMinutes: number
  title: string
}

export interface LedgerActivityPoint {
  date: string
  label: string
  count: number
}

export interface LedgerStats {
  entries: ReadEntry[]
  dailyGoal: number
  todayCount: number
  streakDays: number
  totalMinutes: number
  activity14d: LedgerActivityPoint[]
}

export interface TrendingSpecialty {
  specialty: string
  count: number
  headline: string
  journalAbbrev: string
  evidenceLevel: string
}

export interface TrendingJournal {
  journal: string
  journalAbbrev: string
  count: number
}

export interface TrendingSummary {
  totalPapers: number
  specialties: TrendingSpecialty[]
  topJournals: TrendingJournal[]
}
export interface ManuscriptSection {
  id: string
  heading: string
  paragraphs: string[]
}

export interface ManuscriptFigure {
  label: string
  caption: string
  url: string
  fallbackUrl?: string
}

export interface FullManuscript {
  source: string
  isFullText: boolean
  sections: ManuscriptSection[]
  figures: ManuscriptFigure[]
  references: string[]
}

export interface VoiceOption {
  id: string
  name: string
  lang: string
}


export type HighlightColor = 'gold' | 'crimson' | 'verdigris'

export interface PaperHighlight {
  id: string
  paperId: string
  paperTitle: string
  journal: string
  sectionId: string
  sectionHeading: string
  quote: string
  color: HighlightColor
  createdAt: string
}

export interface ReadingBookmark {
  paperId: string
  paperTitle: string
  journal: string
  sectionId: string
  sectionHeading: string
  scrollPct: number
  updatedAt: string
}
