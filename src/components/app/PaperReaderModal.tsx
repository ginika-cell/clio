import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  FolderPlus,
  Headphones,
  Heart,
  Highlighter,
  List,
  Loader2,
  Minus,
  Pause,
  Pin,
  Plus,
  Repeat2,
  Trash2,
  Type,
  Volume2,
  X,
} from 'lucide-react'
import { SpeechSegment } from '../../hooks/useReadAloud'
import { clioApi } from '../../services/clioApi'
import {
  FullManuscript,
  HighlightColor,
  VoiceOption,
  LibraryShelf,
  MedicalPaper,
  PaperHighlight,
  ReadingBookmark,
} from '../../types/paper'
import { resolvePaperImage } from '../../utils/paperVisuals'
import { JournalAvatar } from '../shared/JournalLogo'
import { clioAudio } from '../../utils/audio'
import { paperParams, track } from '../../utils/analytics'

type ReaderFontFamily = 'serif' | 'sans' | 'mono'
type ReaderLineHeight = 'compact' | 'relaxed' | 'spacious'
type ReaderWidth = 'narrow' | 'standard' | 'wide'
type ReaderSurface = 'auto' | 'obsidian' | 'sepia' | 'daylight'

interface ReaderPrefs {
  fontSize: number
  fontFamily: ReaderFontFamily
  lineHeight: ReaderLineHeight
  width: ReaderWidth
  surface: ReaderSurface
}

const DEFAULT_PREFS: ReaderPrefs = {
  fontSize: 19,
  fontFamily: 'serif',
  lineHeight: 'relaxed',
  width: 'standard',
  surface: 'auto',
}

function loadReaderPrefs(): ReaderPrefs {
  try {
    const raw = localStorage.getItem('clio_reader_prefs_v1')
    if (!raw) return DEFAULT_PREFS
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) }
  } catch {
    return DEFAULT_PREFS
  }
}

// Soft washes in muted pigment tones (ochre, faded rose, sage) with a hairline underline,
// so highlights mark the text without shouting over it
const HIGHLIGHT_STYLES: Record<HighlightColor, string> = {
  gold: "bg-[#C9A961]/[0.22] shadow-[inset_0_-1px_0_rgba(176,141,74,0.75)] text-inherit rounded-[3px] px-0.5 cursor-pointer transition-colors hover:bg-[#C9A961]/[0.32]",
  crimson:
    "bg-[#C47A84]/[0.24] shadow-[inset_0_-1px_0_rgba(184,104,116,0.8)] text-inherit rounded-[3px] px-0.5 cursor-pointer transition-colors hover:bg-[#C47A84]/[0.34]",
  verdigris:
    "bg-[#7FA39A]/[0.24] shadow-[inset_0_-1px_0_rgba(108,150,140,0.8)] text-inherit rounded-[3px] px-0.5 cursor-pointer transition-colors hover:bg-[#7FA39A]/[0.34]",
}

function renderParagraphWithHighlights(
  text: string,
  highlights: PaperHighlight[],
  onRemoveHighlight: (id: string) => void,
): React.ReactNode {
  if (!highlights.length) return text

  // Sort longest quotes first so substrings don't shadow longer highlights
  const matching = highlights
    .filter((h) => h.quote && text.includes(h.quote))
    .sort((a, b) => b.quote.length - a.quote.length)

  if (!matching.length) return text

  type Segment = { text: string; highlight?: PaperHighlight }
  let segments: Segment[] = [{ text }]

  for (const hl of matching) {
    const nextSegs: Segment[] = []
    for (const seg of segments) {
      if (seg.highlight || !seg.text.includes(hl.quote)) {
        nextSegs.push(seg)
        continue
      }
      const parts = seg.text.split(hl.quote)
      parts.forEach((part, idx) => {
        if (part) nextSegs.push({ text: part })
        if (idx < parts.length - 1) {
          nextSegs.push({ text: hl.quote, highlight: hl })
        }
      })
    }
    segments = nextSegs
  }

  return segments.map((seg, i) =>
    seg.highlight ? (
      <mark
        key={`${seg.highlight.id}-${i}`}
        onClick={(e) => {
          e.stopPropagation()
          clioAudio.playClick()
          onRemoveHighlight(seg.highlight!.id)
        }}
        title="Click highlight to remove"
        className={HIGHLIGHT_STYLES[seg.highlight.color] || HIGHLIGHT_STYLES.gold}
      >
        {seg.text}
      </mark>
    ) : (
      <React.Fragment key={i}>{seg.text}</React.Fragment>
    ),
  )
}

interface SelectionPopoverState {
  quote: string
  sectionId: string
  sectionHeading: string
  x: number
  y: number
  /** On touch screens the phone's own Copy/Select menu sits above the text, so ours goes below */
  below: boolean
}

// Act on pointer-down so a tap doesn't first clear the text selection (phones do that on tap);
// keyboard activation still works through click (detail === 0).
const pressProps = (fn: () => void) => ({
  onPointerDown: (e: React.PointerEvent) => {
    e.preventDefault()
    fn()
  },
  onClick: (e: React.MouseEvent) => {
    if (e.detail === 0) fn()
  },
})

interface PaperReaderModalProps {
  paper: MedicalPaper | null
  isRead: boolean
  isQueued?: boolean
  shelves: LibraryShelf[]
  highlights: PaperHighlight[]
  readingBookmark: ReadingBookmark | null
  onAddHighlight: (payload: {
    paperId: string
    paperTitle: string
    journal: string
    sectionId: string
    sectionHeading: string
    quote: string
    color: HighlightColor
  }) => void
  onRemoveHighlight: (highlightId: string, paperId?: string) => void
  onSaveReadingSpot: (
    paperId: string,
    payload: {
      paperTitle: string
      journal: string
      sectionId: string
      sectionHeading: string
      scrollPct: number
    },
  ) => void
  onRemoveReadingSpot: (paperId: string) => void
  // Audio integration props (unbranded)
  isSpeakingThisPaper: boolean
  isSynthesizing: boolean
  activeSegment: SpeechSegment | null
  voice: string
  voices: VoiceOption[]
  speed: number
  onPlayManuscript: (
    paper: MedicalPaper,
    manuscript?: FullManuscript | null,
    startIdx?: number,
  ) => void
  onVoiceChange: (v: string) => void
  onSpeedChange: (s: number) => void
  onUpdateManuscriptSegments: (paper: MedicalPaper, manuscript: FullManuscript) => void
  onClose: () => void
  onToggleRead: (paper: MedicalPaper) => void
  onToggleShelf: (paperId: string, shelfId: string) => void
  onToggleQueue?: (paper: MedicalPaper) => void
  onSelectPaper?: (paper: MedicalPaper) => void
}

export const PaperReaderModal: React.FC<PaperReaderModalProps> = ({
  paper,
  isRead,
  isQueued = false,
  shelves,
  highlights,
  readingBookmark,
  onAddHighlight,
  onRemoveHighlight,
  onSaveReadingSpot,
  onRemoveReadingSpot,
  isSpeakingThisPaper,
  isSynthesizing,
  activeSegment,
  voice,
  voices,
  speed,
  onPlayManuscript,
  onVoiceChange,
  onSpeedChange,
  onUpdateManuscriptSegments,
  onClose,
  onToggleRead,
  onToggleShelf,
  onToggleQueue,
  onSelectPaper,
}) => {
  const [prefs, setPrefs] = useState<ReaderPrefs>(loadReaderPrefs)
  const [showTypeMenu, setShowTypeMenu] = useState(false)
  const [showShelfMenu, setShowShelfMenu] = useState(false)
  const [showHighlightsDrawer, setShowHighlightsDrawer] = useState(false)
  const [showRefs, setShowRefs] = useState(false)
  const [scrollPct, setScrollPct] = useState(0)
  const [activeSectionInfo, setActiveSectionInfo] = useState<{ id: string; heading: string }>({
    id: 'sec-1',
    heading: 'Introduction',
  })
  const [copiedCite, setCopiedCite] = useState(false)
  const [selectionMenu, setSelectionMenu] = useState<SelectionPopoverState | null>(null)

  const [manuscript, setManuscript] = useState<FullManuscript | null>(null)
  const [loadingMs, setLoadingMs] = useState(false)
  const [relatedPapers, setRelatedPapers] = useState<MedicalPaper[]>([])

  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const articleRef = useRef<HTMLDivElement>(null)
  const typeMenuRef = useRef<HTMLDivElement>(null)
  const shelfMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    localStorage.setItem('clio_reader_prefs_v1', JSON.stringify(prefs))
  }, [prefs])

  // Only the reader scrolls while it is open: lock the page behind it so there is one scrollbar
  const isOpen = Boolean(paper)
  useEffect(() => {
    if (!isOpen) return
    const html = document.documentElement
    const prevOverflow = html.style.overflow
    const prevGutter = html.style.scrollbarGutter
    html.style.overflow = 'hidden'
    html.style.scrollbarGutter = 'auto'
    return () => {
      html.style.overflow = prevOverflow
      html.style.scrollbarGutter = prevGutter
    }
  }, [isOpen])

  useEffect(() => {
    if (!paper) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectionMenu) setSelectionMenu(null)
        else if (showTypeMenu) setShowTypeMenu(false)
        else if (showShelfMenu) setShowShelfMenu(false)
        else if (showHighlightsDrawer) setShowHighlightsDrawer(false)
        else onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [paper, selectionMenu, showTypeMenu, showShelfMenu, showHighlightsDrawer, onClose])

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (typeMenuRef.current && !typeMenuRef.current.contains(e.target as Node)) {
        setShowTypeMenu(false)
      }
      if (shelfMenuRef.current && !shelfMenuRef.current.contains(e.target as Node)) {
        setShowShelfMenu(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  useEffect(() => {
    if (!paper) {
      setManuscript(null)
      setRelatedPapers([])
      setScrollPct(0)
      setSelectionMenu(null)
      return
    }

    let cancelled = false
    setLoadingMs(true)
    setManuscript(null)
    setShowRefs(false)
    setSelectionMenu(null)
    scrollContainerRef.current?.scrollTo({ top: 0 })

    clioApi
      .fetchPaperManuscript(paper.id)
      .then((res) => {
        if (cancelled) return
        setManuscript(res.manuscript)
        if (res.manuscript.sections[0]) {
          setActiveSectionInfo({
            id: res.manuscript.sections[0].id,
            heading: res.manuscript.sections[0].heading,
          })
        }
        onUpdateManuscriptSegments(paper, res.manuscript)
      })
      .catch(() => {
        if (!cancelled) setManuscript(null)
      })
      .finally(() => {
        if (!cancelled) setLoadingMs(false)
      })

    clioApi
      .fetchPaperDetail(paper.id)
      .then((res) => {
        if (!cancelled) setRelatedPapers(res.related || [])
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [paper, onUpdateManuscriptSegments])

  const visual = useMemo(() => (paper ? resolvePaperImage(paper) : null), [paper])
  const [heroImg, setHeroImg] = useState<string>('')
  useEffect(() => {
    if (visual) setHeroImg(visual.primary)
  }, [visual])

  // Detect text selection inside article body for floating highlight & bookmark toolbar
  const handleTextSelection = useCallback(() => {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed) {
      setSelectionMenu(null)
      return
    }
    const text = sel.toString().replace(/\s+/g, ' ').trim()
    if (text.length < 5 || text.length > 1000) {
      setSelectionMenu(null)
      return
    }
    const range = sel.rangeCount > 0 ? sel.getRangeAt(0) : null
    if (!range || !articleRef.current || !articleRef.current.contains(range.commonAncestorContainer)) {
      setSelectionMenu(null)
      return
    }

    // Find enclosing <section data-sec-id="...">
    let node: Node | null = range.commonAncestorContainer
    let secId = activeSectionInfo.id
    let secHeading = activeSectionInfo.heading
    while (node && node !== articleRef.current) {
      if (node instanceof HTMLElement && node.dataset.secId) {
        secId = node.dataset.secId
        secHeading = node.dataset.secHeading || secHeading
        break
      }
      node = node.parentNode
    }

    const rect = range.getBoundingClientRect()
    const isTouch = window.matchMedia('(pointer: coarse)').matches
    const halfWidth = isTouch ? 130 : 110
    const x = Math.max(halfWidth + 8, Math.min(window.innerWidth - halfWidth - 8, rect.left + rect.width / 2))
    const below = isTouch || rect.top < 120
    const y = below
      ? Math.min(window.innerHeight - 64, rect.bottom + 14)
      : Math.max(64, rect.top - 10)

    setSelectionMenu({
      quote: text,
      sectionId: secId,
      sectionHeading: secHeading,
      x,
      y,
      below,
    })
  }, [activeSectionInfo])

  useEffect(() => {
    if (!paper) return
    let timer: number | undefined
    const onSelectionChange = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(handleTextSelection, 250)
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('selectionchange', onSelectionChange)
    }
  }, [paper, handleTextSelection])

  if (!paper) return null

  const paperHighlights = highlights.filter((h) => h.paperId === paper.id)
  // PubMed Central's own PDF link is the most reliable; otherwise the publisher's open-access PDF
  const pmcidForPdf = paper.pmcid || paper.oaPdfUrl?.match(/PMC\d+/)?.[0]
  const pdfHref = pmcidForPdf
    ? `https://pmc.ncbi.nlm.nih.gov/articles/${pmcidForPdf}/pdf/`
    : paper.oaPdfUrl
      ? safeHttpUrl(paper.oaPdfUrl)
      : undefined
  const isSaved = shelves.some((s) => s.paperIds.includes(paper.id))
  const hasReadingSpot = Boolean(readingBookmark && readingBookmark.paperId === paper.id)

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (selectionMenu) setSelectionMenu(null)
    const el = e.currentTarget
    const max = el.scrollHeight - el.clientHeight
    const pct = max > 10 ? Math.min(100, Math.round((el.scrollTop / max) * 100)) : 0
    setScrollPct(pct)

    // Track current visible section heading for 1-click reading spot bookmarking
    if (articleRef.current) {
      const secs = articleRef.current.querySelectorAll<HTMLElement>('section[data-sec-id]')
      for (let i = secs.length - 1; i >= 0; i--) {
        const box = secs[i].getBoundingClientRect()
        if (box.top <= 180) {
          setActiveSectionInfo({
            id: secs[i].dataset.secId || 'sec-1',
            heading: secs[i].dataset.secHeading || 'Article',
          })
          break
        }
      }
    }
  }

  const jumpToReadingSpot = () => {
    if (!readingBookmark || !scrollContainerRef.current) return
    const targetEl = document.getElementById(`reader-${readingBookmark.sectionId}`)
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else {
      const el = scrollContainerRef.current
      const max = el.scrollHeight - el.clientHeight
      el.scrollTo({ top: (readingBookmark.scrollPct / 100) * max, behavior: 'smooth' })
    }
  }

  const createSelectionHighlight = (color: HighlightColor) => {
    if (!selectionMenu) return
    clioAudio.playClick()
    onAddHighlight({
      paperId: paper.id,
      paperTitle: paper.title,
      journal: paper.journal,
      sectionId: selectionMenu.sectionId,
      sectionHeading: selectionMenu.sectionHeading,
      quote: selectionMenu.quote,
      color,
    })
    window.getSelection()?.removeAllRanges()
    setSelectionMenu(null)
  }

  const copyAmaCitation = () => {
    const text = `${paper.authors.join(', ')}. ${paper.title}. ${paper.journal}. ${paper.publishedDate}.${
      paper.doi ? ` doi:${paper.doi}` : ''
    }`
    navigator.clipboard?.writeText(text).catch(() => {})
    clioAudio.playClick()
    setCopiedCite(true)
    setTimeout(() => setCopiedCite(false), 1800)
  }

  const surfaceStyles: Record<
    ReaderSurface,
    { bg: string; fg: string; muted: string; card: string; border: string }
  > = {
    auto: {
      bg: 'bg-[var(--clio-bg)]',
      fg: 'text-[var(--clio-fg)]',
      muted: 'text-[var(--clio-muted)]',
      card: 'bg-[var(--clio-surface)]',
      border: 'border-[var(--clio-border)]',
    },
    obsidian: {
      bg: 'bg-[#070607]',
      fg: 'text-[#F2ECE1]',
      muted: 'text-[#F2ECE1]/60',
      card: 'bg-[#121012]',
      border: 'border-white/10',
    },
    sepia: {
      bg: 'bg-[#F3EAD8]',
      fg: 'text-[#1F1812]',
      muted: 'text-[#5E4D3B]',
      card: 'bg-[#EAE0CA]',
      border: 'border-[#1F1812]/12',
    },
    daylight: {
      bg: 'bg-[#FAF9F5]',
      fg: 'text-[#141413]',
      muted: 'text-[#57534E]',
      card: 'bg-[#F0EEE8]',
      border: 'border-black/10',
    },
  }

  const surf = surfaceStyles[prefs.surface]
  const fontClass =
    prefs.fontFamily === 'serif'
      ? 'font-editorial'
      : prefs.fontFamily === 'mono'
        ? 'font-mono'
        : 'font-sans'
  const leadingValue =
    prefs.lineHeight === 'compact' ? 1.55 : prefs.lineHeight === 'spacious' ? 2.05 : 1.82
  const widthClass =
    prefs.width === 'narrow'
      ? 'max-w-[600px]'
      : prefs.width === 'wide'
        ? 'max-w-[920px]'
        : 'max-w-[740px]'

  const sectionsToRender =
    manuscript && manuscript.sections.length > 0
      ? manuscript.sections
      : [
          {
            id: 'sec-abstract',
            heading: 'Abstract',
            paragraphs: [paper.abstract],
          },
        ]

  const isRealPaperFigure = heroImg.startsWith('/api/figure')

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={paper.title}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className={`fixed inset-0 z-50 flex flex-col ${surf.bg} ${surf.fg} transition-colors duration-300`}
    >
      {/* Floating Text Selection Highlight & Spot Bookmark Popover */}
      <AnimatePresence>
        {selectionMenu && (
          <div
            key="selection-menu"
            style={{
              left: `${selectionMenu.x}px`,
              top: `${selectionMenu.y}px`,
              transform: selectionMenu.below ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
            }}
            className="fixed z-[70]"
          >
          <motion.div
            initial={{ opacity: 0, y: selectionMenu.below ? -6 : 6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            onMouseDown={(e) => e.preventDefault()}
            role="toolbar"
            aria-label="Highlight selected text"
            className="flex items-center gap-2 sm:gap-1.5 px-3.5 sm:px-3 py-2 sm:py-1.5 rounded-full bg-[#121012] text-[#F4EFE6] border border-[#C6A15B]/55 shadow-2xl"
          >
            <button
              type="button"
              {...pressProps(() => createSelectionHighlight('gold'))}
              title="Highlight in Gold"
              aria-label="Highlight in Gold"
              className="w-7 h-7 sm:w-5 sm:h-5 rounded-full bg-[#C9A961] border border-white/25 hover:scale-110 transition-transform"
            />
            <button
              type="button"
              {...pressProps(() => createSelectionHighlight('crimson'))}
              title="Highlight in Crimson"
              aria-label="Highlight in Crimson"
              className="w-7 h-7 sm:w-5 sm:h-5 rounded-full bg-[#C47A84] border border-white/25 hover:scale-110 transition-transform"
            />
            <button
              type="button"
              {...pressProps(() => createSelectionHighlight('verdigris'))}
              title="Highlight in Verdigris"
              aria-label="Highlight in Verdigris"
              className="w-7 h-7 sm:w-5 sm:h-5 rounded-full bg-[#7FA39A] border border-white/25 hover:scale-110 transition-transform"
            />

            <div className="w-px h-4 bg-white/15 mx-0.5" />

            <button
              type="button"
              aria-label="Bookmark this reading spot"
              {...pressProps(() => {
                clioAudio.playClick()
                onSaveReadingSpot(paper.id, {
                  paperTitle: paper.title,
                  journal: paper.journal,
                  sectionId: selectionMenu.sectionId,
                  sectionHeading: selectionMenu.sectionHeading,
                  scrollPct,
                })
                window.getSelection()?.removeAllRanges()
                setSelectionMenu(null)
              })}
              title="Bookmark this reading spot"
              className="p-1.5 sm:p-1 rounded-full hover:bg-white/10 text-[#E5C88B]"
            >
              <Pin className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              aria-label="Copy quote"
              {...pressProps(() => {
                navigator.clipboard?.writeText(selectionMenu.quote).catch(() => {})
                clioAudio.playClick()
                window.getSelection()?.removeAllRanges()
                setSelectionMenu(null)
              })}
              title="Copy quote"
              className="p-1.5 sm:p-1 rounded-full hover:bg-white/10 text-[#F4EFE6]/80"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Top Scroll Reading Progress Bar */}
      <div className="h-[3px] w-full bg-black/10 shrink-0">
        <div
          className="h-full bg-gradient-to-r from-[#9E1832] via-[#DF3655] to-[#C6A15B] transition-all duration-150"
          style={{ width: `${scrollPct}%` }}
        />
      </div>

      {/* Sticky In-House Reader Control Bar */}
      <header
        className={`h-14 px-4 sm:px-6 border-b ${surf.border} flex items-center justify-between gap-3 shrink-0`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full ${surf.card} border ${surf.border} text-xs font-medium hover:opacity-85 transition-opacity`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Stream</span>
          </button>

          <div className="hidden md:flex items-center gap-2 min-w-0">
            <JournalAvatar pluginId={paper.pluginId} abbrev={paper.journalAbbrev} size="sm" />
            <span className="text-xs font-semibold truncate max-w-[220px]">{paper.journal}</span>
            {manuscript && (
              <span className="px-2 py-0.5 rounded-full bg-[#2F9E8F]/15 text-[#2F9E8F] font-mono text-[10px] shrink-0">
                {manuscript.isFullText ? 'Full Article' : 'Abstract'}
              </span>
            )}
          </div>
        </div>

        {/* Right Reader Controls: Listen, Aa Typography, Highlights, Spot Pin, Bookmark, Read */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Listen Button (Unbranded) */}
          <button
            type="button"
            onClick={() => {
              clioAudio.playClick()
              onPlayManuscript(paper, manuscript)
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border transition-all ${
              isSpeakingThisPaper
                ? 'bg-[#B91C3C] border-[#B91C3C] text-[#F4EFE6]'
                : `${surf.card} ${surf.border} hover:border-[#C6A15B]/60`
            }`}
            title="Listen to article"
          >
            {isSpeakingThisPaper && isSynthesizing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isSpeakingThisPaper ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Headphones className="w-3.5 h-3.5 text-[#C6A15B]" />
            )}
            <span className="hidden sm:inline">{isSpeakingThisPaper ? 'Pause' : 'Listen'}</span>
          </button>

          {/* Typography & Display Popover (`Aa`) */}
          <div className="relative" ref={typeMenuRef}>
            <button
              type="button"
              onClick={() => {
                clioAudio.playClick()
                setShowTypeMenu((v) => !v)
              }}
              aria-label="Reading display and font adjustments"
              title="Font size, typeface, spacing & paper tone"
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium border ${surf.card} ${surf.border} hover:border-[#C6A15B]/60`}
            >
              <Type className="w-3.5 h-3.5 text-[#C6A15B]" />
              <span>Aa</span>
            </button>

            {showTypeMenu && (
              <div className="fixed left-3 right-3 top-[60px] max-h-[calc(100vh-76px)] overflow-y-auto sm:overflow-visible sm:max-h-none sm:absolute sm:left-auto sm:right-0 sm:top-11 sm:w-80 z-50 rounded-2xl bg-[var(--clio-bg)] text-[var(--clio-fg)] border border-[var(--clio-border-strong)] p-4 shadow-2xl space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[var(--clio-muted)]">
                    <span>Font Size</span>
                    <span className="font-mono text-[11px] text-[var(--clio-gold)]">
                      {prefs.fontSize}px
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPrefs((p) => ({ ...p, fontSize: Math.max(14, p.fontSize - 2) }))
                      }
                      className="flex-1 py-1.5 rounded-xl bg-[var(--clio-surface)] border border-[var(--clio-border)] flex items-center justify-center hover:border-[var(--clio-border-strong)]"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrefs((p) => ({ ...p, fontSize: 19 }))}
                      className="px-3 py-1.5 rounded-xl bg-[var(--clio-surface)] border border-[var(--clio-border)] text-xs"
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPrefs((p) => ({ ...p, fontSize: Math.min(30, p.fontSize + 2) }))
                      }
                      className="flex-1 py-1.5 rounded-xl bg-[var(--clio-surface)] border border-[var(--clio-border)] flex items-center justify-center hover:border-[var(--clio-border-strong)]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs text-[var(--clio-muted)]">Typeface</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'serif', label: 'Serif' },
                        { id: 'sans', label: 'Sans' },
                        { id: 'mono', label: 'Mono' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setPrefs((p) => ({ ...p, fontFamily: f.id }))}
                        className={`py-1.5 rounded-xl text-xs border transition-colors ${
                          prefs.fontFamily === f.id
                            ? 'bg-[#B91C3C]/16 border-[#B91C3C] text-[var(--clio-fg)] font-semibold'
                            : 'bg-[var(--clio-surface)] border-[var(--clio-border)] text-[var(--clio-muted)]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs text-[var(--clio-muted)]">Line Spacing</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'compact', label: 'Compact' },
                        { id: 'relaxed', label: 'Relaxed' },
                        { id: 'spacious', label: 'Spacious' },
                      ] as const
                    ).map((lh) => (
                      <button
                        key={lh.id}
                        type="button"
                        onClick={() => setPrefs((p) => ({ ...p, lineHeight: lh.id }))}
                        className={`py-1.5 rounded-xl text-xs border transition-colors ${
                          prefs.lineHeight === lh.id
                            ? 'bg-[#C6A15B]/18 border-[#C6A15B] text-[var(--clio-fg)] font-semibold'
                            : 'bg-[var(--clio-surface)] border-[var(--clio-border)] text-[var(--clio-muted)]'
                        }`}
                      >
                        {lh.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs text-[var(--clio-muted)]">Column Width</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'narrow', label: 'Focused' },
                        { id: 'standard', label: 'Standard' },
                        { id: 'wide', label: 'Wide' },
                      ] as const
                    ).map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => setPrefs((p) => ({ ...p, width: w.id }))}
                        className={`py-1.5 rounded-xl text-xs border transition-colors ${
                          prefs.width === w.id
                            ? 'bg-[#C6A15B]/18 border-[#C6A15B] text-[var(--clio-fg)] font-semibold'
                            : 'bg-[var(--clio-surface)] border-[var(--clio-border)] text-[var(--clio-muted)]'
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs text-[var(--clio-muted)]">Paper Surface</span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'obsidian', label: 'Dark' },
                        { id: 'sepia', label: 'Sepia' },
                        { id: 'daylight', label: 'Light' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setPrefs((p) => ({ ...p, surface: s.id }))}
                        className={`py-1.5 rounded-xl text-[11px] border transition-colors ${
                          prefs.surface === s.id
                            ? 'bg-[#B91C3C] border-[#B91C3C] text-[#F4EFE6] font-semibold'
                            : 'bg-[var(--clio-surface)] border-[var(--clio-border)] text-[var(--clio-muted)]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--clio-border)] space-y-2">
                  <div className="flex items-center justify-between text-xs text-[var(--clio-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <Volume2 className="w-3.5 h-3.5 text-[var(--clio-gold)]" />
                      Reader Voice
                    </span>
                    <span className="font-mono text-[10.5px] text-[var(--clio-gold)]">
                      {speed}×
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={voice}
                      onChange={(e) => onVoiceChange(e.target.value)}
                      className="flex-1 bg-[var(--clio-surface)] border border-[var(--clio-border)] rounded-xl px-2.5 py-1.5 text-xs text-[var(--clio-fg)] focus:outline-none"
                    >
                      {voices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const speeds = [1.0, 1.25, 1.5, 0.85]
                        const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length]
                        onSpeedChange(next)
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-[var(--clio-surface)] border border-[var(--clio-border)] font-mono text-xs text-[var(--clio-gold)]"
                    >
                      {speed}×
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Highlights Drawer Button */}
          <button
            type="button"
            onClick={() => {
              clioAudio.playClick()
              setShowHighlightsDrawer((v) => !v)
            }}
            aria-label="Highlights and bookmarks"
            title="View highlights in this article (select any text to highlight)"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs border transition-colors ${
              showHighlightsDrawer || paperHighlights.length > 0
                ? 'bg-[#C6A15B]/18 border-[#C6A15B]/55 text-[#C6A15B]'
                : `${surf.card} ${surf.border}`
            }`}
          >
            <Highlighter className="w-3.5 h-3.5" />
            {paperHighlights.length > 0 && (
              <span className="font-mono text-[10.5px]">{paperHighlights.length}</span>
            )}
          </button>

          {/* Pin Reading Spot Bookmark */}
          <button
            type="button"
            onClick={() => {
              clioAudio.playClick()
              if (hasReadingSpot && Math.abs((readingBookmark?.scrollPct || 0) - scrollPct) < 5) {
                onRemoveReadingSpot(paper.id)
              } else {
                onSaveReadingSpot(paper.id, {
                  paperTitle: paper.title,
                  journal: paper.journal,
                  sectionId: activeSectionInfo.id,
                  sectionHeading: activeSectionInfo.heading,
                  scrollPct,
                })
              }
            }}
            aria-label="Bookmark current reading spot"
            title={
              hasReadingSpot
                ? `Reading spot bookmarked at ${readingBookmark?.sectionHeading} (${readingBookmark?.scrollPct}%)`
                : 'Pin current reading spot'
            }
            className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
              hasReadingSpot
                ? 'bg-[#2F9E8F]/20 border-[#2F9E8F] text-[#2F9E8F]'
                : `${surf.card} ${surf.border}`
            }`}
          >
            {hasReadingSpot ? (
              <BookmarkCheck className="w-3.5 h-3.5" />
            ) : (
              <Pin className="w-3.5 h-3.5" />
            )}
          </button>

          {/* Bookmark Article to Library Shelf */}
          <div className="relative" ref={shelfMenuRef}>
            <button
              type="button"
              onClick={() => {
                clioAudio.playClick()
                if (!isSaved) {
                  onToggleShelf(paper.id, 'saved')
                } else {
                  setShowShelfMenu((v) => !v)
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault()
                setShowShelfMenu((v) => !v)
              }}
              aria-label="Bookmark article"
              title={isSaved ? 'Bookmarked (click to choose shelf)' : 'Bookmark to Library'}
              className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
                isSaved
                  ? 'bg-[#C6A15B]/20 border-[#C6A15B] text-[#C6A15B]'
                  : `${surf.card} ${surf.border}`
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
            </button>

            {showShelfMenu && (
              <div className="absolute right-0 top-11 z-50 w-56 rounded-2xl bg-[var(--clio-bg)] text-[var(--clio-fg)] border border-[var(--clio-border-strong)] p-2 shadow-2xl">
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[var(--clio-muted)]">
                  <FolderPlus className="w-3.5 h-3.5 text-[var(--clio-gold)]" />
                  <span>Library Shelves</span>
                </div>
                {shelves.map((shelf) => {
                  const inShelf = shelf.paperIds.includes(paper.id)
                  return (
                    <button
                      key={shelf.id}
                      type="button"
                      onClick={() => {
                        clioAudio.playClick()
                        onToggleShelf(paper.id, shelf.id)
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs hover:bg-[var(--clio-surface-hover)]"
                    >
                      <span className="truncate">
                        <span className="font-editorial font-semibold text-[var(--clio-gold)] mr-2">
                          {shelf.roman}
                        </span>
                        {shelf.name}
                      </span>
                      {inShelf && <Check className="w-3.5 h-3.5 text-[#DF3655]" />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Original PDF: opens in a new tab (publishers forbid embedding their PDFs,
              and phones can't show a PDF inside a page) */}
          {pdfHref && (
            <a
              href={pdfHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                clioAudio.playClick()
                track('open_pdf', paperParams(paper))
              }}
              title="Open the original PDF in a new tab"
              aria-label="Open the original PDF in a new tab"
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs border ${surf.card} ${surf.border} hover:border-[#C6A15B]/60`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">PDF</span>
            </a>
          )}

          {/* Read Stamp Icon */}
          <button
            type="button"
            onClick={() => {
              clioAudio.playSealStamp()
              onToggleRead(paper)
            }}
            aria-label={isRead ? 'Recorded as read' : 'Mark as read'}
            title={isRead ? 'Recorded in Reading Ledger' : 'Mark as read'}
            className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
              isRead
                ? 'bg-[#B91C3C] border-[#B91C3C] text-[#F4EFE6]'
                : `${surf.card} ${surf.border}`
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${isRead ? 'fill-current' : ''}`} />
          </button>

          {/* Queue Icon */}
          {onToggleQueue && (
            <button
              type="button"
              onClick={() => {
                clioAudio.playClick()
                onToggleQueue(paper)
              }}
              aria-label="Queue in Up Next"
              title="Queue in Up Next"
              className={`hidden sm:flex w-8 h-8 rounded-full border items-center justify-center transition-colors ${
                isQueued
                  ? 'bg-[#2F9E8F]/18 border-[#2F9E8F] text-[#2F9E8F]'
                  : `${surf.card} ${surf.border}`
              }`}
            >
              <Repeat2 className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Copy Citation */}
          <button
            type="button"
            onClick={copyAmaCitation}
            title={copiedCite ? 'Citation copied' : 'Copy AMA citation'}
            className={`hidden sm:flex w-8 h-8 rounded-full border items-center justify-center ${surf.card} ${surf.border}`}
          >
            {copiedCite ? (
              <Check className="w-3.5 h-3.5 text-[#2F9E8F]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </header>

      {/* Main In-House Reading Body */}
      {(
        <div className="flex-1 relative flex overflow-hidden">
          <div
            ref={scrollContainerRef}
            onScroll={handleScroll}
            onMouseUp={handleTextSelection}
            onTouchEnd={handleTextSelection}
            className="flex-1 overflow-y-auto pb-28"
          >
            <div className="max-w-[1220px] mx-auto px-4 sm:px-8 py-8 sm:py-12 flex justify-center gap-10">
              {/* Desktop Left Chapter Outline (Table of Contents) */}
              {sectionsToRender.length > 1 && (
                <aside className="hidden xl:block w-52 shrink-0">
                  <div className="sticky top-6 space-y-2.5">
                    <div className={`flex items-center gap-1.5 text-xs font-medium ${surf.muted}`}>
                      <List className="w-3.5 h-3.5" />
                      <span>Contents</span>
                    </div>
                    <nav className={`space-y-1 border-l ${surf.border} pl-3`}>
                      {sectionsToRender.map((sec) => (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => {
                            document
                              .getElementById(`reader-${sec.id}`)
                              ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                          }}
                          className={`block w-full text-left text-xs py-1 truncate ${
                            activeSectionInfo.id === sec.id
                              ? 'font-semibold text-[#C6A15B]'
                              : surf.muted
                          } hover:opacity-100 transition-opacity`}
                        >
                          {sec.heading}
                        </button>
                      ))}
                      {Boolean(manuscript?.figures?.length) && (
                        <button
                          type="button"
                          onClick={() =>
                            document
                              .getElementById('reader-figures')
                              ?.scrollIntoView({ behavior: 'smooth' })
                          }
                          className={`block w-full text-left text-xs py-1 ${surf.muted}`}
                        >
                          Figures ({manuscript?.figures.length})
                        </button>
                      )}
                      {Boolean(manuscript?.references?.length) && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowRefs(true)
                            setTimeout(() => {
                              document
                                .getElementById('reader-references')
                                ?.scrollIntoView({ behavior: 'smooth' })
                            }, 60)
                          }}
                          className={`block w-full text-left text-xs py-1 ${surf.muted}`}
                        >
                          References ({manuscript?.references.length})
                        </button>
                      )}
                    </nav>

                    <p className={`text-[11px] ${surf.muted} pt-3 leading-relaxed`}>
                      Select any sentence in the article to highlight or pin a reading spot.
                    </p>
                  </div>
                </aside>
              )}

              {/* Reflowable Typography-Controlled Full Article Column */}
              <div
                ref={articleRef}
                className={`w-full ${widthClass} space-y-8 transition-all duration-200`}
              >
                {/* Resume Bookmarked Reading Spot Banner */}
                {hasReadingSpot && readingBookmark && (
                  <div
                    className={`rounded-2xl ${surf.card} border border-[#2F9E8F]/40 px-4 py-2.5 flex items-center justify-between gap-3 text-xs`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <BookmarkCheck className="w-4 h-4 text-[#2F9E8F] shrink-0" />
                      <span className="truncate">
                        Bookmarked spot: <strong>{readingBookmark.sectionHeading}</strong> (
                        {readingBookmark.scrollPct}%)
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={jumpToReadingSpot}
                        className="px-3 py-1 rounded-full bg-[#2F9E8F] text-white font-medium"
                      >
                        Resume
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveReadingSpot(paper.id)}
                        aria-label="Clear reading spot"
                        className={surf.muted}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Manuscript Title Block */}
                <div className="space-y-4">
                  <div
                    className={`flex flex-wrap items-center gap-2 text-xs font-mono ${surf.muted}`}
                  >
                    <span>{paper.journal}</span>
                    <span>·</span>
                    <span>{paper.publishedDate}</span>
                    <span>·</span>
                    <span>{paper.specialty}</span>
                    {paper.evidenceLevel && (
                      <>
                        <span>·</span>
                        <span>{paper.evidenceLevel}</span>
                      </>
                    )}
                  </div>

                  <h1 className="font-editorial text-3xl sm:text-[42px] font-medium leading-[1.15]">
                    {paper.title}
                  </h1>

                  <p className={`text-sm ${surf.muted} leading-relaxed`}>
                    {paper.authors.join(', ')}
                  </p>

                  <div
                    className={`flex flex-wrap items-center gap-3 text-xs font-mono ${surf.muted}`}
                  >
                    {paper.doi && <span>DOI: {paper.doi}</span>}
                    {paper.pmcid && <span>PMCID: {paper.pmcid}</span>}
                    {manuscript?.source && <span>Archive: {manuscript.source}</span>}
                    <a
                      href={safeHttpUrl(paper.url) || undefined}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 underline hover:opacity-80"
                    >
                      <span>Original Source</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                {/* Clinical Cover Figure */}
                {heroImg && (
                  <figure
                    className={`rounded-2xl overflow-hidden border ${surf.border} ${
                      isRealPaperFigure ? 'bg-[#F8F6F1] p-3' : ''
                    }`}
                  >
                    <img
                      src={heroImg}
                      alt={paper.title}
                      onError={() => {
                        if (visual && heroImg !== visual.fallback) setHeroImg(visual.fallback)
                      }}
                      className={`w-full aspect-[16/9] ${
                        isRealPaperFigure ? 'object-contain' : 'object-cover'
                      }`}
                    />
                  </figure>
                )}

                {loadingMs && (
                  <div
                    className={`rounded-2xl ${surf.card} border ${surf.border} p-5 flex items-center gap-3 text-xs ${surf.muted}`}
                  >
                    <Loader2 className="w-4 h-4 animate-spin text-[#C6A15B]" />
                    <span>Retrieving complete full-text article and clinical figures...</span>
                  </div>
                )}

                {/* Complete Full-Text Sections with Inline Highlighting */}
                <div className="space-y-9">
                  {sectionsToRender.map((sec) => (
                    <section
                      key={sec.id}
                      id={`reader-${sec.id}`}
                      data-sec-id={sec.id}
                      data-sec-heading={sec.heading}
                      className="space-y-4 scroll-mt-10"
                    >
                      <h2 className="font-editorial text-2xl sm:text-3xl font-semibold pt-2 border-t border-current/10">
                        {sec.heading}
                      </h2>

                      <div
                        className={`space-y-5 ${fontClass}`}
                        style={{
                          fontSize: `${prefs.fontSize}px`,
                          lineHeight: leadingValue,
                        }}
                      >
                        {sec.paragraphs.map((para, pIdx) => {
                          if (para.startsWith('## ')) {
                            return (
                              <h3
                                key={pIdx}
                                className="font-sans text-base sm:text-lg font-semibold pt-2"
                              >
                                {para.slice(3)}
                              </h3>
                            )
                          }

                          const isSpokenNow =
                            isSpeakingThisPaper &&
                            Boolean(activeSegment?.text) &&
                            para.includes(activeSegment!.text.slice(0, 44))

                          return (
                            <p
                              key={pIdx}
                              className={`transition-colors rounded-xl ${
                                isSpokenNow
                                  ? 'bg-[#C6A15B]/15 ring-1 ring-[#C6A15B]/45 px-3.5 py-2 -mx-3.5'
                                  : ''
                              }`}
                            >
                              {renderParagraphWithHighlights(para, paperHighlights, (hlId) =>
                                onRemoveHighlight(hlId, paper.id),
                              )}
                            </p>
                          )
                        })}
                      </div>
                    </section>
                  ))}
                </div>

                {/* Published Clinical Figures Extracted from NIH PMC */}
                {manuscript && manuscript.figures.length > 0 && (
                  <section
                    id="reader-figures"
                    className="space-y-4 pt-6 border-t border-current/10"
                  >
                    <h2 className="font-editorial text-2xl sm:text-3xl font-semibold">
                      Clinical Figures ({manuscript.figures.length})
                    </h2>
                    <div className="grid grid-cols-1 gap-5">
                      {manuscript.figures.map((fig, idx) => (
                        <figure
                          key={idx}
                          className={`rounded-2xl ${surf.card} border ${surf.border} p-4 space-y-3`}
                        >
                          <img
                            src={fig.url}
                            alt={fig.label}
                            loading="lazy"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none'
                            }}
                            className="max-h-[480px] mx-auto object-contain rounded-lg bg-white p-2"
                          />
                          <figcaption className={`text-xs ${surf.muted} leading-relaxed`}>
                            <strong className={surf.fg}>{fig.label}.</strong> {fig.caption}
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  </section>
                )}

                {/* Collapsible References Bibliography */}
                {manuscript && manuscript.references.length > 0 && (
                  <section id="reader-references" className="pt-6 border-t border-current/10">
                    <button
                      type="button"
                      onClick={() => setShowRefs((v) => !v)}
                      className="w-full flex items-center justify-between py-2 text-left"
                    >
                      <h2 className="font-editorial text-2xl font-semibold">
                        References ({manuscript.references.length})
                      </h2>
                      {showRefs ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>

                    {showRefs && (
                      <ol className={`mt-4 space-y-2.5 text-xs ${surf.muted} list-decimal pl-5`}>
                        {manuscript.references.map((ref, idx) => (
                          <li key={idx} className="leading-relaxed">
                            {ref}
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>
                )}

                {/* Related Full-Text Articles */}
                {relatedPapers.length > 0 && onSelectPaper && (
                  <section className="pt-6 border-t border-current/10 space-y-3">
                    <h2 className="font-editorial text-2xl font-semibold">
                      Related in {paper.specialty}
                    </h2>
                    <div className="space-y-2">
                      {relatedPapers.map((rel) => (
                        <button
                          key={rel.id}
                          type="button"
                          onClick={() => {
                            clioAudio.playClick()
                            onSelectPaper(rel)
                          }}
                          className={`w-full text-left rounded-2xl ${surf.card} border ${surf.border} px-4 py-3 hover:opacity-85 transition-opacity`}
                        >
                          <div className={`font-mono text-[11px] ${surf.muted}`}>
                            {rel.journal} · {rel.publishedDate}
                          </div>
                          <div className="font-editorial text-lg font-medium mt-0.5">
                            {rel.title}
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </div>
          </div>

          {/* Slide-Over Highlights & Bookmarks Drawer */}
          <AnimatePresence>
            {showHighlightsDrawer && (
              <motion.aside
                initial={{ x: 320, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: 320, opacity: 0 }}
                transition={{ duration: 0.2 }}
                className={`w-80 border-l ${surf.border} ${surf.card} p-5 overflow-y-auto space-y-4 shrink-0`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Highlighter className="w-4 h-4 text-[#C6A15B]" />
                    <h3 className="font-editorial text-xl font-semibold">Highlights</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowHighlightsDrawer(false)}
                    className={surf.muted}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {paperHighlights.length === 0 ? (
                  <p className={`text-xs ${surf.muted} leading-relaxed`}>
                    No highlights yet. Select any sentence or passage in the article to highlight
                    it in gold, crimson, or verdigris.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {paperHighlights.map((hl) => (
                      <div
                        key={hl.id}
                        className={`rounded-xl ${surf.bg} border ${surf.border} p-3 space-y-2`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              document
                                .getElementById(`reader-${hl.sectionId}`)
                                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                            }}
                            className="font-mono text-[10px] text-[#C6A15B] hover:underline truncate"
                          >
                            {hl.sectionHeading}
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveHighlight(hl.id, paper.id)}
                            title="Delete highlight"
                            className={`${surf.muted} hover:text-[#DF3655]`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                        <p className="text-xs leading-relaxed">“{hl.quote}”</p>
                      </div>
                    ))}
                  </div>
                )}
              </motion.aside>
            )}
          </AnimatePresence>
        </div>
      )}
    </motion.div>
  )
}
// Links come from outside sources: only allow plain http(s) URLs
function safeHttpUrl(value?: string): string {
  if (!value) return ''
  try {
    const u = new URL(value)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : ''
  } catch {
    return ''
  }
}

