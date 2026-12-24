import { useCallback, useEffect, useRef, useState } from 'react'
import { clioApi } from '../services/clioApi'
import { FullManuscript, MedicalPaper, VoiceOption } from '../types/paper'

export interface SpeechSegment {
  id: string
  sectionHeading: string
  text: string
}

function splitTextIntoFastChunks(paragraph: string, maxChars = 190): string[] {
  const clean = paragraph.replace(/^##\s+/, '').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  if (clean.length <= maxChars) return [clean]

  const sentences = clean.split(/(?<=[.!?])\s+/)
  const chunks: string[] = []
  let current = ''
  for (const s of sentences) {
    if (!s) continue
    if ((current + ' ' + s).trim().length <= maxChars) {
      current = current ? `${current} ${s}` : s
    } else {
      if (current) chunks.push(current)
      if (s.length > maxChars) {
        for (let i = 0; i < s.length; i += maxChars) {
          chunks.push(s.slice(i, i + maxChars))
        }
        current = ''
      } else {
        current = s
      }
    }
  }
  if (current) chunks.push(current)
  return chunks
}

export function buildSpeechSegments(
  paper: MedicalPaper,
  manuscript?: FullManuscript | null,
): SpeechSegment[] {
  const segments: SpeechSegment[] = [
    {
      id: `${paper.id}-intro`,
      sectionHeading: paper.journal,
      text: `${paper.title}. ${paper.journal}.`,
    },
  ]

  if (manuscript && manuscript.sections.length > 0) {
    manuscript.sections.forEach((sec, sIdx) => {
      sec.paragraphs.forEach((para, pIdx) => {
        if (para.startsWith('## ')) return
        const subChunks = splitTextIntoFastChunks(para, 190)
        subChunks.forEach((chunk, cIdx) => {
          segments.push({
            id: `${sec.id}-p${pIdx}-c${cIdx}`,
            sectionHeading: sec.heading || `Section ${sIdx + 1}`,
            text: chunk,
          })
        })
      })
    })
  } else if (paper.structuredAbstract && paper.structuredAbstract.length > 0) {
    paper.structuredAbstract.forEach((sec, idx) => {
      splitTextIntoFastChunks(`${sec.label}. ${sec.text}`, 190).forEach((chunk, cIdx) => {
        segments.push({
          id: `${paper.id}-abs-${idx}-${cIdx}`,
          sectionHeading: sec.label,
          text: chunk,
        })
      })
    })
  } else {
    splitTextIntoFastChunks(paper.abstract, 190).forEach((chunk, cIdx) => {
      segments.push({
        id: `${paper.id}-abs-${cIdx}`,
        sectionHeading: 'Abstract',
        text: chunk,
      })
    })
  }

  return segments
}

// Voices already on the person's device: no download. Neural ones (Edge "Natural",
// Google, Apple premium/enhanced) sound human; plain Windows voices are the robotic ones.
function deviceVoiceScore(v: SpeechSynthesisVoice): number {
  let score = 0
  if (/Natural|Neural|Premium|Enhanced/i.test(v.name)) score += 40
  if (/Online/i.test(v.name)) score += 20
  if (/^Google/i.test(v.name)) score += 25
  if (/^en[-_]US/i.test(v.lang)) score += 3
  else if (/^en[-_]GB/i.test(v.lang)) score += 2
  return score
}

function englishDeviceVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return []
  return window.speechSynthesis
    .getVoices()
    .filter((v) => /^en/i.test(v.lang))
    .sort((a, b) => deviceVoiceScore(b) - deviceVoiceScore(a))
}

function deviceVoiceLabel(v: SpeechSynthesisVoice): string {
  const name = v.name
    .replace(/^(Microsoft|Google|Apple)\s+/i, '')
    .replace(/\s*\(.*?\)\s*/g, ' ')
    .replace(/\s+-\s+English.*$/i, '')
    .replace(/\s+Online/i, '')
    .trim()
  const region = /GB/i.test(v.lang) ? 'UK' : /AU/i.test(v.lang) ? 'AU' : /IN/i.test(v.lang) ? 'IN' : /US/i.test(v.lang) ? 'US' : v.lang
  const quality = deviceVoiceScore(v) >= 20 ? 'Natural' : 'Standard'
  return `${name} · ${quality} · ${region}`
}

const DEVICE_PREFIX = 'sys:'

function findDeviceVoice(id: string): SpeechSynthesisVoice | null {
  const list = englishDeviceVoices()
  if (id.startsWith(DEVICE_PREFIX)) {
    const uri = id.slice(DEVICE_PREFIX.length)
    const match = list.find((v) => v.voiceURI === uri)
    if (match) return match
  }
  return list[0] || null
}

export function useReadAloud() {
  const [activePaper, setActivePaper] = useState<MedicalPaper | null>(null)
  const [segments, setSegments] = useState<SpeechSegment[]>([])
  const [currentIndex, setCurrentIndex] = useState<number>(0)
  const [isPlaying, setIsPlaying] = useState<boolean>(false)
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(false)
  const [voice, setVoice] = useState<string>(
    () => {
      const saved = localStorage.getItem('clio_reader_voice')
      return saved && saved.startsWith(DEVICE_PREFIX) ? saved : ''
    },
  )
  const [speed, setSpeed] = useState<number>(
    () => Number(localStorage.getItem('clio_reader_speed')) || 1.0,
  )
  const playSessionRef = useRef<number>(0)
  const segmentsRef = useRef<SpeechSegment[]>([])
  useEffect(() => {
    segmentsRef.current = segments
  }, [segments])

  // The full text often arrives after playback has started on the abstract.
  // Continue with the longer list for the same paper so listening goes past the abstract.
  const latestSegmentsFor = (segList: SpeechSegment[]): SpeechSegment[] => {
    const latest = segmentsRef.current
    return latest.length > segList.length && latest[0]?.id === segList[0]?.id ? latest : segList
  }

  useEffect(() => {
    localStorage.setItem('clio_reader_voice', voice)
  }, [voice])

  useEffect(() => {
    localStorage.setItem('clio_reader_speed', String(speed))
  }, [speed])


  // Read aloud with the voices built into the browser / operating system: nothing to download.
  const [deviceVoices, setDeviceVoices] = useState<VoiceOption[]>([])
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    const load = () =>
      setDeviceVoices(
        englishDeviceVoices().map((v) => ({ id: DEVICE_PREFIX + v.voiceURI, name: deviceVoiceLabel(v), lang: v.lang })),
      )
    load()
    window.speechSynthesis.addEventListener('voiceschanged', load)
    // Chrome fills its voice list late and sometimes never fires voiceschanged
    const retry = window.setTimeout(load, 1200)
    return () => {
      window.clearTimeout(retry)
      window.speechSynthesis.removeEventListener('voiceschanged', load)
    }
  }, [])

  // Chrome garbage-collects an utterance that nothing references and then never fires onend,
  // so playback silently stops: keep the current one alive here.
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null)
  const speakTimerRef = useRef<number | null>(null)

  const stopHardwarePlayback = useCallback(() => {
    if (speakTimerRef.current !== null) {
      window.clearTimeout(speakTimerRef.current)
      speakTimerRef.current = null
    }
    utteranceRef.current = null
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
  }, [])

  const playSegmentAtIndex = useCallback(
    (segList: SpeechSegment[], idx: number, v: string, sp: number, useDefaultVoice = false) => {
      stopHardwarePlayback()
      const seg = segList[idx]
      if (!seg || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setIsPlaying(false)
        return
      }

      const sessionId = ++playSessionRef.current
      setCurrentIndex(idx)
      setIsPlaying(true)
      setIsSynthesizing(false)

      const synth = window.speechSynthesis
      const utter = new SpeechSynthesisUtterance(seg.text)
      const chosen = useDefaultVoice ? null : findDeviceVoice(v)
      if (chosen) {
        utter.voice = chosen
        utter.lang = chosen.lang
      } else {
        utter.lang = 'en-US'
      }
      utter.rate = sp

      let finished = false
      utter.onend = () => {
        if (finished || playSessionRef.current !== sessionId) return
        finished = true
        const list = latestSegmentsFor(segList)
        if (idx + 1 < list.length) {
          playSegmentAtIndex(list, idx + 1, v, sp, useDefaultVoice)
        } else {
          setIsPlaying(false)
        }
      }
      utter.onerror = (event) => {
        if (finished || playSessionRef.current !== sessionId) return
        if (event.error === 'interrupted' || event.error === 'canceled') return
        finished = true
        // An online voice can fail (offline, blocked): retry this sentence with the default voice
        if (!useDefaultVoice) {
          playSegmentAtIndex(segList, idx, v, sp, true)
        } else {
          setIsPlaying(false)
        }
      }
      utteranceRef.current = utter

      // Chrome drops speak() called in the same tick as cancel(): give it a moment
      speakTimerRef.current = window.setTimeout(() => {
        speakTimerRef.current = null
        if (playSessionRef.current !== sessionId) return
        if (synth.paused) synth.resume()
        synth.speak(utter)
      }, 80)
    },
    [stopHardwarePlayback],
  )

  const playPaper = useCallback(
    async (
      paper: MedicalPaper,
      manuscript?: FullManuscript | null,
      startIndex = 0,
    ) => {
      if (activePaper?.id === paper.id && startIndex === 0 && segments.length > 0 && !manuscript) {
        if (isPlaying) {
          playSessionRef.current++
          stopHardwarePlayback()
          setIsPlaying(false)
          setIsSynthesizing(false)
          return
        }
        playSegmentAtIndex(segments, currentIndex, voice, speed)
        return
      }

      setActivePaper(paper)
      const initialSegments = buildSpeechSegments(paper, manuscript)
      setSegments(initialSegments)
      const safeIdx = Math.max(0, Math.min(initialSegments.length - 1, startIndex))
      playSegmentAtIndex(initialSegments, safeIdx, voice, speed)

      if (!manuscript) {
        clioApi
          .fetchPaperManuscript(paper.id)
          .then((res) => {
            const fullSegs = buildSpeechSegments(paper, res.manuscript)
            setSegments((prev) =>
              fullSegs.length > prev.length && prev[0]?.id === fullSegs[0]?.id ? fullSegs : prev,
            )
          })
          .catch(() => {})
      }
    },
    [
      activePaper?.id,
      currentIndex,
      isPlaying,
      playSegmentAtIndex,
      segments,
      speed,
      stopHardwarePlayback,
      voice,
    ],
  )

  const updateManuscriptSegments = useCallback(
    (paper: MedicalPaper, manuscript: FullManuscript) => {
      if (activePaper?.id !== paper.id) return
      const fullSegs = buildSpeechSegments(paper, manuscript)
      setSegments(fullSegs)
    },
    [activePaper?.id],
  )

  const togglePlayPause = useCallback(() => {
    if (!activePaper || segments.length === 0) return
    if (isPlaying) {
      playSessionRef.current++
      stopHardwarePlayback()
      setIsPlaying(false)
      setIsSynthesizing(false)
    } else {
      playSegmentAtIndex(segments, currentIndex, voice, speed)
    }
  }, [
    activePaper,
    currentIndex,
    isPlaying,
    playSegmentAtIndex,
    segments,
    speed,
    stopHardwarePlayback,
    voice,
  ])

  const jumpToSegment = useCallback(
    (idx: number) => {
      if (!segments.length) return
      const clamped = Math.max(0, Math.min(segments.length - 1, idx))
      playSegmentAtIndex(segments, clamped, voice, speed)
    },
    [playSegmentAtIndex, segments, speed, voice],
  )

  const changeVoice = useCallback(
    (nextVoice: string) => {
      setVoice(nextVoice)
      if (isPlaying && segments.length > 0) {
        playSegmentAtIndex(segments, currentIndex, nextVoice, speed)
      }
    },
    [currentIndex, isPlaying, playSegmentAtIndex, segments, speed],
  )

  const changeSpeed = useCallback(
    (nextSpeed: number) => {
      setSpeed(nextSpeed)
      if (isPlaying && segments.length > 0) {
        playSegmentAtIndex(segments, currentIndex, voice, nextSpeed)
      }
    },
    [currentIndex, isPlaying, playSegmentAtIndex, segments, voice],
  )

  const stop = useCallback(() => {
    playSessionRef.current++
    stopHardwarePlayback()
    setIsPlaying(false)
    setIsSynthesizing(false)
    setActivePaper(null)
    setSegments([])
    setCurrentIndex(0)
  }, [stopHardwarePlayback])

  useEffect(() => {
    return () => {
      stopHardwarePlayback()
    }
  }, [stopHardwarePlayback])

  const activeVoiceId = deviceVoices.some((o) => o.id === voice) ? voice : deviceVoices[0]?.id || voice

  return {
    activePaper,
    segments,
    currentIndex,
    currentSegment: segments[currentIndex] || null,
    isPlaying,
    isSynthesizing,
    voice: activeVoiceId,
    voices: deviceVoices,
    speed,
    playPaper,
    updateManuscriptSegments,
    togglePlayPause,
    nextSegment: () => jumpToSegment(currentIndex + 1),
    prevSegment: () => jumpToSegment(currentIndex - 1),
    jumpToSegment,
    changeVoice,
    changeSpeed,
    stop,
  }
}
