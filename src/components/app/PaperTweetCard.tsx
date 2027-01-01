import React, { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Bookmark,
  BookOpen,
  ChevronDown,
  Headphones,
  Heart,
  Loader2,
  MessageCircle,
  Pause,
  Repeat2,
} from 'lucide-react'
import { FullManuscript, LibraryShelf, MedicalPaper } from '../../types/paper'
import { clioApi } from '../../services/clioApi'
import { resolvePaperImage } from '../../utils/paperVisuals'
import { JournalAvatar } from '../shared/JournalLogo'
import { clioAudio } from '../../utils/audio'
import { paperParams, track } from '../../utils/analytics'

interface PaperTweetCardProps {
  paper: MedicalPaper
  isRead: boolean
  isSaved: boolean
  isQueued: boolean
  isSpeaking?: boolean
  isSynthesizing?: boolean
  isFocused?: boolean
  shelves: LibraryShelf[]
  onToggleRead: (paper: MedicalPaper) => void
  onToggleShelf: (paperId: string, shelfId: string) => void
  onToggleQueue: (paper: MedicalPaper) => void
  onToggleListen: (paper: MedicalPaper) => void
  onOpenReader: (paper: MedicalPaper) => void
  onOpenJournal?: (journal: string) => void
}

function formatTweetDate(isoDate: string): string {
  if (!isoDate) return 'Now'
  const d = new Date(isoDate)
  if (Number.isNaN(d.getTime())) return isoDate
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

type ThreadPost =
  | { kind: 'text'; heading?: string; text: string }
  | { kind: 'figure'; url: string; fallbackUrl?: string; caption: string; label: string }

const POST_LIMIT = 280
const SKIP_SECTION = /^(references?|acknowledg|funding|conflicts? of interest|competing interests|author contributions?|data availability|supplementary|abbreviations|ethics)/i

// Split text into tweet-sized posts on sentence boundaries
function splitIntoPosts(text: string, limit = POST_LIMIT): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  if (clean.length <= limit) return [clean]
  const sentences = clean.split(/(?<=[.!?])\s+(?=[A-Z0-9(“"])/)
  const posts: string[] = []
  let current = ''
  for (const sentence of sentences) {
    if ((current ? current + ' ' + sentence : sentence).length <= limit) {
      current = current ? current + ' ' + sentence : sentence
      continue
    }
    if (current) posts.push(current)
    if (sentence.length <= limit) {
      current = sentence
    } else {
      // A single very long sentence: break on word boundaries
      let rest = sentence
      while (rest.length > limit) {
        const cut = rest.lastIndexOf(' ', limit - 1)
        const at = cut > limit * 0.5 ? cut : limit - 1
        posts.push(rest.slice(0, at) + '…')
        rest = rest.slice(at).trim()
      }
      current = rest
    }
  }
  if (current) posts.push(current)
  return posts
}

// Quick thread from the abstract, shown instantly while the full paper loads
function buildAbstractThread(paper: MedicalPaper): ThreadPost[] {
  if (paper.structuredAbstract && paper.structuredAbstract.length >= 2) {
    return paper.structuredAbstract.flatMap((sec) =>
      splitIntoPosts(sec.text).map((text, i) => ({ kind: 'text' as const, heading: i === 0 ? sec.label : undefined, text })),
    )
  }
  const posts = splitIntoPosts(paper.tldr && paper.tldr.length > 25 ? `${paper.tldr} ${paper.abstract || ''}` : paper.abstract || '')
  return posts.map((text) => ({ kind: 'text' as const, text }))
}

// The whole paper as a thread: every section in order, with figures woven into the Results
function buildPaperThread(paper: MedicalPaper, manuscript: FullManuscript): ThreadPost[] {
  const posts: ThreadPost[] = []
  const figures = [...(manuscript.figures || [])]
  const pushFigure = () => {
    const fig = figures.shift()
    if (fig) posts.push({ kind: 'figure', url: fig.url, fallbackUrl: fig.fallbackUrl, caption: fig.caption, label: fig.label })
  }

  for (const section of manuscript.sections) {
    const heading = (section.heading || '').trim()
    if (SKIP_SECTION.test(heading)) continue
    const isResults = /result|finding/i.test(heading)
    let pendingHeading: string | undefined = heading || undefined
    let textInSection = 0

    for (const para of section.paragraphs) {
      if (para.startsWith('## ')) {
        pendingHeading = para.replace(/^##\s+/, '').trim()
        continue
      }
      for (const text of splitIntoPosts(para)) {
        posts.push({ kind: 'text', heading: pendingHeading, text })
        pendingHeading = undefined
        textInSection++
        if (isResults && textInSection % 2 === 0 && figures.length) pushFigure()
      }
    }
  }
  while (figures.length) pushFigure()

  return posts.length >= 3 ? posts : buildAbstractThread(paper)
}

export const PaperTweetCard: React.FC<PaperTweetCardProps> = ({
  paper,
  isRead,
  isSaved,
  isQueued,
  isSpeaking = false,
  isSynthesizing = false,
  isFocused = false,
  onToggleRead,
  onToggleShelf,
  onToggleQueue,
  onToggleListen,
  onOpenReader,
  onOpenJournal,
}) => {
  const [threadOpen, setThreadOpen] = useState(false)
  const [threadPosts, setThreadPosts] = useState<ThreadPost[] | null>(null)
  const [threadLoading, setThreadLoading] = useState(false)
  const [threadIsFull, setThreadIsFull] = useState(false)
  const [visiblePosts, setVisiblePosts] = useState(6)

  // Opening the thread shows the abstract at once, then swaps in the whole paper
  const openThread = () => {
    const next = !threadOpen
    setThreadOpen(next)
    if (next) track('open_thread', paperParams(paper))
    if (!next || threadIsFull || threadLoading) return
    if (!threadPosts) setThreadPosts(buildAbstractThread(paper))
    setThreadLoading(true)
    clioApi
      .fetchPaperManuscript(paper.id)
      .then((res) => {
        if (res.manuscript?.sections?.length) {
          setThreadPosts(buildPaperThread(paper, res.manuscript))
          setThreadIsFull(Boolean(res.manuscript.isFullText))
        }
      })
      .catch(() => {})
      .finally(() => setThreadLoading(false))
  }
  const { primary, fallback } = resolvePaperImage(paper)
  const [imgSrc, setImgSrc] = useState(primary)
  const cardRef = useRef<HTMLElement>(null)

  useEffect(() => {
    setImgSrc(primary)
  }, [primary])

  useEffect(() => {
    if (isFocused && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [isFocused])

  const isRealPaperFigure = imgSrc.startsWith('/api/figure')

  return (
    <article
      ref={cardRef}
      className={`group relative px-4 sm:px-5 pt-4 pb-3 border-b border-[var(--clio-border)] transition-colors ${
        isFocused
          ? 'bg-[var(--clio-surface-hover)] ring-1 ring-inset ring-[#C6A15B]/40'
          : 'hover:bg-[var(--clio-surface-hover)]'
      }`}
    >
      <div className="flex gap-3">
        {/* Left Avatar + Thread Spine */}
        <div className="flex flex-col items-center shrink-0">
          <button
            type="button"
            onClick={() => onOpenJournal?.(paper.journal)}
            aria-label={`Show all papers from ${paper.journal}`}
            title={`All papers from ${paper.journal}`}
            className="rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C6A15B]/60"
          >
            <JournalAvatar pluginId={paper.pluginId} abbrev={paper.journalAbbrev} />
          </button>
          {threadOpen && (
            <div className="w-[2px] flex-1 mt-1.5 bg-[var(--clio-border)] rounded-full" />
          )}
        </div>

        {/* Right Tweet Column: Journal Name -> Title -> Relevant Clinical Figure -> Pure Icons */}
        <div className="min-w-0 flex-1">
          {/* 1. Journal Name & Handle */}
          <div className="flex items-center gap-1.5 text-[14px] leading-tight">
            <button
              type="button"
              onClick={() => onOpenJournal?.(paper.journal)}
              title={`All papers from ${paper.journal}`}
              className="font-semibold text-[var(--clio-fg)] truncate hover:underline decoration-[var(--clio-gold)] underline-offset-2 text-left"
            >
              {paper.journal}
            </button>
            <span className="text-[13px] text-[var(--clio-subtle)] shrink-0">
              @{paper.journalAbbrev.toLowerCase()}
            </span>
            <span className="text-[var(--clio-subtle)] shrink-0">·</span>
            <span className="text-[13px] text-[var(--clio-muted)] shrink-0">
              {formatTweetDate(paper.publishedDate)}
            </span>
          </div>

          {/* 2. Paper Title */}
          <button
            type="button"
            onClick={() => {
              clioAudio.playClick()
              onOpenReader(paper)
            }}
            className="mt-1.5 text-left block w-full group/title"
          >
            <h3 className="font-editorial text-[20px] sm:text-[21.5px] font-medium text-[var(--clio-fg)] group-hover/title:text-[var(--clio-crimson-bright)] transition-colors leading-[1.28]">
              {paper.title}
            </h3>
          </button>

          {/* 3. Relevant Clinical Figure / Medical Illustration */}
          <button
            type="button"
            onClick={() => {
              clioAudio.playClick()
              onOpenReader(paper)
            }}
            className={`mt-3 block w-full overflow-hidden rounded-2xl border border-[var(--clio-border)] aspect-[16/9] relative group/img focus:outline-none ${
              isRealPaperFigure ? 'bg-[#F8F6F1] p-2' : 'bg-[var(--clio-surface)]'
            }`}
            aria-label={`Open full article: ${paper.title}`}
          >
            <img
              src={imgSrc}
              alt={paper.title}
              loading="lazy"
              onError={() => {
                if (imgSrc !== fallback) setImgSrc(fallback)
              }}
              className={`w-full h-full transition-transform duration-500 group-hover/img:scale-[1.015] ${
                isRealPaperFigure ? 'object-contain' : 'object-cover'
              }`}
            />
          </button>

          {/* 4. Icon-Only Twitter Action Bar (Zero text labels next to icons) */}
          <div className="mt-2 -mx-[9px] flex items-center justify-between">
            {/* Thread Toggle Icon */}
            <button
              type="button"
              onClick={() => {
                clioAudio.playClick()
                openThread()
              }}
              aria-label={threadOpen ? 'Hide thread' : 'Read the paper as a thread'}
              aria-expanded={threadOpen}
              title={threadOpen ? 'Hide thread' : 'Read the paper as a thread'}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                threadOpen
                  ? 'text-[var(--clio-gold)] bg-[#C6A15B]/15'
                  : 'text-[var(--clio-muted)] hover:text-[var(--clio-gold)] hover:bg-[#C6A15B]/10'
              }`}
            >
              <MessageCircle className="w-[18px] h-[18px]" />
            </button>

            {/* Repost / Up Next Queue Icon */}
            <button
              type="button"
              onClick={() => {
                clioAudio.playClick()
                onToggleQueue(paper)
              }}
              aria-label={isQueued ? 'Remove from queue' : 'Add to queue'}
              title={isQueued ? 'Queued in Up Next' : 'Queue for Up Next'}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                isQueued
                  ? 'text-[var(--clio-verdigris)] bg-[#2F9E8F]/15'
                  : 'text-[var(--clio-muted)] hover:text-[var(--clio-verdigris)] hover:bg-[#2F9E8F]/10'
              }`}
            >
              <Repeat2 className="w-[18px] h-[18px]" />
            </button>

            {/* Heart / Read Stamp Icon */}
            <button
              type="button"
              onClick={() => {
                clioAudio.playSealStamp()
                onToggleRead(paper)
              }}
              aria-label={isRead ? 'Marked as read' : 'Mark as read'}
              title={isRead ? 'Recorded in Reading Ledger' : 'Mark as read'}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                isRead
                  ? 'text-[#DF3655] bg-[#B91C3C]/15'
                  : 'text-[var(--clio-muted)] hover:text-[#DF3655] hover:bg-[#B91C3C]/10'
              }`}
            >
              <Heart className={`w-[18px] h-[18px] ${isRead ? 'fill-current' : ''}`} />
            </button>

            {/* Listen Icon (Unbranded) */}
            <button
              type="button"
              onClick={() => {
                clioAudio.playClick()
                onToggleListen(paper)
              }}
              aria-label={isSpeaking ? 'Pause audio' : 'Listen to article'}
              title={isSpeaking ? 'Pause audio' : 'Listen'}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                isSpeaking
                  ? 'text-[var(--clio-crimson-bright)] bg-[#B91C3C]/18 ring-1 ring-[#B91C3C]/40'
                  : 'text-[var(--clio-muted)] hover:text-[var(--clio-gold)] hover:bg-[#C6A15B]/10'
              }`}
            >
              {isSpeaking && isSynthesizing ? (
                <Loader2 className="w-[18px] h-[18px] animate-spin" />
              ) : isSpeaking ? (
                <Pause className="w-[18px] h-[18px]" />
              ) : (
                <Headphones className="w-[18px] h-[18px]" />
              )}
            </button>

            {/* Bookmark + Full In-House Reader Icons */}
              <button
                type="button"
                onClick={() => {
                  clioAudio.playClick()
                  onToggleShelf(paper.id, 'saved')
                }}
                aria-label={isSaved ? 'Bookmarked' : 'Bookmark'}
                title={isSaved ? 'Bookmarked in Library' : 'Bookmark'}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                  isSaved
                    ? 'text-[var(--clio-gold)] bg-[#C6A15B]/15'
                    : 'text-[var(--clio-muted)] hover:text-[var(--clio-gold)] hover:bg-[#C6A15B]/10'
                }`}
              >
                <Bookmark className={`w-[18px] h-[18px] ${isSaved ? 'fill-current' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => {
                  clioAudio.playClick()
                  onOpenReader(paper)
                }}
                aria-label="Read full article"
                title="Read full article"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--clio-muted)] hover:text-[var(--clio-fg)] hover:bg-[var(--clio-surface-hover)] transition-colors"
              >
                <BookOpen className="w-[18px] h-[18px]" />
              </button>
          </div>
        </div>
      </div>

      {/* The paper as a thread: numbered posts that unfold a few at a time */}
      <AnimatePresence initial={false}>
        {threadOpen && threadPosts && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22 }}
            className="overflow-hidden"
          >
            <div className="pt-2">
              {threadPosts.slice(0, visiblePosts).map((post, idx, shown) => {
                const isLastShown = idx === shown.length - 1
                return (
                  <div key={idx} className="flex gap-3 pt-1.5">
                    <div className="w-10 flex flex-col items-center shrink-0">
                      <JournalAvatar pluginId={paper.pluginId} abbrev={paper.journalAbbrev} size="sm" />
                      {!isLastShown && (
                        <div className="w-[2px] flex-1 mt-1.5 bg-[var(--clio-border)] rounded-full min-h-[16px]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 pb-3">
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="font-semibold text-[var(--clio-fg)] truncate">{paper.journal}</span>
                        <span className="text-[var(--clio-subtle)] shrink-0">·</span>
                        <span className="font-mono text-[11px] text-[var(--clio-gold)] shrink-0">
                          {idx + 1}/{threadPosts.length}
                        </span>
                      </div>

                      {post.kind === 'text' ? (
                        <p className="mt-1 text-[14.5px] text-[var(--clio-fg)]/90 leading-[1.55]">
                          {post.heading && (
                            <span className="block mb-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--clio-crimson-bright)]">
                              {post.heading}
                            </span>
                          )}
                          {post.text}
                        </p>
                      ) : (
                        <figure className="mt-2">
                          <button
                            type="button"
                            onClick={() => onOpenReader(paper)}
                            className="block w-full overflow-hidden rounded-2xl border border-[var(--clio-border)] bg-[#F8F6F1] p-2"
                            aria-label={`Open ${post.label || 'figure'} in the reader`}
                          >
                            <img
                              src={post.url}
                              alt={post.caption || post.label}
                              loading="lazy"
                              onError={(e) => {
                                if (post.fallbackUrl && e.currentTarget.src !== post.fallbackUrl) e.currentTarget.src = post.fallbackUrl
                              }}
                              className="w-full max-h-[420px] object-contain"
                            />
                          </button>
                          {(post.label || post.caption) && (
                            <figcaption className="mt-1.5 text-[12.5px] text-[var(--clio-muted)] leading-snug line-clamp-3">
                              {post.label && <span className="font-semibold text-[var(--clio-fg)]/80">{post.label}. </span>}
                              {post.caption}
                            </figcaption>
                          )}
                        </figure>
                      )}
                    </div>
                  </div>
                )
              })}

              {/* Unfold more / status / read in full */}
              <div className="flex flex-wrap items-center gap-2 pl-[52px] pb-3">
                {visiblePosts < threadPosts.length && (
                  <button
                    type="button"
                    onClick={() => {
                      clioAudio.playClick()
                      setVisiblePosts((n) => n + 8)
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[var(--clio-border)] text-xs font-medium text-[var(--clio-fg)] hover:bg-[var(--clio-surface-hover)] transition-colors"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>
                      Show more · {threadPosts.length - visiblePosts} left
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    clioAudio.playClick()
                    onOpenReader(paper)
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--clio-surface)] hover:border-[var(--clio-border-strong)] border border-[var(--clio-border)] text-xs font-medium text-[var(--clio-gold)] transition-colors"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Read the full paper</span>
                </button>
                {threadLoading && (
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--clio-muted)]">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Unrolling the full paper…
                  </span>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  )
}
