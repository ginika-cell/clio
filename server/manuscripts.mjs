// Multi-Engine Full-Text Open-Access Manuscript & Real Clinical Figure Retriever
// Engines:
//   1. Europe PMC Full-Text JATS XML (ebi.ac.uk/europepmc/webservices/rest/{PMCID|PPRID}/fullTextXML)
//   2. NIH PubMed Central Article Page & CDN Blob Figure Extractor (pmc.ncbi.nlm.nih.gov/articles/{PMCID}/ -> cdn.ncbi.nlm.nih.gov/pmc/blobs/...)
//   3. NCBI E-utilities PMC XML (eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc)
//   4. PLOS Official Solr Full-Text `body` index (api.plos.org/search)
//   5. Live Open-Access Publisher / medRxiv Full-Text HTML Extractor

import { CONTACT_EMAIL } from './connectors.mjs'
import { cleanText } from './extractors.mjs'

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ClioMedicalReader/1.0'

async function fetchTextWithTimeout(url, timeoutMs = 16000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml,text/xml,application/json,*/*',
      },
      redirect: 'follow',
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.text()
  } finally {
    clearTimeout(timer)
  }
}

export function proxyFigureUrl(rawUrl) {
  if (!rawUrl) return ''
  if (rawUrl.startsWith('/api/figure?')) return rawUrl
  return `/api/figure?url=${encodeURIComponent(rawUrl)}`
}

function stripCitationsAndTags(xmlFragment) {
  if (!xmlFragment) return ''
  let s = xmlFragment
    .replace(/<xref[^>]*ref-type="bibr"[^>]*>([\s\S]*?)<\/xref>/gi, ' [$1]')
    .replace(
      /<(?:table-wrap|fig|supplementary-material)[\s\S]*?<\/(?:table-wrap|fig|supplementary-material)>/gi,
      ' ',
    )
    .replace(/<disp-formula[\s\S]*?<\/disp-formula>/gi, ' ')
  s = cleanText(s)
  s = s.replace(/\]\s*,\s*\[/g, ', ').replace(/\[\s+/g, '[').replace(/\s+\]/g, ']')
  return s.trim()
}

// Fetch real NIH PMC CDN blob figure URLs + captions directly from pmc.ncbi.nlm.nih.gov/articles/{PMCID}/
export async function extractPmcCdnFigures(pmcid) {
  if (!pmcid || !pmcid.startsWith('PMC')) return []
  try {
    const html = await fetchTextWithTimeout(`https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`, 12000)
    const figures = []
    const seenUrls = new Set()

    // Extract <figure> blocks with CDN blob image URLs and captions
    const figBlocks = [...html.matchAll(/<figure\b[^>]*>([\s\S]*?)<\/figure>/gi)]
    for (const m of figBlocks) {
      if (figures.length >= 10) break
      const block = m[1]
      const imgMatch = block.match(/https:\/\/cdn\.ncbi\.nlm\.nih\.gov\/pmc\/blobs\/[a-zA-Z0-9._/-]+\.(?:webp|jpg|jpeg|png|gif)/i)
      if (!imgMatch) continue
      const cdnUrl = imgMatch[0]
      // Skip tiny icon/equation graphics
      if (/\/eqn|inline|logo/i.test(cdnUrl)) continue
      if (seenUrls.has(cdnUrl)) continue
      seenUrls.add(cdnUrl)

      const capMatch = block.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i)
      const titleMatch = block.match(/<(?:h[3-5]|strong)[^>]*>([\s\S]*?)<\/(?:h[3-5]|strong)>/i)
      const label = titleMatch ? cleanText(titleMatch[1]).replace(/\.$/, '') : `Figure ${figures.length + 1}`
      const caption = capMatch ? cleanText(capMatch[1]) : ''

      figures.push({
        label: label.length <= 48 ? label : `Figure ${figures.length + 1}`,
        caption,
        url: proxyFigureUrl(cdnUrl),
        rawUrl: cdnUrl,
      })
    }

    // Fallback: scan any remaining cdn.ncbi.nlm.nih.gov/pmc/blobs figure images (g001, fig1, etc.)
    if (figures.length === 0) {
      const allBlobs = [
        ...html.matchAll(
          /https:\/\/cdn\.ncbi\.nlm\.nih\.gov\/pmc\/blobs\/[a-zA-Z0-9._/-]+\.(?:webp|jpg|jpeg|png)/gi,
        ),
      ].map((x) => x[0])

      for (const cdnUrl of allBlobs) {
        if (figures.length >= 6) break
        if (/eqn|inline|math|icon|thumb/i.test(cdnUrl)) continue
        if (seenUrls.has(cdnUrl)) continue
        seenUrls.add(cdnUrl)
        figures.push({
          label: `Figure ${figures.length + 1}`,
          caption: '',
          url: proxyFigureUrl(cdnUrl),
          rawUrl: cdnUrl,
        })
      }
    }

    return figures
  } catch {
    return []
  }
}

function extractReferencesFromJats(jatsXml) {
  const refs = []
  const refBlocks = [...jatsXml.matchAll(/<ref(?:\s[^>]*)?>([\s\S]*?)<\/ref>/gi)]
  for (const m of refBlocks) {
    if (refs.length >= 45) break
    const txt = cleanText(m[1]).replace(/^\d+\.?\s*/, '')
    if (txt.length > 20) refs.push(txt)
  }
  return refs
}

function parseJatsBodySections(jatsXml) {
  const bodyMatch = jatsXml.match(/<body(?:\s[^>]*)?>([\s\S]*?)<\/body>/i)
  if (!bodyMatch) return []
  const bodyXml = bodyMatch[1]

  const topSections = []
  const tagRegex = /<\/?sec(?:\s[^>]*)?>/gi
  let depth = 0
  let currentStart = -1
  let match

  while ((match = tagRegex.exec(bodyXml)) !== null) {
    const isClose = match[0].startsWith('</')
    if (!isClose) {
      if (depth === 0) {
        currentStart = match.index + match[0].length
      }
      depth++
    } else if (depth > 0) {
      depth--
      if (depth === 0 && currentStart !== -1) {
        const inner = bodyXml.slice(currentStart, match.index)
        topSections.push(inner)
        currentStart = -1
      }
    }
  }

  if (topSections.length === 0) {
    const paras = [...bodyXml.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/gi)]
      .map((p) => stripCitationsAndTags(p[1]))
      .filter((p) => p.length > 35)
    if (paras.length > 0) {
      return [{ id: 'sec-1', heading: 'Full Article', paragraphs: paras }]
    }
    return []
  }

  const parsed = []
  topSections.forEach((secXml, idx) => {
    const titleMatch = secXml.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
    const heading = titleMatch ? cleanText(titleMatch[1]) : `Section ${idx + 1}`

    const cleanedSec = secXml.replace(
      /<(?:table-wrap|fig|supplementary-material)[\s\S]*?<\/(?:table-wrap|fig|supplementary-material)>/gi,
      '',
    )

    const blocks = [...cleanedSec.matchAll(/<(title|p)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)]
    const paragraphs = []
    let skippedMainTitle = false

    for (const b of blocks) {
      const tag = b[1].toLowerCase()
      const text = stripCitationsAndTags(b[2])
      if (!text) continue

      if (tag === 'title') {
        if (!skippedMainTitle && text.toLowerCase() === heading.toLowerCase()) {
          skippedMainTitle = true
          continue
        }
        if (text.length > 2 && text.length < 140) {
          paragraphs.push(`## ${text}`)
        }
      } else if (text.length >= 20) {
        paragraphs.push(text)
      }
    }

    if (paragraphs.length > 0) {
      parsed.push({
        id: `sec-${idx + 1}`,
        heading,
        paragraphs,
      })
    }
  })

  return parsed
}

async function resolveFullTextIdentifiers(paper) {
  if (paper.pmcid) return { pmcid: paper.pmcid, epmcId: paper.pmcid }

  const clauses = []
  if (paper.doi) clauses.push(`DOI:"${paper.doi}"`)
  if (paper.pmid) clauses.push(`EXT_ID:${paper.pmid}`)
  if (!clauses.length) return { pmcid: null, epmcId: null }

  try {
    const q = encodeURIComponent(clauses.join(' OR '))
    const raw = await fetchTextWithTimeout(
      `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${q}&format=json&pageSize=1`,
      8000,
    )
    const json = JSON.parse(raw)
    const hit = json?.resultList?.result?.[0]
    if (!hit) return { pmcid: null, epmcId: null }
    const pmcid = hit.pmcid || null
    const epmcId = pmcid || (hit.inEPMC === 'Y' ? hit.id : null)
    return { pmcid, epmcId }
  } catch {
    return { pmcid: null, epmcId: null }
  }
}

// Parse full article sections directly from NIH PMC HTML or Open-Access Publisher HTML
async function fetchHtmlArticleSections(targetUrl) {
  const html = await fetchTextWithTimeout(targetUrl, 14000)

  // Remove script, style, nav, header, footer, aside
  const bodyOnly = html
    .replace(/<(?:script|style|nav|header|footer|aside|noscript|svg|form)[\s\S]*?<\/(?:script|style|nav|header|footer|aside|noscript|svg|form)>/gi, ' ')

  // Look for <section> blocks or H2 headings followed by <p> tags
  const secMatches = [...bodyOnly.matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/gi)]
  const sections = []

  if (secMatches.length >= 3) {
    secMatches.forEach((m, idx) => {
      const block = m[1]
      const hMatch = block.match(/<h[2-3][^>]*>([\s\S]*?)<\/h[2-3]>/i)
      const heading = hMatch ? cleanText(hMatch[1]) : ''
      if (!heading || /^(references|acknowledg|author|funding|conflict| ethics|supplementary|metrics|similar)/i.test(heading)) {
        return
      }
      const paras = [...block.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
        .map((p) => cleanText(p[1]))
        .filter((p) => p.length >= 60 && !/^(copyright|published by|creative commons|received:|accepted:)/i.test(p))
      if (paras.length > 0) {
        sections.push({
          id: `sec-html-${idx + 1}`,
          heading,
          paragraphs: paras,
        })
      }
    })
  }

  // Fallback: split by <h2> headings across main article body
  if (sections.length < 2) {
    const h2Regex = /<h2[^>]*>([\s\S]*?)<\/h2>/gi
    const h2s = [...bodyOnly.matchAll(h2Regex)]
    for (let i = 0; i < h2s.length; i++) {
      const heading = cleanText(h2s[i][1])
      if (!heading || heading.length > 90 || /^(references|cookie|menu|navigation|related|metrics)/i.test(heading)) {
        continue
      }
      const start = h2s[i].index + h2s[i][0].length
      const end = i + 1 < h2s.length ? h2s[i + 1].index : bodyOnly.length
      const slice = bodyOnly.slice(start, end)
      const paras = [...slice.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
        .map((p) => cleanText(p[1]))
        .filter((p) => p.length >= 65)
      if (paras.length > 0) {
        sections.push({
          id: `sec-h2-${i + 1}`,
          heading,
          paragraphs: paras,
        })
      }
    }
  }

  const totalParas = sections.reduce((acc, s) => acc + s.paragraphs.length, 0)
  return totalParas >= 5 ? sections : null
}

async function fetchPlosSolrBody(doi) {
  const url = `https://api.plos.org/search?q=${encodeURIComponent(`id:"${doi}"`)}&fl=id,body,reference&wt=json`
  const raw = await fetchTextWithTimeout(url, 12000)
  const json = JSON.parse(raw)
  const doc = json?.response?.docs?.[0]
  if (!doc?.body) return null

  const bodyText = Array.isArray(doc.body) ? doc.body.join('\n\n') : String(doc.body)
  const cleaned = cleanText(bodyText)
  if (cleaned.length < 600) return null

  const headingSplits = cleaned.split(
    /\b(?=(?:Introduction|Background|Methods and Findings|Materials and Methods|Methods|Study Design|Results|Discussion|Conclusions?|Limitations)\b\s+[A-Z])/g,
  )

  const sections = []
  const chunkIntoParas = (content) => {
    const sentences = content.split(/(?<=[.!?])\s+(?=[A-Z])/)
    const paragraphs = []
    let acc = ''
    for (const s of sentences) {
      acc = acc ? `${acc} ${s}` : s
      if (acc.length >= 520) {
        paragraphs.push(acc)
        acc = ''
      }
    }
    if (acc) paragraphs.push(acc)
    return paragraphs
  }

  if (headingSplits.length >= 2) {
    headingSplits.forEach((chunk, idx) => {
      const m = chunk.match(
        /^(Introduction|Background|Methods and Findings|Materials and Methods|Methods|Study Design|Results|Discussion|Conclusions?|Limitations)\s+([\s\S]+)$/,
      )
      const heading = m ? m[1] : idx === 0 ? 'Introduction' : `Section ${idx + 1}`
      const content = m ? m[2] : chunk
      const paragraphs = chunkIntoParas(content)
      if (paragraphs.length > 0) {
        sections.push({ id: `sec-${idx + 1}`, heading, paragraphs })
      }
    })
  } else {
    sections.push({ id: 'sec-1', heading: 'Full Article', paragraphs: chunkIntoParas(cleaned) })
  }

  const references = Array.isArray(doc.reference)
    ? doc.reference.map((r) => cleanText(r)).filter((r) => r.length > 20).slice(0, 40)
    : []

  return {
    source: 'PLOS Full-Text Archive',
    isFullText: true,
    sections,
    figures: [],
    references,
  }
}

export async function fetchPaperManuscript(paper) {
  const { pmcid, epmcId } = await resolveFullTextIdentifiers(paper)

  // Start extracting real NIH PMC CDN figures in parallel whenever PMCID is available
  const figuresPromise = pmcid ? extractPmcCdnFigures(pmcid) : Promise.resolve([])

  // Engines 1 & 2 run at the same time and the first full text wins: Europe PMC is sometimes
  // very slow for new papers, and NCBI can throttle shared hosting IPs, so neither should block the other.
  const jatsEngines = []

  // Engine 1: Europe PMC Full-Text JATS XML (works for both PMC... and PPR... preprints!)
  if (epmcId) {
    jatsEngines.push(
      (async () => {
        const jatsXml = await fetchTextWithTimeout(
          `https://www.ebi.ac.uk/europepmc/webservices/rest/${epmcId}/fullTextXML`,
          20000,
        )
        const sections = parseJatsBodySections(jatsXml)
        if (sections.length === 0) throw new Error('no sections')
        const hasAbstractSec = sections.some((s) => /^abstract$/i.test(s.heading))
        return {
          pmcid,
          source: pmcid ? `PubMed Central (${pmcid})` : `Europe PMC Full Text (${epmcId})`,
          isFullText: true,
          sections:
            !hasAbstractSec && paper.abstract
              ? [{ id: 'sec-abstract', heading: 'Abstract', paragraphs: [paper.abstract] }, ...sections]
              : sections,
          references: extractReferencesFromJats(jatsXml),
        }
      })(),
    )
  }

  // Engine 2: NCBI E-utilities PMC JATS XML (`db=pmc`)
  if (pmcid) {
    jatsEngines.push(
      (async () => {
        const pmcNum = pmcid.replace(/^PMC/i, '')
        const jatsXml = await fetchTextWithTimeout(
          `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=${pmcNum}&retmode=xml&tool=clio&email=${encodeURIComponent(CONTACT_EMAIL)}`,
          20000,
        )
        const sections = parseJatsBodySections(jatsXml)
        if (sections.length === 0) throw new Error('no sections')
        return {
          pmcid,
          source: `NIH PubMed Central (${pmcid})`,
          isFullText: true,
          sections: [{ id: 'sec-abstract', heading: 'Abstract', paragraphs: [paper.abstract] }, ...sections],
          references: extractReferencesFromJats(jatsXml),
        }
      })(),
    )
  }

  if (jatsEngines.length) {
    try {
      const result = await Promise.any(jatsEngines)
      return { ...result, figures: await figuresPromise }
    } catch {
      // Neither had the full text; fall through to Engine 3
    }
  }

  // Engine 3: PLOS Official Solr Full-Text `body`
  if (paper.doi && paper.doi.startsWith('10.1371/')) {
    try {
      const plosData = await fetchPlosSolrBody(paper.doi)
      const figures = await figuresPromise
      if (plosData) {
        return {
          ...plosData,
          pmcid,
          figures: figures.length ? figures : plosData.figures,
        }
      }
    } catch {
      // Fall through to Engine 4
    }
  }

  // Engine 4: Direct NIH PMC HTML or medRxiv `.full` / Open-Access Publisher HTML Article Scraper
  const htmlCandidates = []
  if (pmcid) htmlCandidates.push(`https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`)
  if (paper.doi && paper.doi.startsWith('10.1101/')) {
    htmlCandidates.push(`https://www.medrxiv.org/content/${paper.doi}v1.full`)
  }
  if (paper.url && paper.url.startsWith('http')) {
    htmlCandidates.push(paper.url)
  }

  for (const candidateUrl of htmlCandidates) {
    try {
      const htmlSections = await fetchHtmlArticleSections(candidateUrl)
      if (htmlSections && htmlSections.length >= 2) {
        const figures = await figuresPromise
        return {
          pmcid,
          source: 'Open-Access Full Article',
          isFullText: true,
          sections: [{ id: 'sec-abstract', heading: 'Abstract', paragraphs: [paper.abstract] }, ...htmlSections],
          figures,
          references: [],
        }
      }
    } catch {
      // Try next candidate
    }
  }

  // Final Fallback if upstream publisher blocks full HTML
  const figures = await figuresPromise
  const fallbackSections =
    Array.isArray(paper.structuredAbstract) && paper.structuredAbstract.length >= 2
      ? paper.structuredAbstract.map((sec, idx) => ({
          id: `sec-abs-${idx + 1}`,
          heading: sec.label,
          paragraphs: [sec.text],
        }))
      : [
          {
            id: 'sec-abstract',
            heading: 'Abstract',
            paragraphs: [paper.abstract],
          },
        ]

  return {
    pmcid,
    source: 'Publisher Abstract (Full Text via PDF / Source)',
    isFullText: false,
    sections: fallbackSections,
    figures,
    references: [],
  }
}
