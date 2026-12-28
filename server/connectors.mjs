// Free Open-Access Medical Journal Connectors
// Verified keyless upstream APIs:
//   1. Europe PMC REST API (ebi.ac.uk)
//   2. NCBI PubMed / PMC E-utilities XML (eutils.ncbi.nlm.nih.gov, throttled <= 2.5 req/s)
//   3. PLOS Official Solr Search API (api.plos.org)
//   4. medRxiv Official Cold Spring Harbor API (api.biorxiv.org) + Europe PMC PPR search
//   5. DOAJ API v4 (doaj.org/api/v4)
//   6. OpenAlex Works API (api.openalex.org, polite pool + optional OPENALEX_API_KEY)
//   7. Semantic Scholar Batch Graph API (opportunistic AI TL;DR & OA PDF enrichment)

import {
  buildTldr,
  cleanText,
  estimateReadMinutes,
  extractPico,
  extractSampleSize,
  extractVisualMetrics,
  inferEvidenceLevel,
  inferSpecialty,
  normalizeDoi,
  parseStructuredAbstract,
} from './extractors.mjs'

// NCBI, Crossref and OpenAlex ask API clients for a contact address: set CLIO_CONTACT_EMAIL
export const CONTACT_EMAIL = process.env.CLIO_CONTACT_EMAIL || 'archive@clio.local'
const USER_AGENT = `ClioMedicalArchive/1.0 (Open-Access Medical Literature Reader; mailto:${CONTACT_EMAIL})`

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/xml, application/xml, */*',
        ...(options.headers || {}),
      },
    })
    return res
  } finally {
    clearTimeout(timer)
  }
}

function makeAbbrev(journalName, fallback = 'OA') {
  if (!journalName) return fallback
  const known = [
    [/new england journal/i, 'NEJM'],
    [/lancet/i, 'LNCT'],
    [/jama/i, 'JAMA'],
    [/plos medicine/i, 'PLOS'],
    [/plos one/i, 'PLOS'],
    [/bmj open/i, 'BMJO'],
    [/\bbmj\b/i, 'BMJ'],
    [/medrxiv/i, 'MRXV'],
    [/nature medicine/i, 'NMED'],
    [/communications medicine/i, 'CMED'],
    [/nature/i, 'NAT'],
    [/circulation/i, 'CIRC'],
    [/european heart/i, 'EHJ'],
    [/annals of internal/i, 'AIM'],
  ]
  for (const [re, code] of known) {
    if (re.test(journalName)) return code
  }
  const letters = journalName
    .replace(/[^A-Za-z\s]/g, '')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !/^(the|and|for|of|in)$/i.test(w))
    .map((w) => w[0].toUpperCase())
    .join('')
    .slice(0, 4)
  return letters.length >= 2 ? letters : fallback
}

function finalizePaperRecord(raw, plugin) {
  const title = cleanText(raw.title || '').replace(/\.$/, '')
  const rawAbstract = raw.rawAbstract || raw.abstract || ''
  const structuredAbstract = parseStructuredAbstract(rawAbstract, raw.structuredAbstract || [])
  const abstract =
    cleanText(raw.abstract || rawAbstract) ||
    structuredAbstract.map((s) => `${s.label}: ${s.text}`).join(' ')

  if (!title || title.length < 14 || !abstract || abstract.length < 70) {
    return null
  }

  const isPreprint = Boolean(raw.isPreprint || plugin.id === 'medrxiv')
  const doi = normalizeDoi(raw.doi)
  const pico = extractPico(title, abstract, structuredAbstract)
  const visualMetrics = extractVisualMetrics(abstract)
  const { sampleSize, sampleN } = extractSampleSize(`${title} ${abstract}`)
  const specialty = inferSpecialty(title, abstract, raw.subjects || [])
  const evidenceLevel = inferEvidenceLevel(title, abstract, raw.pubTypes || [], isPreprint)
  const readMinutes = estimateReadMinutes(abstract, visualMetrics.length > 0)
  const tldr = raw.tldr ? cleanText(raw.tldr) : buildTldr(title, abstract, structuredAbstract, pico)

  const journal = cleanText(raw.journal || plugin.name) || plugin.name
  const journalAbbrev = makeAbbrev(journal, plugin.shortCode || 'OA')

  const authors = (raw.authors || [])
    .map((a) => cleanText(a))
    .filter(Boolean)
    .slice(0, 6)
  if (authors.length === 0) authors.push(journal)

  const publishedDate = (raw.publishedDate || new Date().toISOString().slice(0, 10)).slice(0, 10)
  const url =
    raw.url ||
    raw.oaPdfUrl ||
    (raw.pmcid ? `https://pmc.ncbi.nlm.nih.gov/articles/${raw.pmcid}/` : null) ||
    (doi ? `https://doi.org/${doi}` : plugin.officialUrl || 'https://europepmc.org')

  return {
    id: raw.id || `${plugin.id}-${doi || Math.random().toString(36).slice(2, 10)}`,
    pluginId: plugin.id,
    journal,
    journalAbbrev,
    title,
    authors,
    publishedDate,
    specialty,
    evidenceLevel,
    sampleSize,
    sampleN,
    doi,
    pmid: raw.pmid ? String(raw.pmid) : undefined,
    pmcid: raw.pmcid ? String(raw.pmcid) : undefined,
    url,
    oaPdfUrl: raw.oaPdfUrl || undefined,
    citations: Number.isFinite(raw.citations) ? raw.citations : 0,
    readMinutes,
    isOpenAccess: true,
    isLive: true,
    isCurated: false,
    license: raw.license || 'Open Access',
    tldr,
    pico,
    abstract,
    structuredAbstract,
    visualMetrics,
  }
}

// ============================================================================
// 1. EUROPE PMC CONNECTOR (Also powers JAMA Open, Lancet OA, Comms Med, Custom)
// ============================================================================
// The day a paper actually went online: the earliest of its e-publication, first-publication and
// Europe PMC index dates. Journals often give papers a future issue date (e.g. next February).
function onlineDate(item) {
  const dates = [item.electronicPublicationDate, item.firstPublicationDate, item.firstIndexDate]
    .filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort()
  return dates[0] || (item.pubYear ? `${item.pubYear}-01-01` : undefined)
}

export async function fetchEuropePmc(plugin, { topic = '', cursorMark = '*', pageSize = 18, newest = false } = {}) {
  const cfg = plugin.config || {}
  let baseQuery =
    cfg.query ||
    (cfg.issn
      ? `ISSN:${cfg.issn} AND IN_EPMC:y AND HAS_FT:y`
      : 'OPEN_ACCESS:y AND IN_EPMC:y AND HAS_FT:y AND SRC:MED AND (PUB_TYPE:"Randomized Controlled Trial" OR PUB_TYPE:"Meta-Analysis" OR PUB_TYPE:"Clinical Trial")')

  if (topic && topic !== 'All') {
    baseQuery = `(${baseQuery}) AND (${topic})`
  }

  const params = new URLSearchParams({
    query: `${baseQuery} AND HAS_ABSTRACT:y`,
    resultType: 'core',
    format: 'json',
    pageSize: String(pageSize),
    cursorMark: cursorMark || '*',
    // The newest pass asks for the papers most recently added to Europe PMC; sorting by publication
    // date would put ahead-of-print papers carrying future issue dates on top and miss today's releases
    sort: newest ? 'FIRST_IDATE_D desc' : 'P_PDATE_D desc',
  })

  const res = await fetchWithTimeout(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?${params}`)
  if (!res.ok) throw new Error(`Europe PMC HTTP ${res.status}`)
  const data = await res.json()
  const results = data?.resultList?.result || []
  const nextCursor = data?.nextCursorMark || '*'

  const papers = results
    .map((item) => {
      const authors = item.authorList?.author
        ? item.authorList.author.map((a) => a.fullName || `${a.lastName || ''} ${a.initials || ''}`.trim())
        : (item.authorString || '').split(',').map((s) => s.trim())

      const pubTypes = item.pubTypeList?.pubType || []
      const meshSubjects = item.meshHeadingList?.meshHeading?.map((m) => m.descriptorName) || []
      const pmcid =
        item.pmcid || (item.inEPMC === 'Y' && item.source === 'PPR' ? item.id : undefined)
      const isRealPmc = Boolean(pmcid && pmcid.startsWith('PMC'))
      const oaPdfUrl = isRealPmc
        ? `https://europepmc.org/articles/${pmcid}?pdf=render`
        : item.fullTextUrlList?.fullTextUrl?.find((u) => u.documentStyle === 'pdf')?.url

      return finalizePaperRecord(
        {
          id: `epmc-${item.id || item.pmid || item.pmcid}`,
          title: item.title,
          rawAbstract: item.abstractText,
          journal: item.journalInfo?.journal?.title || item.journalTitle || plugin.name,
          authors,
          publishedDate: onlineDate(item),
          doi: item.doi,
          pmid: item.pmid,
          pmcid,
          citations: Number(item.citedByCount || 0),
          pubTypes,
          subjects: meshSubjects,
          isPreprint: item.source === 'PPR',
          oaPdfUrl,
          url: isRealPmc
            ? `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`
            : item.doi
              ? `https://doi.org/${item.doi}`
              : `https://europepmc.org/article/${item.source || 'MED'}/${item.id}`,
        },
        plugin,
      )
    })
    .filter(Boolean)

  return { papers, nextCursor }
}

// ============================================================================
// 2. NCBI PUBMED / PMC E-UTILITIES XML CONNECTOR (Throttled <= 2.5 req/s)
// ============================================================================
let lastNcbiCallAt = 0
async function ncbiThrottle() {
  const minGap = process.env.NCBI_API_KEY ? 130 : 410
  const elapsed = Date.now() - lastNcbiCallAt
  if (elapsed < minGap) {
    await new Promise((r) => setTimeout(r, minGap - elapsed))
  }
  lastNcbiCallAt = Date.now()
}

function extractXmlTag(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'))
  return m ? m[1] : ''
}

function parsePubmedArticleXml(articleXml, plugin) {
  const pmid = cleanText(extractXmlTag(articleXml, 'PMID'))
  const title = extractXmlTag(articleXml, 'ArticleTitle')
  const journal =
    extractXmlTag(articleXml, 'Title') || extractXmlTag(articleXml, 'MedlineTA') || 'PubMed Central'

  // Structured <AbstractText Label="METHODS">...</AbstractText>
  const absMatches = [
    ...articleXml.matchAll(/<AbstractText(?:\s+[^>]*?Label="([^"]+)")?[^>]*>([\s\S]*?)<\/AbstractText>/gi),
  ]
  const structuredAbstract = []
  const absParts = []
  for (const m of absMatches) {
    const label = m[1] ? cleanText(m[1]) : ''
    const text = cleanText(m[2])
    if (text) {
      absParts.push(label ? `${label}: ${text}` : text)
      if (label) structuredAbstract.push({ label, text })
    }
  }

  // Authors
  const authorBlocks = [...articleXml.matchAll(/<Author(?:\s[^>]*)?>([\s\S]*?)<\/Author>/gi)]
  const authors = authorBlocks
    .map((b) => {
      const last = cleanText(extractXmlTag(b[1], 'LastName'))
      const init = cleanText(extractXmlTag(b[1], 'Initials'))
      const collective = cleanText(extractXmlTag(b[1], 'CollectiveName'))
      return last ? `${last} ${init}`.trim() : collective
    })
    .filter(Boolean)

  // Dates
  const pubDateBlock =
    extractXmlTag(articleXml, 'ArticleDate') || extractXmlTag(articleXml, 'PubDate') || ''
  const year = cleanText(extractXmlTag(pubDateBlock, 'Year')) || '2026'
  const monthRaw = cleanText(extractXmlTag(pubDateBlock, 'Month')) || '01'
  const dayRaw = cleanText(extractXmlTag(pubDateBlock, 'Day')) || '01'
  const monthMap = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  }
  const month =
    monthMap[monthRaw.slice(0, 3).toLowerCase()] ||
    (/^\d+$/.test(monthRaw) ? monthRaw.padStart(2, '0') : '01')
  const day = /^\d+$/.test(dayRaw) ? dayRaw.padStart(2, '0') : '01'
  const publishedDate = `${year}-${month}-${day}`

  // ArticleIds (DOI, PMC)
  const doiMatch = articleXml.match(/<ArticleId\s+IdType="doi">([^<]+)<\/ArticleId>/i)
  const pmcMatch = articleXml.match(/<ArticleId\s+IdType="pmc">([^<]+)<\/ArticleId>/i)
  const doi = doiMatch ? cleanText(doiMatch[1]) : undefined
  const pmcidRaw = pmcMatch ? cleanText(pmcMatch[1]) : undefined
  const pmcid = pmcidRaw ? (pmcidRaw.startsWith('PMC') ? pmcidRaw : `PMC${pmcidRaw}`) : undefined

  const pubTypes = [...articleXml.matchAll(/<PublicationType[^>]*>([^<]+)<\/PublicationType>/gi)].map((m) =>
    cleanText(m[1]),
  )
  const subjects = [...articleXml.matchAll(/<DescriptorName[^>]*>([^<]+)<\/DescriptorName>/gi)].map((m) =>
    cleanText(m[1]),
  )

  return finalizePaperRecord(
    {
      id: `pmid-${pmid}`,
      pmid,
      pmcid,
      doi,
      title,
      abstract: absParts.join(' '),
      structuredAbstract: structuredAbstract.length >= 2 ? structuredAbstract : [],
      journal,
      authors,
      publishedDate,
      pubTypes,
      subjects,
      oaPdfUrl: pmcid ? `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/pdf/` : undefined,
      url: pmcid
        ? `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`
        : `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
    },
    plugin,
  )
}

export async function fetchPubMedEutils(plugin, { topic = '', pageSize = 16 } = {}) {
  let term =
    plugin.config?.query ||
    'pmc open access[filter] AND hasabstract[text] AND (Randomized Controlled Trial[ptyp] OR Meta-Analysis[ptyp] OR Clinical Trial[ptyp])'
  if (topic && topic !== 'All') {
    term = `(${term}) AND (${topic}[Title/Abstract])`
  }

  const keyParam = process.env.NCBI_API_KEY ? { api_key: process.env.NCBI_API_KEY } : {}
  await ncbiThrottle()
  const searchParams = new URLSearchParams({
    db: 'pubmed',
    term,
    retmax: String(pageSize),
    sort: 'pub_date',
    retmode: 'json',
    tool: 'clio',
    email: CONTACT_EMAIL,
    ...keyParam,
  })

  const searchRes = await fetchWithTimeout(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?${searchParams}`,
  )
  if (!searchRes.ok) throw new Error(`NCBI esearch HTTP ${searchRes.status}`)
  const searchJson = await searchRes.json()
  const ids = searchJson?.esearchresult?.idlist || []
  if (!ids.length) return { papers: [] }

  await ncbiThrottle()
  const fetchParams = new URLSearchParams({
    db: 'pubmed',
    id: ids.join(','),
    retmode: 'xml',
    tool: 'clio',
    email: CONTACT_EMAIL,
    ...keyParam,
  })

  const xmlRes = await fetchWithTimeout(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?${fetchParams}`,
    {},
    11000,
  )
  if (!xmlRes.ok) throw new Error(`NCBI efetch HTTP ${xmlRes.status}`)
  const xml = await xmlRes.text()

  const articleBlocks = [...xml.matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/gi)]
  const papers = articleBlocks.map((b) => parsePubmedArticleXml(b[1], plugin)).filter(Boolean)
  return { papers }
}

// ============================================================================
// 3. PLOS OFFICIAL SOLR API CONNECTOR (journal_key:PLoSMedicine + doc_type:full)
// ============================================================================
export async function fetchPlos(plugin, { topic = '', pageSize = 16 } = {}) {
  const journalKey = plugin.config?.journalKey || 'PLoSMedicine'
  const q = topic && topic !== 'All' ? `(${topic})` : '*:*'

  const url =
    `https://api.plos.org/search?q=${encodeURIComponent(q)}` +
    `&fq=journal_key:${encodeURIComponent(journalKey)}` +
    `&fq=doc_type:full` +
    `&fq=${encodeURIComponent('!article_type_facet:"Issue Image"')}` +
    `&sort=${encodeURIComponent('publication_date desc')}` +
    `&rows=${pageSize}` +
    `&fl=id,title_display,author_display,journal,publication_date,abstract,article_type,subject` +
    `&wt=json`

  const res = await fetchWithTimeout(url)
  if (!res.ok) throw new Error(`PLOS Solr HTTP ${res.status}`)
  const json = await res.json()
  const docs = json?.response?.docs || []

  const papers = docs
    .map((doc) => {
      const rawAbs = Array.isArray(doc.abstract) ? doc.abstract.join(' ') : doc.abstract || ''
      const doi = normalizeDoi(doc.id)
      return finalizePaperRecord(
        {
          id: `plos-${doi || doc.id}`,
          doi,
          title: doc.title_display,
          rawAbstract: rawAbs,
          journal: doc.journal || 'PLOS Medicine',
          authors: Array.isArray(doc.author_display) ? doc.author_display : [],
          publishedDate: (doc.publication_date || '').slice(0, 10),
          pubTypes: doc.article_type ? [doc.article_type] : [],
          subjects: Array.isArray(doc.subject) ? doc.subject : [],
          oaPdfUrl: doi
            ? `https://journals.plos.org/plosmedicine/article/file?id=${encodeURIComponent(doi)}&type=printable`
            : undefined,
          url: doi
            ? `https://journals.plos.org/plosmedicine/article?id=${encodeURIComponent(doi)}`
            : 'https://journals.plos.org/plosmedicine/',
          license: 'CC-BY 4.0',
        },
        plugin,
      )
    })
    .filter(Boolean)

  return { papers }
}

// ============================================================================
// 4. medRxiv FULL-TEXT CONNECTOR (Europe PMC Full-Text Preprints + CSHL API)
// ============================================================================
export async function fetchMedRxiv(plugin, { topic = '', pageSize = 16 } = {}) {
  // Query medRxiv preprints that have full-text JATS XML deposited in Europe PMC (`IN_EPMC:y AND HAS_FT:y`)
  // so every medRxiv card opens the complete full-text manuscript in-house!
  try {
    const epmcPreprints = await fetchEuropePmc(
      {
        ...plugin,
        config: { query: 'SRC:PPR AND PUBLISHER:"medRxiv" AND IN_EPMC:y AND HAS_FT:y' },
      },
      { topic, pageSize },
    )
    if (epmcPreprints.papers.length > 0) {
      return epmcPreprints
    }
  } catch {
    // Fallback to CSHL medRxiv API
  }

  const end = new Date()
  const start = new Date(end.getTime() - 4 * 24 * 3600 * 1000)
  const fmt = (d) => d.toISOString().slice(0, 10)

  try {
    const res = await fetchWithTimeout(
      `https://api.biorxiv.org/details/medrxiv/${fmt(start)}/${fmt(end)}/0`,
      {},
      8000,
    )
    if (!res.ok) throw new Error(`medRxiv HTTP ${res.status}`)
    const data = await res.json()
    const collection = (data?.collection || []).slice(-pageSize * 2).reverse()

    if (collection.length > 0) {
      const papers = collection
        .slice(0, pageSize)
        .map((item) => {
          const doi = normalizeDoi(item.doi)
          const ver = item.version || '1'
          return finalizePaperRecord(
            {
              id: `medrxiv-${doi || Math.random().toString(36).slice(2, 9)}`,
              doi,
              title: item.title,
              rawAbstract: item.abstract,
              journal: item.published && item.published !== 'NA' ? `medRxiv (Published)` : 'medRxiv Preprint',
              authors: (item.authors || '')
                .split(';')
                .map((s) => s.trim())
                .filter(Boolean),
              publishedDate: item.date,
              subjects: item.category ? [item.category] : [],
              isPreprint: true,
              license: item.license || 'Preprint OA',
              oaPdfUrl: doi ? `https://www.medrxiv.org/content/${doi}v${ver}.full.pdf` : undefined,
              url: doi ? `https://www.medrxiv.org/content/${doi}v${ver}` : 'https://www.medrxiv.org',
            },
            plugin,
          )
        })
        .filter(Boolean)

      if (papers.length > 0) return { papers }
    }
  } catch {
    // Fallback cleanly to Europe PMC medRxiv preprint index
  }

  return fetchEuropePmc(
    {
      ...plugin,
      config: { query: 'SRC:PPR AND PUBLISHER:"medRxiv"' },
    },
    { topic, pageSize },
  )
}

// ============================================================================
// 5. DOAJ API v4 + EUROPE PMC FULL-TEXT CONNECTOR (BMJ Open + DOAJ Clinical)
// ============================================================================
export async function fetchDoaj(plugin, { topic = '', pageSize = 15 } = {}) {
  const cfg = plugin.config || {}
  // When an ISSN is configured (e.g. BMJ Open 2044-6055), prefer Europe PMC full-text XML records first
  // so every ingested BMJ Open article includes a PMCID and complete in-house full-text sections!
  if (cfg.issn) {
    try {
      const ft = await fetchEuropePmc(
        { ...plugin, config: { query: `ISSN:${cfg.issn} AND IN_EPMC:y AND HAS_FT:y` } },
        { topic, pageSize },
      )
      if (ft.papers.length > 0) return ft
    } catch {
      // Fallback to DOAJ v4 search
    }
  }

  let query = cfg.issn ? `issn:${cfg.issn}` : cfg.query || 'bibjson.subject.term:Medicine'
  if (topic && topic !== 'All') {
    query = `(${query}) AND (${topic})`
  }

  try {
    const url = `https://doaj.org/api/v4/search/articles/${encodeURIComponent(query)}?pageSize=${pageSize}&sort=created_date:desc`
    const res = await fetchWithTimeout(url, {}, 9500)
    if (!res.ok) throw new Error(`DOAJ HTTP ${res.status}`)
    const data = await res.json()
    const results = data?.results || []

    const papers = results
      .map((entry) => {
        const bib = entry.bibjson || {}
        const doiObj = (bib.identifier || []).find((i) => i.type?.toLowerCase() === 'doi')
        const doi = normalizeDoi(doiObj?.id)
        const fulltextLink = (bib.link || []).find((l) => l.type === 'fulltext')?.url
        const subjects = (bib.subject || []).map((s) => s.term).filter(Boolean)
        const authors = (bib.author || []).map((a) => a.name).filter(Boolean)
        const year = bib.year || '2026'
        const month = bib.month ? String(bib.month).padStart(2, '0') : '01'
        const createdDate = entry.created_date ? entry.created_date.slice(0, 10) : `${year}-${month}-01`

        return finalizePaperRecord(
          {
            id: `doaj-${entry.id || doi}`,
            doi,
            title: bib.title,
            rawAbstract: bib.abstract,
            journal: bib.journal?.title || cfg.journalName || plugin.name,
            authors,
            publishedDate: createdDate,
            subjects,
            url: fulltextLink || (doi ? `https://doi.org/${doi}` : plugin.officialUrl),
            license: bib.license?.[0]?.type || 'Open Access',
          },
          plugin,
        )
      })
      .filter(Boolean)

    if (papers.length > 0) return { papers }
  } catch {
    // Supplement via Europe PMC ISSN if DOAJ is slow
  }

  if (cfg.issn) {
    return fetchEuropePmc(
      { ...plugin, config: { query: `ISSN:${cfg.issn} AND OPEN_ACCESS:y` } },
      { topic, pageSize },
    )
  }
  return { papers: [] }
}

// ============================================================================
// 6. OPENALEX WORKS CONNECTOR (Polite pool + optional OPENALEX_API_KEY)
// ============================================================================
function reconstructInvertedAbstract(inv) {
  if (!inv || typeof inv !== 'object') return ''
  const words = []
  for (const [word, positions] of Object.entries(inv)) {
    if (Array.isArray(positions)) {
      for (const pos of positions) {
        words[pos] = word
      }
    }
  }
  return words.filter(Boolean).join(' ')
}

export async function fetchOpenAlex(plugin, { topic = '', pageSize = 15 } = {}) {
  const params = new URLSearchParams({
    filter: 'is_oa:true,has_fulltext:true,ids.pmcid:!null,primary_topic.domain.id:4,has_abstract:true,type:article',
    sort: 'cited_by_count:desc',
    'per-page': String(pageSize),
    mailto: CONTACT_EMAIL,
  })
  if (topic && topic !== 'All') {
    params.set('search', topic)
  }
  if (process.env.OPENALEX_API_KEY) {
    params.set('api_key', process.env.OPENALEX_API_KEY)
  }

  const res = await fetchWithTimeout(`https://api.openalex.org/works?${params}`)
  if (!res.ok) throw new Error(`OpenAlex HTTP ${res.status}`)
  const data = await res.json()
  const works = data?.results || []

  const papers = works
    .map((w) => {
      const abstract = reconstructInvertedAbstract(w.abstract_inverted_index)
      const doi = normalizeDoi(w.doi)
      const rawPmcid = w.ids?.pmcid ? String(w.ids.pmcid).split('/').pop() : undefined
      const pmcid = rawPmcid ? (rawPmcid.startsWith('PMC') ? rawPmcid : `PMC${rawPmcid}`) : undefined
      const rawPmid = w.ids?.pmid ? String(w.ids.pmid).split('/').pop() : undefined
      const sourceName =
        w.primary_location?.source?.display_name ||
        w.best_oa_location?.source?.display_name ||
        'OpenAlex Medical'
      const oaPdfUrl = w.best_oa_location?.pdf_url || w.open_access?.oa_url || undefined
      const authors = (w.authorships || [])
        .map((a) => a.author?.display_name)
        .filter(Boolean)
      const subjects = [
        w.primary_topic?.display_name,
        w.primary_topic?.subfield?.display_name,
      ].filter(Boolean)

      return finalizePaperRecord(
        {
          id: `oalx-${(w.id || '').split('/').pop() || doi}`,
          doi,
          pmid: rawPmid,
          pmcid,
          title: w.title || w.display_name,
          rawAbstract: abstract,
          journal: sourceName,
          authors,
          publishedDate: w.publication_date,
          citations: Number(w.cited_by_count || 0),
          subjects,
          oaPdfUrl,
          url: w.primary_location?.landing_page_url || oaPdfUrl || (doi ? `https://doi.org/${doi}` : w.id),
          license: w.best_oa_location?.license || 'Open Access',
        },
        plugin,
      )
    })
    .filter(Boolean)

  return { papers }
}

// ============================================================================
// DISPATCHER & SEMANTIC SCHOLAR TL;DR ENRICHMENT
// ============================================================================
export async function fetchPluginPapers(plugin, opts = {}) {
  switch (plugin.sourceType) {
    case 'europepmc':
    case 'custom':
      return fetchEuropePmc(plugin, opts)
    case 'pubmed':
      return fetchPubMedEutils(plugin, opts)
    case 'plos':
      return fetchPlos(plugin, opts)
    case 'medrxiv':
      return fetchMedRxiv(plugin, opts)
    case 'doaj':
      return fetchDoaj(plugin, opts)
    case 'openalex':
      return fetchOpenAlex(plugin, opts)
    default:
      return fetchEuropePmc(plugin, opts)
  }
}

export async function enrichWithSemanticScholar(papers) {
  const candidates = papers.filter((p) => p.doi).slice(0, 20)
  if (!candidates.length) return new Map()

  try {
    const ids = candidates.map((p) => `DOI:${p.doi}`)
    const headers = { 'Content-Type': 'application/json' }
    if (process.env.S2_API_KEY) headers['x-api-key'] = process.env.S2_API_KEY

    const res = await fetchWithTimeout(
      'https://api.semanticscholar.org/graph/v1/paper/batch?fields=tldr,citationCount,openAccessPdf',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ ids }),
      },
      4500,
    )
    if (!res.ok) return new Map()
    const list = await res.json()
    if (!Array.isArray(list)) return new Map()

    const map = new Map()
    list.forEach((entry, idx) => {
      if (!entry) return
      const doi = candidates[idx]?.doi
      if (!doi) return
      map.set(doi, {
        tldr: entry.tldr?.text ? cleanText(entry.tldr.text) : undefined,
        citations: Number.isFinite(entry.citationCount) ? entry.citationCount : undefined,
        oaPdfUrl: entry.openAccessPdf?.url || undefined,
      })
    })
    return map
  } catch {
    return new Map()
  }
}
