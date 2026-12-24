import React, { useEffect, useMemo, useRef, useState } from 'react'
import { motion, useScroll, useSpring, useTransform } from 'framer-motion'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Menu,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { CURATED_PAPERS } from '../../data/curatedPapers'
import { ResolvedTheme, ThemePreference } from '../../hooks/useTheme'
import { JournalPlugin, MedicalPaper, PluginId, ReadEntry } from '../../types/paper'
import { ClioMark } from '../shared/ClioMark'
import { JournalLogo } from '../shared/JournalLogo'
import { ThemeToggle } from '../shared/ThemeToggle'
import { clioAudio } from '../../utils/audio'

interface LandingPageProps {
  plugins: JournalPlugin[]
  /** Every archive Clio reads from (the carousel features only the core ones) */
  archiveCount: number
  onTogglePlugin: (id: PluginId) => void
  papers: MedicalPaper[]
  readPaperIds: Set<string>
  onToggleRead: (paper: MedicalPaper) => void
  ledger: ReadEntry[]
  dailyGoal: number
  themePreference: ThemePreference
  resolvedTheme: ResolvedTheme
  onThemeChange: (pref: ThemePreference) => void
  onEnterApp: (initialTab?: 'feed' | 'library' | 'plugins' | 'ledger') => void
}

const ROMANS = ['I', 'II', 'III', 'IV']
const FEED_FILTERS = ['All', 'Cardiology', 'Neurology', 'Oncology', 'Infectious Disease']

function toRoman(n: number): string {
  const table: [number, string][] = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
  let out = ''
  for (const [v, r] of table) while (n >= v) { out += r; n -= v }
  return out || '—'
}

// One short plain-language line for a folio: the TL;DR, else the opening of the abstract
function folioSummary(p: MedicalPaper): string {
  const raw = (p.tldr && p.tldr.length > 40 ? p.tldr : p.abstract || '').replace(/\s+/g, ' ').trim()
  if (raw.length <= 260) return raw
  const cut = raw.slice(0, 260)
  return cut.slice(0, cut.lastIndexOf(' ')) + '…'
}

export const LandingPage: React.FC<LandingPageProps> = ({
  plugins,
  archiveCount,
  onTogglePlugin,
  papers,
  readPaperIds,
  onToggleRead,
  ledger,
  dailyGoal,
  themePreference,
  resolvedTheme,
  onThemeChange,
  onEnterApp,
}) => {
  const isLight = resolvedTheme === 'light'

  const heroRef = useRef<HTMLElement>(null)
  const sec2Ref = useRef<HTMLElement>(null)
  const sec3Ref = useRef<HTMLElement>(null)
  const sec4Ref = useRef<HTMLElement>(null)
  const sec5Ref = useRef<HTMLElement>(null)

  const maskLayerRef = useRef<HTMLDivElement>(null)
  const haloRef = useRef<HTMLDivElement>(null)
  const dustCanvasRef = useRef<HTMLCanvasElement>(null)

  const [audioOn, setAudioOn] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [scrolledNav, setScrolledNav] = useState(false)
  const [scrollFeedSpec, setScrollFeedSpec] = useState('All')
  const [folioIdx, setFolioIdx] = useState(0)
  const [isNarrow, setIsNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches,
  )
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)')
    const onChange = () => setIsNarrow(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  const folioScrollRef = useRef<HTMLDivElement>(null)
  // Page the folio we are heading to, so rapid clicks queue up instead of being lost mid-animation
  const folioTargetRef = useRef(0)
  const turnFolio = (dir: 1 | -1) => {
    const el = folioScrollRef.current
    if (!el) return
    const count = el.querySelectorAll('article').length
    const target = Math.max(0, Math.min(count - 1, folioTargetRef.current + dir))
    if (target === folioTargetRef.current) return
    folioTargetRef.current = target
    clioAudio.playClick()
    el.scrollTo({ top: target * el.clientHeight, behavior: 'smooth' })
  }
  useEffect(() => {
    folioTargetRef.current = 0
    setFolioIdx(0)
    folioScrollRef.current?.scrollTo({ top: 0 })
  }, [scrollFeedSpec])

  // Section III User-Controlled 3D Rotating Scrolls State
  const [rotationDeg, setRotationDeg] = useState(0)
  const targetRotRef = useRef(0)
  const currentRotRef = useRef(0)
  const velocityRef = useRef(0)
  const isDraggingRef = useRef(false)
  const dragStartXRef = useRef(0)
  const dragMovedRef = useRef(false)
  const [isDraggingUI, setIsDraggingUI] = useState(false)
  const [autoRotate, setAutoRotate] = useState(true)
  const autoRotateRef = useRef(true)
  const isHoveringCarouselRef = useRef(false)
  const [radiusPx, setRadiusPx] = useState(385)

  const activePluginsCount = plugins.filter((p) => p.enabled).length
  const stepAngle = 360 / Math.max(1, plugins.length)

  // =========================================================================
  // SEAMLESS SPRING-DAMPED SCROLL-ENLARGE CHOREOGRAPHY FOR ALL 5 SECTIONS
  // Previous section smoothly enlarges + blooms -> Voila, next section arrives!
  // Works seamlessly both scrolling down AND back up, zero jarring pop-ins!
  // =========================================================================
  const springCfg = { stiffness: 120, damping: 24, mass: 0.45 }

  // 1) Hero -> Section II: Hero enlarges into Clio's hand & turns into `clio-statue-turn.jpg`
  const { scrollYProgress: heroRaw } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  })
  const heroP = useSpring(heroRaw, springCfg)
  const heroScale = useTransform(heroP, [0, 1], [1, 1.38])
  const heroCopyOpacity = useTransform(heroP, [0, 0.45], [1, 0])
  const heroCopyY = useTransform(heroP, [0, 0.45], [0, -48])
  const heroBaseOpacity = useTransform(heroP, [0, 0.48, 0.85], [1, 0.45, 0])
  const heroBloomOpacity = useTransform(heroP, [0.25, 0.62, 0.98], [0, 0.72, 0])

  // 2) Section II (Marble-Hands Scroll): Unfurls cleanly on arrival -> Enlarges smoothly into Section III
  const { scrollYProgress: sec2Raw } = useScroll({
    target: sec2Ref,
    offset: ['start end', 'end start'],
  })
  const sec2P = useSpring(sec2Raw, springCfg)
  const sec2Scale = useTransform(sec2P, [0, 0.28, 0.7, 1], [0.86, 1, 1, 1.24])
  const sec2Opacity = useTransform(sec2P, [0, 0.22, 0.74, 1], [0.12, 1, 1, 0.14])
  // Marble hands glide smoothly apart as Section II enters (0 -> 0.28), stay 100% open while reading!
  const leftHandLeft = useTransform(sec2P, [0.02, 0.28], ['19.5%', '-0.25%'])
  const rightHandLeft = useTransform(sec2P, [0.02, 0.28], ['55.5%', '76.1%'])
  const parchClip = useTransform(sec2P, [0.02, 0.28], ['inset(0% 38% 0% 38%)', 'inset(0% 0% 0% 0%)'])
  const sec2Bloom = useTransform(sec2P, [0.7, 0.88, 1], [0, 0.65, 0])

  // 3) Section III (Open Archives): Emerges from Section II's enlargement -> Enlarges smoothly into Section IV
  const { scrollYProgress: sec3Raw } = useScroll({
    target: sec3Ref,
    offset: ['start end', 'end start'],
  })
  const sec3P = useSpring(sec3Raw, springCfg)
  const sec3Scale = useTransform(sec3P, [0, 0.28, 0.72, 1], [0.88, 1, 1, 1.24])
  const sec3Opacity = useTransform(sec3P, [0, 0.22, 0.76, 1], [0.1, 1, 1, 0.14])
  const sec3BgScale = useTransform(sec3P, [0, 0.5, 1], [1.18, 1, 1.28])
  const sec3RingScale = useTransform(sec3P, [0.7, 1], [0.65, 1.6])
  const sec3RingOpacity = useTransform(sec3P, [0.7, 0.86, 1], [0, 0.55, 0])

  // 4) Section IV (Tabula Medica Ledger): Medallion rotates upright on arrival -> Enlarges gently into Finale
  const { scrollYProgress: sec4Raw } = useScroll({
    target: sec4Ref,
    offset: ['start end', 'end start'],
  })
  const sec4P = useSpring(sec4Raw, springCfg)
  const sec4Scale = useTransform(sec4P, [0, 0.28, 0.74, 1], [0.88, 1, 1, 1.2])
  const sec4Opacity = useTransform(sec4P, [0, 0.22, 0.78, 1], [0.12, 1, 1, 0.18])
  const medallionRotate = useTransform(sec4P, [0, 0.35, 1], [-22, 0, 14])
  const sec4RippleScale = useTransform(sec4P, [0.72, 1], [0.5, 1.7])
  const sec4RippleOpacity = useTransform(sec4P, [0.72, 0.88, 1], [0, 0.52, 0])

  // 5) Section V (Finale Scroll + Quill CTA): Emerges smoothly into crisp focus
  const { scrollYProgress: sec5Raw } = useScroll({
    target: sec5Ref,
    offset: ['start end', 'center center'],
  })
  const sec5P = useSpring(sec5Raw, springCfg)
  const sec5Scale = useTransform(sec5P, [0, 1], [0.88, 1])
  const sec5Opacity = useTransform(sec5P, [0, 0.75], [0.15, 1])

  useEffect(() => {
    autoRotateRef.current = autoRotate
  }, [autoRotate])

  useEffect(() => {
    const onScroll = () => setScrolledNav(window.scrollY > 40)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const updateRadius = () => {
      if (window.innerWidth < 640) setRadiusPx(205)
      else if (window.innerWidth < 1024) setRadiusPx(295)
      else setRadiusPx(390)
    }
    updateRadius()
    window.addEventListener('resize', updateRadius)
    return () => window.removeEventListener('resize', updateRadius)
  }, [])

  // 60FPS Dual-Layer Spotlight Mask Reveal over Clio (Brain + Beating Heart + Arterial Vessels)
  useEffect(() => {
    const container = heroRef.current
    const maskEl = maskLayerRef.current
    const haloEl = haloRef.current
    if (!container || !maskEl || !haloEl) return

    let width = container.clientWidth
    let height = container.clientHeight
    let targetX = width * 0.74
    let targetY = height * 0.42
    let currentX = targetX
    let currentY = targetY
    let isHovered = false
    const baseRadius = width < 768 ? 135 : 215
    let rafId = 0

    const onResize = () => {
      width = container.clientWidth
      height = container.clientHeight
    }

    const onMouseMove = (e: MouseEvent) => {
      const rect = container.getBoundingClientRect()
      targetX = e.clientX - rect.left
      targetY = e.clientY - rect.top
      isHovered = true
    }

    const onMouseLeave = () => {
      isHovered = false
    }

    const onTouchMove = (e: TouchEvent) => {
      if (!e.touches.length) return
      const rect = container.getBoundingClientRect()
      targetX = e.touches[0].clientX - rect.left
      targetY = e.touches[0].clientY - rect.top
      isHovered = true
    }

    const animate = () => {
      const ease = isHovered ? 0.15 : 0.035
      if (!isHovered) {
        const t = Date.now() * 0.0008
        // Gentle idle orbit drifting directly between Clio's illuminated brain & beating heart
        targetX = width * 0.73 + Math.cos(t) * Math.min(48, width * 0.035)
        targetY = height * 0.40 + Math.sin(t * 0.95) * Math.min(185, height * 0.22)
      }

      currentX += (targetX - currentX) * ease
      currentY += (targetY - currentY) * ease

      const r = isHovered ? baseRadius : baseRadius * 0.92
      const maskStyle = `radial-gradient(circle ${r}px at ${currentX}px ${currentY}px, black 0%, rgba(0,0,0,0.95) 54%, rgba(0,0,0,0.34) 78%, transparent 100%)`
      maskEl.style.maskImage = maskStyle
      maskEl.style.webkitMaskImage = maskStyle

      haloEl.style.transform = `translate3d(${currentX - r}px, ${currentY - r}px, 0)`
      haloEl.style.width = `${r * 2}px`
      haloEl.style.height = `${r * 2}px`
      haloEl.style.opacity = isHovered ? '0.68' : '0.28'

      rafId = requestAnimationFrame(animate)
    }

    window.addEventListener('resize', onResize)
    container.addEventListener('mousemove', onMouseMove)
    container.addEventListener('mouseleave', onMouseLeave)
    container.addEventListener('touchmove', onTouchMove, { passive: true })
    rafId = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(rafId)
      window.removeEventListener('resize', onResize)
      container.removeEventListener('mousemove', onMouseMove)
      container.removeEventListener('mouseleave', onMouseLeave)
      container.removeEventListener('touchmove', onTouchMove)
    }
  }, [])

  // Ambient drifting gold & crimson dust motes in Hero
  useEffect(() => {
    const canvas = dustCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let w = (canvas.width = window.innerWidth)
    let h = (canvas.height = window.innerHeight)

    const motes = Array.from({ length: 30 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: Math.random() * 1.3 + 0.35,
      vx: (Math.random() - 0.5) * 0.16,
      vy: -(Math.random() * 0.2 + 0.06),
      alpha: Math.random() * 0.34 + 0.08,
      crimson: Math.random() > 0.62,
    }))

    let rafId = 0
    const onResize = () => {
      w = canvas.width = window.innerWidth
      h = canvas.height = window.innerHeight
    }

    const render = () => {
      ctx.clearRect(0, 0, w, h)
      for (const m of motes) {
        m.x += m.vx
        m.y += m.vy
        if (m.y < -10) {
          m.y = h + 10
          m.x = Math.random() * w
        }
        if (m.x < -10) m.x = w + 10
        if (m.x > w + 10) m.x = -10
        ctx.beginPath()
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2)
        ctx.fillStyle = m.crimson
          ? `rgba(223, 54, 85, ${m.alpha})`
          : `rgba(198, 161, 91, ${m.alpha})`
        ctx.fill()
      }
      rafId = requestAnimationFrame(render)
    }

    window.addEventListener('resize', onResize)
    rafId = requestAnimationFrame(render)
    return () => {
      cancelAnimationFrame(rafId)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  // Smooth 60FPS Carousel Rotation with User Drag Momentum
  useEffect(() => {
    let rafId = 0
    const tick = () => {
      if (!isDraggingRef.current) {
        if (Math.abs(velocityRef.current) > 0.02) {
          targetRotRef.current += velocityRef.current
          velocityRef.current *= 0.93
        } else if (autoRotateRef.current && !isHoveringCarouselRef.current) {
          targetRotRef.current -= 0.11
        }
      }
      currentRotRef.current += (targetRotRef.current - currentRotRef.current) * 0.1
      setRotationDeg(currentRotRef.current)
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [])

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    isDraggingRef.current = true
    dragMovedRef.current = false
    dragStartXRef.current = e.clientX
    velocityRef.current = 0
    setIsDraggingUI(true)
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return
    const dx = e.clientX - dragStartXRef.current
    if (Math.abs(dx) > 4) dragMovedRef.current = true
    dragStartXRef.current = e.clientX
    const deltaDeg = dx * 0.34
    targetRotRef.current += deltaDeg
    velocityRef.current = deltaDeg * 0.85
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return
    isDraggingRef.current = false
    setIsDraggingUI(false)
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      // ignore
    }
  }

  const stepCarousel = (direction: 1 | -1) => {
    clioAudio.playClick()
    velocityRef.current = 0
    targetRotRef.current += direction * stepAngle
  }

  const focusJournalIndex = (idx: number) => {
    const desired = -idx * stepAngle
    const current = targetRotRef.current
    const diff = (((desired - current) % 360) + 540) % 360 - 180
    if (Math.abs(diff) < 12) {
      clioAudio.playSealStamp()
      onTogglePlugin(plugins[idx].id)
      return
    }
    clioAudio.playClick()
    velocityRef.current = 0
    targetRotRef.current = current + diff
  }

  const scrollToSection = (id: string) => {
    clioAudio.playClick()
    setMobileMenuOpen(false)
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
  }

  const scrollFeedPapers = useMemo(() => {
    const pool = papers.length >= 4 ? papers : CURATED_PAPERS
    const filtered =
      scrollFeedSpec === 'All'
        ? pool
        : pool.filter((p) => p.specialty.toLowerCase() === scrollFeedSpec.toLowerCase())
    return (filtered.length ? filtered : CURATED_PAPERS).slice(0, 8)
  }, [papers, scrollFeedSpec])

  const readCount = ledger.length
  const totalMinutes = ledger.reduce((acc, e) => acc + e.readMinutes, 0)
  const uniqueJournals = new Set(ledger.map((l) => l.journal)).size
  const progressPct = Math.min(100, Math.round((readCount / Math.max(1, dailyGoal)) * 100))
  const ringRadius = 118
  const ringCircumference = 2 * Math.PI * ringRadius
  const ringOffset = ringCircumference - (progressPct / 100) * ringCircumference
  const frontIdx =
    ((Math.round(-rotationDeg / stepAngle) % plugins.length) + plugins.length) % plugins.length

  // Header floats over dark Hero at y=0, then adapts cleanly to Light/Dark mode when scrolled
  const headerOverDarkHero = !scrolledNav

  const folioBlock = (
                <div className={`absolute inset-0 z-20 flex flex-col text-[#18130E] ${isNarrow ? 'pl-[13%] pr-[9.5%] py-[3.5%]' : 'pl-[14.5%] pr-[10.5%] py-[4.5%]'}`}>
                  {/* Rubric line: specialties as inked words + folio counter */}
                  <div className="flex items-baseline justify-between gap-3 pb-[2%] border-b border-[#18130E]/15 shrink-0">
                    <nav aria-label="Filter folios by specialty" className="flex items-baseline gap-x-2 gap-y-0.5 flex-wrap font-editorial italic text-[clamp(10px,0.95vw,14px)] leading-tight">
                      {FEED_FILTERS.map((spec, i) => {
                        const active = scrollFeedSpec === spec
                        return (
                          <React.Fragment key={spec}>
                            {i > 0 && <span aria-hidden className="text-[#18130E]/25 not-italic">·</span>}
                            <button
                              onClick={() => {
                                clioAudio.playClick()
                                setScrollFeedSpec(spec)
                              }}
                              aria-pressed={active}
                              className={`transition-colors ${
                                active
                                  ? 'text-[#9E1832] underline decoration-[#9E1832]/50 underline-offset-[3px]'
                                  : 'text-[#4A3A2B] hover:text-[#9E1832]'
                              }`}
                            >
                              {spec === 'Infectious Disease' ? 'Infectious' : spec}
                            </button>
                          </React.Fragment>
                        )
                      })}
                    </nav>
                    <span className="font-editorial text-[clamp(10px,0.9vw,13px)] text-[#6B5640] shrink-0 tabular-nums">
                      Folio {toRoman(folioIdx + 1)} <span className="text-[#18130E]/35">of</span> {toRoman(scrollFeedPapers.length)}
                    </span>
                  </div>

                  <div
                    ref={folioScrollRef}
                    onScroll={(e) => {
                      const el = e.currentTarget
                      const h = Math.max(1, el.clientHeight)
                      const idx = Math.round(el.scrollTop / h)
                      if (idx !== folioIdx) setFolioIdx(idx)
                      // Settled on a page (also after manual wheel/touch scrolling): sync the target
                      if (Math.abs(el.scrollTop - idx * h) < 2) folioTargetRef.current = idx
                    }}
                    tabIndex={0}
                    aria-label="Paper folios. Use arrow keys to turn pages."
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                        e.preventDefault()
                        turnFolio(1)
                      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                        e.preventDefault()
                        turnFolio(-1)
                      }
                    }}
                    className="flex-1 min-h-0 overflow-y-auto snap-y snap-mandatory no-scrollbar focus:outline-none"
                  >
                    {scrollFeedPapers.map((paper) => {
                      const isRead = readPaperIds.has(paper.id)
                      const year = (paper.publishedDate || '').slice(0, 4)
                      const summary = folioSummary(paper)
                      return (
                        <article
                          key={paper.id}
                          className="h-full snap-start flex flex-col justify-center gap-[3%] py-[2%]"
                        >
                          <p className="font-sans uppercase tracking-[0.16em] text-[clamp(8.5px,0.72vw,11px)] font-semibold text-[#9E1832] truncate">
                            {paper.journal}
                            {year && <span className="text-[#6B5640] font-medium"> · {year}</span>}
                          </p>

                          <h3 className="font-editorial font-semibold text-[#140F0B] leading-[1.15] text-[clamp(14px,1.65vw,26px)] line-clamp-3">
                            {paper.title}
                          </h3>

                          {summary && (
                            <p className="hidden sm:block font-editorial text-[clamp(11px,1.02vw,15.5px)] leading-[1.5] text-[#2B221A] line-clamp-4 first-letter:float-left first-letter:font-semibold first-letter:text-[#9E1832] first-letter:text-[2.6em] first-letter:leading-[0.85] first-letter:mr-1.5 first-letter:mt-0.5">
                              {summary}
                            </p>
                          )}

                          <div className="flex items-center justify-between gap-3 pt-[1%]">
                            <span className="font-editorial italic text-[clamp(9.5px,0.85vw,13px)] text-[#5C4A38] truncate">
                              {paper.evidenceLevel}
                              {paper.sampleSize ? ` · ${paper.sampleSize}` : ''}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                onClick={() => {
                                  clioAudio.playSealStamp()
                                  onToggleRead(paper)
                                }}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[clamp(9px,0.75vw,11px)] font-medium transition-all border ${
                                  isRead
                                    ? 'wax-seal border-[#E5C88B]/50 text-[#F4EFE6]'
                                    : 'border-[#18130E]/25 text-[#18130E] hover:border-[#9E1832] hover:text-[#9E1832]'
                                }`}
                              >
                                <Check className="w-3 h-3" />
                                <span>{isRead ? 'Sealed' : 'Mark read'}</span>
                              </button>
                              <button
                                onClick={() => {
                                  clioAudio.playSealStamp()
                                  onEnterApp('feed')
                                }}
                                className="font-editorial italic text-[clamp(10px,0.9vw,13.5px)] text-[#9E1832] hover:underline underline-offset-2"
                              >
                                Read in full
                              </button>
                            </div>
                          </div>
                        </article>
                      )
                    })}
                  </div>

                  {/* Page turning */}
                  <div className="flex items-center justify-between pt-[1.5%] border-t border-[#18130E]/15 shrink-0">
                    <button
                      onClick={() => turnFolio(-1)}
                      disabled={folioIdx <= 0}
                      aria-label="Previous folio"
                      className="w-7 h-7 rounded-full flex items-center justify-center text-[#4A3A2B] hover:bg-[#18130E]/[0.07] disabled:opacity-25"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <div className="flex items-center gap-1.5" aria-hidden>
                      {scrollFeedPapers.map((p, i) => (
                        <span
                          key={p.id}
                          className={`h-1.5 rounded-full transition-all duration-300 ${
                            i === folioIdx ? 'w-4 bg-[#9E1832]' : 'w-1.5 bg-[#18130E]/20'
                          }`}
                        />
                      ))}
                    </div>
                    <button
                      onClick={() => turnFolio(1)}
                      disabled={folioIdx >= scrollFeedPapers.length - 1}
                      aria-label="Next folio"
                      className="w-7 h-7 rounded-full flex items-center justify-center text-[#4A3A2B] hover:bg-[#18130E]/[0.07] disabled:opacity-25"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
  )

  return (
    <div className="bg-[var(--clio-bg)] text-[var(--clio-fg)] min-h-screen overflow-x-clip transition-colors duration-300">
      {/* ============================================================
          UNIFORM STICKY HEADER — Refined Title Case + Light/Dark/System
          ============================================================ */}
      <header
        className={`fixed top-0 inset-x-0 z-50 transition-all duration-300 ${
          scrolledNav
            ? 'bg-[var(--clio-header-scrolled)] backdrop-blur-xl border-b border-[var(--clio-border)] py-3'
            : 'bg-transparent py-5'
        }`}
      >
        <div className="max-w-[1440px] mx-auto px-6 md:px-10 flex items-center justify-between gap-3">
          <button
            onClick={() => scrollToSection('hero')}
            className="flex items-center gap-3 group focus:outline-none"
          >
            <ClioMark className="w-10 h-10 transition-transform duration-700 group-hover:scale-105" />
            <span
              className={`font-editorial text-2xl font-semibold tracking-[0.06em] ${
                headerOverDarkHero ? 'text-[#F4EFE6]' : 'text-[var(--clio-fg)]'
              }`}
            >
              Clio
            </span>
          </button>

          <nav
            className={`hidden md:flex items-center gap-1 rounded-full px-2 py-1.5 border backdrop-blur-xl transition-colors ${
              headerOverDarkHero
                ? 'bg-black/65 border-white/10'
                : 'bg-[var(--clio-capsule)] border-[var(--clio-border)]'
            }`}
          >
            {[
              { label: 'Muse', id: 'hero' },
              { label: 'Scroll', id: 'section-scroll' },
              { label: 'Archives', id: 'section-archives' },
              { label: 'Ledger', id: 'section-ledger' },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => scrollToSection(item.id)}
                className={`px-4 py-1.5 rounded-full text-xs font-medium tracking-[0.04em] transition-colors ${
                  headerOverDarkHero
                    ? 'text-[#F4EFE6]/75 hover:text-[#F4EFE6] hover:bg-white/[0.07]'
                    : 'text-[var(--clio-muted)] hover:text-[var(--clio-fg)] hover:bg-[var(--clio-surface-hover)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            {/* Light / Dark / System Mode Switcher */}
            <ThemeToggle
              preference={themePreference}
              onChange={onThemeChange}
              forceDarkChrome={headerOverDarkHero}
            />

            <button
              onClick={() => setAudioOn(clioAudio.toggle())}
              aria-label="Toggle audio"
              className={`w-9 h-9 rounded-full border backdrop-blur-md flex items-center justify-center transition-colors ${
                headerOverDarkHero
                  ? audioOn
                    ? 'bg-black/60 border-[#C6A15B]/50 text-[#E5C88B]'
                    : 'bg-black/60 border-white/15 text-[#F4EFE6]/65 hover:text-[#F4EFE6]'
                  : audioOn
                    ? 'bg-[var(--clio-glass)] border-[var(--clio-gold-dim)] text-[var(--clio-gold)]'
                    : 'bg-[var(--clio-glass)] border-[var(--clio-border)] text-[var(--clio-muted)] hover:text-[var(--clio-fg)]'
              }`}
            >
              {audioOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              onClick={() => {
                clioAudio.playSealStamp()
                onEnterApp('feed')
              }}
              className={`hidden md:inline-flex items-center justify-center rounded-full text-xs font-semibold tracking-[0.03em] px-5 py-2.5 transition-all duration-300 hover:-translate-y-0.5 ${
                headerOverDarkHero || !isLight
                  ? 'bg-[#F4EFE6] hover:bg-[#B91C3C] hover:text-[#F4EFE6] text-[#171310]'
                  : 'bg-[#18130E] hover:bg-[#9E1832] text-[#F4EFE6]'
              }`}
            >
              <span>Open Feed</span>
            </button>

            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle menu"
              className={`md:hidden w-9 h-9 rounded-full border flex items-center justify-center ${
                headerOverDarkHero
                  ? 'bg-black/60 border-white/15 text-[#F4EFE6]'
                  : 'bg-[var(--clio-glass)] border-[var(--clio-border)] text-[var(--clio-fg)]'
              }`}
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {mobileMenuOpen && (
        <div className="fixed inset-x-4 top-20 z-50 rounded-2xl clio-capsule p-5 md:hidden">
          <div className="grid grid-cols-2 gap-2 mb-4">
            {[
              { label: 'Muse', id: 'hero' },
              { label: 'Scroll', id: 'section-scroll' },
              { label: 'Archives', id: 'section-archives' },
              { label: 'Ledger', id: 'section-ledger' },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => scrollToSection(item.id)}
                className="py-3 px-4 rounded-xl bg-[var(--clio-surface-hover)] text-left text-xs font-medium text-[var(--clio-fg)]"
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => {
              setMobileMenuOpen(false)
              onEnterApp('feed')
            }}
            className="w-full py-3 rounded-full bg-[#B91C3C] text-[#F4EFE6] text-xs font-semibold"
          >
            Open Clio Feed
          </button>
        </div>
      )}

      {/* ============================================================
          SECTION I: HERO — CLIO WITH BRAIN, BEATING HEART & VESSELS
          Smoothly enlarges & turns into `clio-statue-turn.jpg` as you scroll!
          ============================================================ */}
      <section
        id="hero"
        ref={heroRef}
        className="relative w-full h-screen min-h-[700px] bg-black overflow-hidden select-none"
      >
        {/* Base + Anatomical Reveal Layer enlarging smoothly toward Clio's hand on scroll */}
        <motion.div
          style={{ scale: heroScale, opacity: heroBaseOpacity }}
          className="absolute inset-0 z-[1] origin-[74%_68%] pointer-events-none will-change-transform"
        >
          <img
            src="/assets/clio-statue-base.jpg"
            alt="Classical marble statue of Clio holding a rolled medical scroll"
            className="absolute inset-0 w-full h-full object-cover object-[72%_center] md:object-right opacity-85 md:opacity-100"
          />

          {/* Spotlight-Masked Anatomical Layer: Brain + Beating Heart + Arterial Vessels */}
          <div
            ref={maskLayerRef}
            className="absolute inset-0 z-[2] will-change-[mask-image]"
            style={{
              maskImage: 'radial-gradient(circle 215px at 74% 42%, black 0%, transparent 100%)',
              WebkitMaskImage:
                'radial-gradient(circle 215px at 74% 42%, black 0%, transparent 100%)',
            }}
          >
            <img
              src="/assets/clio-statue-reveal-anatomy.jpg"
              alt=""
              aria-hidden="true"
              className="w-full h-full object-cover object-[72%_center] md:object-right opacity-85 md:opacity-100"
            />
            {/* Live 72 BPM Lub-Dub Cardiac Pulse Synced Over Clio's Heart */}
            <div
              className="hidden md:block absolute animate-cardiac-beat rounded-full pointer-events-none"
              style={{
                right: '21.5%',
                top: '61.5%',
                width: '126px',
                height: '126px',
                background:
                  'radial-gradient(circle, rgba(223,54,85,0.58) 0%, rgba(185,28,60,0.28) 44%, transparent 72%)',
                mixBlendMode: 'screen',
              }}
            />
          </div>

          <div className="absolute inset-0 z-[3] bg-gradient-to-r from-black via-black/62 to-transparent md:w-[58%]" />
        </motion.div>


        {/* Warm Golden-Crimson Transition Bloom Bridging Hero -> Section II */}
        <motion.div
          style={{ opacity: heroBloomOpacity }}
          className="absolute inset-0 z-[6] pointer-events-none flex items-center justify-center"
        >
          <div className="w-[520px] h-[520px] rounded-full bg-[radial-gradient(circle,rgba(229,200,139,0.34)_0%,rgba(185,28,60,0.18)_42%,transparent_72%)] blur-[36px]" />
        </motion.div>

        {/* Seamless Bottom Edge Blend into Active Theme Canvas */}
        <div
          className="absolute inset-x-0 bottom-0 h-32 z-[7] pointer-events-none"
          style={{
            background: isLight
              ? 'linear-gradient(to top, #F6F1E7 0%, rgba(246,241,231,0) 100%)'
              : 'linear-gradient(to top, #000000 0%, rgba(0,0,0,0) 100%)',
          }}
        />

        <canvas ref={dustCanvasRef} className="absolute inset-0 z-[4] pointer-events-none" />

        <div
          ref={haloRef}
          className="absolute top-0 left-0 z-[5] rounded-full pointer-events-none transition-opacity duration-300"
          style={{
            border: '1px solid rgba(198, 161, 91, 0.32)',
            boxShadow:
              'inset 0 0 36px rgba(185, 28, 60, 0.14), 0 0 44px rgba(198, 161, 91, 0.1)',
          }}
        />

        {/* Hero Copy */}
        <motion.div
          style={{ opacity: heroCopyOpacity, y: heroCopyY }}
          className="relative z-20 h-full max-w-[1440px] mx-auto px-6 md:px-10 flex flex-col justify-center"
        >
          <div className="max-w-xl">
            <h1 className="font-editorial text-7xl sm:text-8xl xl:text-[7.25rem] font-medium leading-[0.9] tracking-[0.06em] text-[#F4EFE6] mb-5">
              Clio
            </h1>

            <p className="font-editorial text-2xl sm:text-4xl font-light text-[#F4EFE6]/85 tracking-wide mb-8">
              Doomscroll <span className="italic text-[#E5C88B]">real medicine.</span>
            </p>

            <div className="flex flex-wrap items-center gap-4">
              <button
                onClick={() => {
                  clioAudio.playSealStamp()
                  onEnterApp('feed')
                }}
                className="inline-flex items-center justify-center px-7 py-3.5 rounded-full bg-[#F4EFE6] hover:bg-[#B91C3C] hover:text-[#F4EFE6] text-[#171310] font-semibold text-xs tracking-[0.04em] transition-all duration-300 hover:-translate-y-0.5"
              >
                <span>Open Stream</span>
              </button>

              <button
                onClick={() => scrollToSection('section-scroll')}
                className="inline-flex items-center justify-center px-6 py-3.5 rounded-full bg-black/60 border border-white/15 backdrop-blur-md text-xs font-medium tracking-[0.04em] text-[#F4EFE6]/85 hover:text-[#E5C88B] hover:border-[#C6A15B]/45 transition-all"
              >
                <span>Unfurl Scroll</span>
              </button>
            </div>
          </div>

          <div className="absolute bottom-6 inset-x-6 md:inset-x-10 flex items-end justify-between pointer-events-none">
            <div className="font-mono text-[11px] text-[#F4EFE6]/45">
              {readCount} Read
            </div>
            <button
              onClick={() => scrollToSection('section-scroll')}
              aria-label="Scroll to Section II"
              className="pointer-events-auto flex flex-col items-center gap-2 group"
            >
              <div className="w-[22px] h-[36px] rounded-full border border-white/25 flex justify-center pt-1.5 group-hover:border-[#C6A15B]/75 transition-colors">
                <div className="w-1 h-2 rounded-full bg-[#C6A15B] animate-scroll-wheel" />
              </div>
            </button>
            <div className="font-sans text-xs text-[#E5C88B]/85 flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-[#B91C3C]" />
              <span>Move cursor over Clio</span>
            </div>
          </div>
        </motion.div>
      </section>

      {/* ============================================================
          SECTION II: REAL MARBLE-HANDS SCROLL + FULL SCROLLABLE FEED
          Unfurls seamlessly out of Hero's turning Clio -> Enlarges
          smoothly into Section III as you scroll past!
          ============================================================ */}
      <section
        id="section-scroll"
        ref={sec2Ref}
        className="relative md:min-h-screen py-14 md:py-20 px-3 sm:px-6 flex flex-col items-center justify-center overflow-hidden"
      >
        <motion.div
          style={{ scale: sec2Scale, opacity: sec2Opacity }}
          className="w-full flex flex-col items-center will-change-transform"
        >
          {/* Editorial Headline Cleanly ABOVE the Scroll */}
          <div className="text-center mb-6 md:mb-8 max-w-2xl">
            <h2 className="font-editorial text-[2.25rem] sm:text-5xl font-light tracking-wide text-[var(--clio-fg)] leading-[1.05]">
              Read medical papers{' '}
              <span className="italic text-[var(--clio-gold)]">as you doomscroll.</span>
            </h2>
          </div>

          {/* EXACT 16:9 REAL CARVED MARBLE-HANDS SCROLL (Framed cleanly as obsidian gallery plate in Light Mode!) */}
          <div
            style={{
              width: isNarrow ? '176vw' : 'min(96vw, 1380px, calc(76vh * 16 / 9))',
              aspectRatio: '16 / 9',
            }}
            className={`relative shrink-0 overflow-hidden transition-all duration-300 ${
              isLight
                ? 'rounded-[28px] bg-black shadow-[0_28px_80px_rgba(24,19,14,0.24)] ring-1 ring-[#18130E]/15'
                : 'bg-black'
            }`}
          >
            {/* Wide Antique Parchment overlapping generously behind BOTH ebony rollers */}
            <motion.div
              style={{
                left: '19.5%',
                width: '61%',
                top: '19.4%',
                height: '62.2%',
                clipPath: parchClip,
              }}
              className="absolute z-10 overflow-hidden"
            >
              <img
                src="/assets/scroll-parchment-wide.png"
                alt="Unfolded antique medical parchment scroll held by marble hands"
                className="w-full h-full object-fill pointer-events-none"
              />

              {/* Manuscript folios, written on the parchment the marble hands hold */}
              {folioBlock}
            </motion.div>

            {/* Left Carved Marble Hand + Ebony Roller */}
            <motion.img
              src="/assets/scroll-hand-left.png"
              alt="Carved marble left hand unrolling the scroll"
              style={{
                left: leftHandLeft,
                top: '6.1%',
                width: '27.9%',
                height: '87.1%',
              }}
              className="absolute z-20 object-fill pointer-events-none will-change-[left]"
            />

            {/* Right Carved Marble Hand + Ebony Roller */}
            <motion.img
              src="/assets/scroll-hand-right.png"
              alt="Carved marble right hand unrolling the scroll"
              style={{
                left: rightHandLeft,
                top: '4.7%',
                width: '23.3%',
                height: '89.6%',
              }}
              className="absolute z-20 object-fill pointer-events-none will-change-[left]"
            />
          </div>
        </motion.div>

        {/* Subtle Enlarging Aperture Bloom Bridging Section II -> Section III */}
        <motion.div
          style={{ opacity: sec2Bloom }}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-[radial-gradient(ellipse_55%_100%_at_50%_100%,rgba(198,161,91,0.22)_0%,rgba(185,28,60,0.1)_48%,transparent_80%)]"
        />
      </section>

      {/* ============================================================
          SECTION III: THE OPEN ARCHIVES
          Emerges out of Section II's enlargement -> Enlarges smoothly
          with expanding astrolabe ring into Section IV!
          ============================================================ */}
      <section
        id="section-archives"
        ref={sec3Ref}
        className="relative md:min-h-screen py-14 md:py-20 px-4 sm:px-8 flex flex-col justify-center overflow-hidden"
      >
        <motion.div
          style={{ scale: sec3Scale, opacity: sec3Opacity }}
          className={`relative max-w-[1380px] w-full mx-auto overflow-hidden will-change-transform ${
            isLight
              ? 'rounded-[32px] bg-black px-6 sm:px-10 py-14 shadow-[0_32px_90px_rgba(24,19,14,0.22)] ring-1 ring-[#18130E]/15 text-[#F4EFE6]'
              : 'px-2 sm:px-4'
          }`}
        >
          {/* Colonnade Backdrop scaling smoothly with scroll */}
          <motion.div
            style={{ scale: sec3BgScale }}
            className="absolute inset-0 pointer-events-none opacity-50 will-change-transform"
          >
            <img
              src="/assets/archive-colonnade-med.jpg"
              alt="Classical marble colonnade connected by crimson and gold threads"
              className="w-full h-full object-cover edge-fade-y"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/85 via-black/35 to-black/90" />
          </motion.div>

          <div className="relative z-10">
            <div className="flex flex-col items-center text-center md:text-left md:flex-row md:items-end justify-between gap-4 mb-6 md:mb-8">
              <div>
                <h2 className="font-editorial text-[2.25rem] sm:text-5xl font-light tracking-wide leading-[1.05] text-[#F4EFE6]">
                  {archiveCount > 0 ? `${archiveCount} ` : ""}Open{" "}
                  <span className="italic text-[#E5C88B]">Archives.</span>
                </h2>
              </div>

              <div className="flex items-center gap-2.5 self-center md:self-auto">
                <button
                  onClick={() => stepCarousel(1)}
                  aria-label="Rotate scrolls left"
                  className="w-10 h-10 rounded-full bg-black/60 border border-white/15 backdrop-blur-md flex items-center justify-center text-[#F4EFE6]/80 hover:text-[#E5C88B] hover:border-[#C6A15B]/50 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => {
                    clioAudio.playClick()
                    setAutoRotate((v) => !v)
                  }}
                  aria-label={autoRotate ? 'Pause rotation' : 'Resume rotation'}
                  className="w-10 h-10 rounded-full bg-black/60 border border-white/15 backdrop-blur-md flex items-center justify-center text-[#E5C88B] hover:border-[#C6A15B]/50 transition-colors"
                >
                  {autoRotate ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <button
                  onClick={() => stepCarousel(-1)}
                  aria-label="Rotate scrolls right"
                  className="w-10 h-10 rounded-full bg-black/60 border border-white/15 backdrop-blur-md flex items-center justify-center text-[#F4EFE6]/80 hover:text-[#E5C88B] hover:border-[#C6A15B]/50 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => {
                    clioAudio.playClick()
                    onEnterApp('plugins')
                  }}
                  className="ml-2 inline-flex items-center text-xs font-medium text-[#F4EFE6]/80 hover:text-[#E5C88B] transition-colors"
                >
                  <span>Manage Plugins</span>
                </button>
              </div>
            </div>

            {/* 3D User-Controlled Rotating Solid Rolled-Parchment Scrolls */}
            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onMouseEnter={() => {
                isHoveringCarouselRef.current = true
              }}
              onMouseLeave={() => {
                isHoveringCarouselRef.current = false
              }}
              style={{ perspective: '1400px', touchAction: 'pan-y' }}
              className={`relative w-full h-[380px] sm:h-[430px] flex items-center justify-center ${
                isDraggingUI ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              <div
                className="relative w-[225px] sm:w-[255px] h-[286px] sm:h-[324px]"
                style={{
                  transformStyle: 'preserve-3d',
                  transform: `rotateX(-3deg) rotateY(${rotationDeg}deg)`,
                }}
              >
                {plugins.map((plugin, idx) => {
                  const cardAngle = idx * stepAngle
                  const worldRad = ((cardAngle + rotationDeg) * Math.PI) / 180
                  const depthFactor = (Math.cos(worldRad) + 1) * 0.5
                  const brightness = 0.44 + depthFactor * 0.6

                  return (
                    <button
                      key={plugin.id}
                      type="button"
                      onClick={() => {
                        if (dragMovedRef.current) return
                        focusJournalIndex(idx)
                      }}
                      aria-label={plugin.name}
                      style={{
                        transform: `rotateY(${cardAngle}deg) translateZ(${radiusPx}px)`,
                        filter: `brightness(${plugin.enabled ? brightness : brightness * 0.52}) drop-shadow(0 28px 34px rgba(0,0,0,0.88))`,
                      }}
                      className="group absolute inset-0 flex flex-col items-center justify-center text-center focus:outline-none"
                    >
                      <img
                        src="/assets/journal-scroll-vertical.png"
                        alt=""
                        aria-hidden="true"
                        draggable={false}
                        className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
                      />
                      <div className="relative z-10 flex flex-col items-center justify-center px-9 py-10 pointer-events-none">
                        <JournalLogo
                          id={plugin.id}
                          className="w-24 h-20 sm:w-28 sm:h-22 mb-3.5 transition-transform duration-500 group-hover:scale-105"
                        />
                        <span className="font-editorial text-xl sm:text-[23px] font-semibold tracking-[0.02em] text-[#18130E] leading-tight">
                          {plugin.name}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="mt-6 flex flex-col sm:flex-row items-center justify-between gap-3">
              <span className="font-sans text-xs text-[#F4EFE6]/55">
                Drag or click any scroll to rotate
              </span>

              <div className="flex items-center gap-1.5">
                {plugins.map((p, idx) => {
                  const isFront = idx === frontIdx
                  return (
                    <button
                      key={p.id}
                      onClick={() => focusJournalIndex(idx)}
                      aria-label={`Focus ${p.name}`}
                      className={`h-1.5 rounded-full transition-all duration-300 ${
                        isFront ? 'w-7 bg-[#E5C88B]' : 'w-2 bg-white/25 hover:bg-white/50'
                      }`}
                    />
                  )
                })}
              </div>

              <button
                onClick={() => scrollToSection('section-ledger')}
                className="font-sans text-xs text-[#E5C88B]/85 hover:text-[#DF3655] transition-colors"
              >
                Reading Ledger
              </button>
            </div>
          </div>
        </motion.div>

        {/* Expanding Golden Astrolabe Ring Bridging Section III -> Section IV */}
        <motion.div
          style={{ scale: sec3RingScale, opacity: sec3RingOpacity }}
          className="pointer-events-none absolute left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 w-[260px] h-[260px] rounded-full border border-[#C6A15B]/55 shadow-[0_0_40px_rgba(198,161,91,0.25)]"
        />
      </section>

      {/* ============================================================
          SECTION IV: THE READING LEDGER (TABULA MEDICA)
          Emerges smoothly from Section III's golden ring -> Enlarges
          with arterial crimson ink ripple into Section V!
          ============================================================ */}
      <section
        id="section-ledger"
        ref={sec4Ref}
        className="relative py-14 md:py-20 px-5 md:px-10 max-w-[1140px] mx-auto overflow-hidden"
      >
        <motion.div
          style={{ scale: sec4Scale, opacity: sec4Opacity }}
          className="will-change-transform"
        >
          <div className="text-center mb-6 md:mb-8">
            <h2 className="font-editorial text-[2.25rem] sm:text-5xl font-light tracking-wide leading-[1.05] text-[var(--clio-fg)]">
              Every Journal <span className="italic text-[var(--clio-gold)]">Tracked.</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
            <div className="lg:col-span-5 flex flex-col items-center">
              <div className="relative w-[250px] h-[250px] sm:w-[290px] sm:h-[290px] flex items-center justify-center">
                <svg
                  className="absolute inset-0 w-full h-full z-10 pointer-events-none"
                  viewBox="0 0 280 280"
                >
                  <circle
                    cx="140"
                    cy="140"
                    r="134"
                    fill="none"
                    stroke={isLight ? 'rgba(142, 102, 40, 0.35)' : 'rgba(198, 161, 91, 0.24)'}
                    strokeWidth="1"
                  />
                  {Array.from({ length: 24 }).map((_, i) => {
                    const deg = i * 15
                    const major = i % 6 === 0
                    const r1 = major ? 126 : 130
                    const r2 = 134
                    const rad = ((deg - 90) * Math.PI) / 180
                    return (
                      <line
                        key={deg}
                        x1={140 + Math.cos(rad) * r1}
                        y1={140 + Math.sin(rad) * r1}
                        x2={140 + Math.cos(rad) * r2}
                        y2={140 + Math.sin(rad) * r2}
                        stroke={
                          major
                            ? isLight
                              ? 'rgba(142, 102, 40, 0.85)'
                              : 'rgba(229, 200, 139, 0.65)'
                            : isLight
                              ? 'rgba(142, 102, 40, 0.3)'
                              : 'rgba(198, 161, 91, 0.22)'
                        }
                        strokeWidth={major ? '1.4' : '0.8'}
                      />
                    )
                  })}
                  <circle
                    cx="140"
                    cy="140"
                    r={ringRadius}
                    fill="none"
                    stroke={isLight ? 'rgba(24, 19, 14, 0.12)' : 'rgba(244, 239, 230, 0.08)'}
                    strokeWidth="3"
                  />
                  <g transform="rotate(-90 140 140)">
                    <motion.circle
                      cx="140"
                      cy="140"
                      r={ringRadius}
                      fill="none"
                      stroke="#B91C3C"
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      animate={{ strokeDashoffset: ringOffset }}
                      transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
                      style={{ filter: 'drop-shadow(0 0 8px rgba(185,28,60,0.55))' }}
                    />
                  </g>
                </svg>

                <motion.div
                  style={{ rotate: medallionRotate }}
                  className="w-[180px] h-[180px] sm:w-[208px] sm:h-[208px] rounded-full overflow-hidden shadow-[0_20px_55px_rgba(0,0,0,0.45)]"
                >
                  <img
                    src="/assets/laurel-seal-med.jpg"
                    alt="Marble laurel medallion with crimson porphyry disc and golden Rod of Asclepius"
                    className="w-full h-full object-cover scale-105"
                  />
                </motion.div>
              </div>

              <div className="mt-6 flex items-center gap-6 sm:gap-8 text-center">
                <div>
                  <div className="font-editorial text-3xl font-medium text-[var(--clio-fg)]">
                    {readCount}
                  </div>
                  <div className="font-sans text-[11px] text-[var(--clio-gold)] mt-0.5">Sealed</div>
                </div>
                <span className="w-1.5 h-1.5 rotate-45 bg-[var(--clio-gold-dim)]/55" />
                <div>
                  <div className="font-editorial text-3xl font-medium text-[var(--clio-crimson-bright)]">
                    {progressPct}%
                  </div>
                  <div className="font-sans text-[11px] text-[var(--clio-gold)] mt-0.5">Daily Goal</div>
                </div>
                <span className="w-1.5 h-1.5 rotate-45 bg-[var(--clio-gold-dim)]/55" />
                <div>
                  <div className="font-editorial text-3xl font-medium text-[var(--clio-gold)]">
                    {uniqueJournals}
                  </div>
                  <div className="font-sans text-[11px] text-[var(--clio-gold)] mt-0.5">Journals</div>
                </div>
              </div>
            </div>

            {/* Compact Engraved Antique Parchment Reading Ledger */}
            <div className="lg:col-span-7 flex justify-center lg:justify-end">
              <div
                style={{
                  backgroundImage: 'url(/assets/parchment-card-bg.jpg)',
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                  boxShadow: isLight
                    ? '0 22px 60px rgba(24, 19, 14, 0.16), 0 0 0 1px rgba(142, 102, 40, 0.25)'
                    : '0 26px 75px rgba(0, 0, 0, 0.9)',
                }}
                className="relative w-full max-w-[540px] rounded-[4px] px-6 sm:px-8 py-5 sm:py-6 text-[#18130E]"
              >
                <div className="flex items-baseline justify-between gap-3 border-b border-[#18130E]/20 pb-2.5 mb-1">
                  <span className="font-editorial italic text-xl sm:text-2xl font-semibold text-[#18130E]">
                    Clinical Reading Ledger
                  </span>
                  <span className="font-mono text-[11px] text-[#5C4936]">
                    {totalMinutes}m logged
                  </span>
                </div>

                <div className="divide-y divide-[#18130E]/16">
                  {CURATED_PAPERS.slice(0, 4).map((paper, idx) => {
                    const isRead = readPaperIds.has(paper.id)
                    return (
                      <button
                        key={paper.id}
                        type="button"
                        onClick={() => {
                          clioAudio.playSealStamp()
                          onToggleRead(paper)
                        }}
                        className="group w-full text-left py-2.5 flex items-center justify-between gap-3 hover:bg-[#18130E]/[0.035] px-2 -mx-2 rounded transition-colors focus:outline-none"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-editorial text-sm font-semibold text-[#9E1832] w-5 shrink-0">
                            {ROMANS[idx]}.
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#6A533C]">
                              <span className="font-semibold text-[#18130E]">
                                {paper.journalAbbrev}
                              </span>
                              <span>·</span>
                              <span>{paper.specialty}</span>
                              <span>·</span>
                              <span>{paper.readMinutes}m</span>
                            </div>
                            <div
                              className={`font-editorial text-base sm:text-[17px] leading-snug truncate transition-colors ${
                                isRead
                                  ? 'text-[#18130E] font-semibold'
                                  : 'text-[#2D241C]/85 group-hover:text-[#18130E]'
                              }`}
                            >
                              {paper.title}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 pl-1">
                          {isRead ? (
                            <motion.span
                              initial={{ scale: 1.3, opacity: 0.4 }}
                              animate={{ scale: 1, opacity: 1 }}
                              transition={{ type: 'spring', stiffness: 360, damping: 20 }}
                              className="w-8 h-8 rounded-full wax-seal flex items-center justify-center text-[#F4EFE6] border border-[#E5C88B]/45"
                              title="Sealed as Read"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </motion.span>
                          ) : (
                            <span
                              className="w-8 h-8 rounded-full border border-dashed border-[#8E6B32]/55 flex items-center justify-center font-sans text-[10px] font-medium text-[#8E6B32] group-hover:border-[#9E1832] group-hover:text-[#9E1832] transition-colors"
                              title="Stamp as Read"
                            >
                              Seal
                            </span>
                          )}
                        </div>
                      </button>
                    )
                  })}
                </div>

                <div className="flex items-center justify-between pt-2.5 mt-1 border-t border-[#18130E]/20 font-sans text-[11px] text-[#5C4936]">
                  <span>Tap an entry to stamp your seal</span>
                  <button
                    onClick={() => {
                      clioAudio.playClick()
                      onEnterApp('ledger')
                    }}
                    className="text-[#9E1832] font-semibold hover:underline"
                  >
                    Full ledger
                  </button>
                </div>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Arterial-Crimson Ink Ripple Expanding Seamlessly into Finale Scroll & Quill */}
        <motion.div
          style={{ scale: sec4RippleScale, opacity: sec4RippleOpacity }}
          className="pointer-events-none absolute left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 w-[240px] h-[240px] rounded-full border-2 border-[#B91C3C]/50 shadow-[0_0_50px_rgba(185,28,60,0.3)]"
        />
      </section>

      {/* ============================================================
          SECTION V: FINALE CTA — SCULPTURAL SCROLL WITH QUILL & INKPOT
          ============================================================ */}
      <section
        id="section-cta"
        ref={sec5Ref}
        className="relative px-4 sm:px-8 py-14 md:py-20 flex flex-col items-center overflow-hidden"
      >
        <motion.div
          style={{
            scale: sec5Scale,
            opacity: sec5Opacity,
            width: isNarrow ? '168vw' : 'min(96vw, 1260px)',
            // the parchment's centre sits at 42.25% of the picture: nudge it to the screen's centre
            x: isNarrow ? '13vw' : 0,
            aspectRatio: '16 / 9',
          }}
          className={`relative shrink-0 overflow-hidden will-change-transform ${
            isLight
              ? 'rounded-[28px] bg-black shadow-[0_32px_90px_rgba(24,19,14,0.25)] ring-1 ring-[#18130E]/15'
              : ''
          }`}
        >
          <img
            src="/assets/cta-scroll-quill.jpg"
            alt="Antique unrolled scroll beside a carved marble inkpot filled with crimson ink and an ivory feather quill"
            className="w-full h-full object-fill pointer-events-none select-none"
          />

          <div
            style={{
              left: '19.5%',
              width: '45.5%',
              top: '21%',
              height: '58%',
            }}
            className="absolute z-10 flex flex-col items-center justify-center text-center px-[5%] text-[#18130E]"
          >
            <h2 className="font-editorial text-2xl sm:text-4xl lg:text-[46px] font-semibold leading-[1.06] text-[#15100C] mb-5 sm:mb-7">
              Enter the Living <span className="italic text-[#9E1832]">Archive.</span>
            </h2>

            <button
              onClick={() => {
                clioAudio.playSealStamp()
                onEnterApp('feed')
              }}
              className="inline-flex items-center justify-center px-7 sm:px-9 py-2.5 sm:py-3.5 rounded-full wax-seal border border-[#E5C88B]/45 text-[#F4EFE6] font-semibold text-xs tracking-[0.04em] transition-all duration-300 hover:-translate-y-0.5 hover:brightness-110"
            >
              <span>Launch Clio</span>
            </button>
          </div>
        </motion.div>
      </section>

      {/* ============================================================
          UNIFORM FOOTER — Refined Title Case + Theme Aware
          ============================================================ */}
      <footer className="border-t border-[var(--clio-border)] py-8 px-6 md:px-10">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between font-sans text-xs text-[var(--clio-muted)]">
          <span className="font-editorial text-base font-medium text-[var(--clio-fg)]">Clio</span>
          <span>2026</span>
        </div>
      </footer>
    </div>
  )
}
