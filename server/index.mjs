// Clio Open-Access Medical Literature Backend Server
// Runs natively on Node v24+ using built-in node:http + node:sqlite (port 8787)

import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createHighlight,
  db,
  deleteHighlight,
  deleteReadingBookmark,
  getDailyGoal,
  getHighlights,
  getLedgerData,
  getPlugins,
  getQueuedPaperIds,
  getReadingBookmarks,
  getShelves,
  getTrendingSummary,
  hydratePaperRow,
  queryFeed,
  seedDatabaseIfNeeded,
  upsertPaper,
  upsertReadingBookmark,
} from './db.mjs'
import { enrichWithSemanticScholar, fetchPluginPapers } from './connectors.mjs'
import { extractPmcCdnFigures, fetchPaperManuscript } from './manuscripts.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const FIGURE_CACHE_DIR = path.join(__dirname, 'data', 'figure_cache')
fs.mkdirSync(FIGURE_CACHE_DIR, { recursive: true })

const PORT = Number(process.env.CLIO_API_PORT || 8787)
const HOST = '127.0.0.1'

seedDatabaseIfNeeded()

// Clean out synthetic stub rows & old abstract-only cached manuscripts so full articles lead the feed
db.exec(`DELETE FROM papers WHERE is_curated = 1`)
db.exec(`DELETE FROM manuscripts WHERE is_full_text = 0`)

let activeSyncPromise = null
let lastGlobalSyncAt = null
let figureEnrichRunning = false

async function enrichPmcFiguresInBackground(limit = 30) {
  if (figureEnrichRunning) return
  figureEnrichRunning = true
  try {
    const rows = db
      .prepare(
        `SELECT id, pmcid FROM papers
         WHERE pmcid LIKE 'PMC%' AND (image_url IS NULL OR image_url = '')
         ORDER BY published_date DESC
         LIMIT ?`,
      )
      .all(limit)

    const queue = [...rows]
    const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
      while (queue.length > 0) {
        const item = queue.shift()
        if (!item) break
        const figs = await extractPmcCdnFigures(item.pmcid)
        if (figs.length > 0 && figs[0].url) {
          db.prepare(`UPDATE papers SET image_url = ? WHERE id = ?`).run(figs[0].url, item.id)
        } else {
          // Mark checked with empty marker? Keep NULL or set fallback marker so we don't re-scrape every boot
          db.prepare(`UPDATE papers SET image_url = '' WHERE id = ?`).run(item.id)
        }
      }
    })
    await Promise.allSettled(workers)
  } finally {
    figureEnrichRunning = false
  }
}

// newest: read each source's latest papers (first page, newest first) without moving its
// archive cursor, so the daily top-up never skips the backfill of older papers.
async function runSync({ pluginIds = null, topic = '', force = false, newest = false } = {}) {
  if (activeSyncPromise && !topic) {
    return activeSyncPromise
  }

  const task = (async () => {
    const allPlugins = getPlugins()
    const targets = allPlugins.filter((p) =>
      Array.isArray(pluginIds) && pluginIds.length > 0 ? pluginIds.includes(p.id) : p.enabled,
    )

    let fetchedTotal = 0
    let newInserted = 0
    const newlyAddedPapers = []

    // Run with concurrency limit of 3 so upstream open-access APIs don't contend for bandwidth
    const queue = [...targets]
    const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
      while (queue.length > 0) {
        const plugin = queue.shift()
        if (!plugin) break
        // Protect OpenAlex keyless shared budget unless forced or hasn't synced in 15 mins
        if (
          plugin.sourceType === 'openalex' &&
          !force &&
          !topic &&
          plugin.lastSyncedAt &&
          Date.now() - new Date(plugin.lastSyncedAt).getTime() < 15 * 60 * 1000 &&
          plugin.liveCount >= 6
        ) {
          continue
        }

        try {
          const { papers, nextCursor } = await fetchPluginPapers(plugin, {
            topic,
            cursorMark: topic || newest ? '*' : plugin.cursorMark || '*',
            pageSize: topic ? 25 : 40,
          })

          fetchedTotal += papers.length
          for (const p of papers) {
            const res = upsertPaper(p)
            if (res.inserted) {
              newInserted++
              newlyAddedPapers.push(p)
            }
          }

          db.prepare(
            `UPDATE plugins
             SET last_synced_at = ?,
                 cursor_mark = ?,
                 last_error = NULL
             WHERE id = ?`,
          ).run(new Date().toISOString(), newest ? plugin.cursorMark || '*' : nextCursor || '*', plugin.id)
        } catch (err) {
          db.prepare(`UPDATE plugins SET last_error = ? WHERE id = ?`).run(
            String(err?.message || err).slice(0, 180),
            plugin.id,
          )
        }
      }
    })

    await Promise.allSettled(workers)

    // Non-blocking Semantic Scholar AI TL;DR & citation enrichment for newly inserted papers
    if (newlyAddedPapers.length > 0) {
      const enrichMap = await enrichWithSemanticScholar(newlyAddedPapers)
      if (enrichMap.size > 0) {
        const upd = db.prepare(
          `UPDATE papers
           SET tldr = COALESCE(?, tldr),
               citations = MAX(citations, COALESCE(?, citations)),
               oa_pdf_url = COALESCE(oa_pdf_url, ?)
           WHERE doi = ?`,
        )
        for (const [doi, info] of enrichMap.entries()) {
          upd.run(info.tldr || null, info.citations ?? null, info.oaPdfUrl || null, doi)
        }
      }
    }

    lastGlobalSyncAt = new Date().toISOString()
    enrichPmcFiguresInBackground(36).catch(() => {})
    if (newInserted > 0) warmManuscriptCache().catch(() => {})
    return {
      syncedCount: fetchedTotal,
      newCount: newInserted,
      lastSyncedAt: lastGlobalSyncAt,
      plugins: getPlugins(),
      trending: getTrendingSummary(),
    }
  })()

  if (!topic) {
    activeSyncPromise = task.finally(() => {
      activeSyncPromise = null
    })
  }
  return task
}

// ---- Security ----
// The API only listens on 127.0.0.1, but any web page open in the same browser can still send
// requests to localhost. So: only Clio's own pages get CORS access, requests from other sites
// are refused, and the Host header must be local (blocks DNS-rebinding attacks).
const DEFAULT_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]
const ALLOWED_ORIGINS = new Set(
  (process.env.CLIO_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean)
    .concat(DEFAULT_ORIGINS),
)
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

let currentOrigin = null
function corsHeaders() {
  return currentOrigin && ALLOWED_ORIGINS.has(currentOrigin)
    ? {
        'Access-Control-Allow-Origin': currentOrigin,
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        Vary: 'Origin',
      }
    : { Vary: 'Origin' }
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    ...SECURITY_HEADERS,
    ...corsHeaders(),
  })
  res.end(body)
}

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const MAX_BODY_BYTES = 256 * 1024
async function readJsonBody(req) {
  const type = String(req.headers['content-type'] || '')
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Request body too large')
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  if (!type.includes('application/json')) throw new HttpError(415, 'Expected application/json')
  const raw = Buffer.concat(chunks).toString('utf8')
  try {
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    throw new HttpError(400, 'Invalid JSON')
  }
}

const cleanText = (value, max) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max)

function toRoman(num) {
  const pairs = [
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ]
  let n = Math.max(1, Math.min(39, num))
  let out = ''
  for (const [val, sym] of pairs) {
    while (n >= val) {
      out += sym
      n -= val
    }
  }
  return out
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin ? String(req.headers.origin).replace(/\/$/, '') : null
  currentOrigin = origin
  const hostName = String(req.headers.host || '').replace(/:\d+$/, '').toLowerCase()

  if (!ALLOWED_HOSTS.has(hostName)) {
    res.writeHead(421, SECURITY_HEADERS)
    return res.end('Misdirected request')
  }
  // Browsers send Origin on cross-site requests: refuse any site that isn't Clio itself.
  // (Requests with no Origin come from Clio's own proxy, same-origin GETs or local tools.)
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    res.writeHead(403, { 'Content-Type': 'text/plain', ...SECURITY_HEADERS })
    return res.end('Origin not allowed')
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, { ...SECURITY_HEADERS, ...corsHeaders() })
    return res.end()
  }

  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`)
  const pathname = url.pathname

  try {
    // 1) Health check
    if (req.method === 'GET' && pathname === '/api/health') {
      const totalPapers = Number(db.prepare(`SELECT COUNT(*) AS c FROM papers`).get().c || 0)
      return sendJson(res, 200, {
        ok: true,
        totalPapers,
        isSyncing: Boolean(activeSyncPromise),
        lastSyncedAt: lastGlobalSyncAt,
      })
    }

    // 1b) Disk-Cached Clinical Figure Proxy (eliminates browser ORB/CORS on NIH PMC CDN figures)
    if (req.method === 'GET' && pathname === '/api/figure') {
      const targetUrl = url.searchParams.get('url') || ''
      const isAllowedFigureUrl = (raw) => {
        let u
        try {
          u = new URL(raw)
        } catch {
          return false
        }
        if (u.protocol !== 'https:' || u.username || u.password || u.port) return false
        return (
          (u.hostname === 'cdn.ncbi.nlm.nih.gov' && u.pathname.startsWith('/pmc/blobs/')) ||
          (u.hostname === 'www.medrxiv.org' && u.pathname.startsWith('/content/')) ||
          (u.hostname === 'europepmc.org' && u.pathname.startsWith('/articles/')) ||
          (u.hostname === 'www.ncbi.nlm.nih.gov' && u.pathname.startsWith('/pmc/articles/'))
        )
      }
      const allowed = targetUrl.length < 2048 && isAllowedFigureUrl(targetUrl)
      if (!allowed) {
        res.writeHead(400)
        return res.end('Disallowed figure host')
      }

      const extMatch = targetUrl.match(/\.(webp|jpg|jpeg|png|gif)(?:\?|$)/i)
      const ext = extMatch ? extMatch[1].toLowerCase() : 'webp'
      const mimeMap = {
        webp: 'image/webp',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        gif: 'image/gif',
      }
      const hash = crypto.createHash('sha256').update(targetUrl).digest('hex').slice(0, 32)
      const cacheFile = path.join(FIGURE_CACHE_DIR, `${hash}.${ext}`)

      if (fs.existsSync(cacheFile)) {
        const buf = fs.readFileSync(cacheFile)
        res.writeHead(200, {
          'Content-Type': mimeMap[ext] || 'image/webp',
          'Content-Length': String(buf.length),
          'Cache-Control': 'public, max-age=604800',
          ...corsHeaders(),
          'Cross-Origin-Resource-Policy': 'cross-origin',
        })
        return res.end(buf)
      }

      // Follow redirects by hand so a redirect can never lead outside the allowed hosts
      let upstream = null
      let hopUrl = targetUrl
      for (let hop = 0; hop < 4; hop++) {
        upstream = await fetch(hopUrl, {
          redirect: 'manual',
          signal: AbortSignal.timeout(15000),
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ClioMedicalReader/1.0',
          },
        })
        const location = upstream.headers.get('location')
        if (upstream.status >= 300 && upstream.status < 400 && location) {
          hopUrl = new URL(location, hopUrl).toString()
          if (!isAllowedFigureUrl(hopUrl)) {
            res.writeHead(400, SECURITY_HEADERS)
            return res.end('Disallowed redirect')
          }
          continue
        }
        break
      }
      if (!upstream || !upstream.ok) {
        res.writeHead(upstream?.status && upstream.status >= 400 ? upstream.status : 502, SECURITY_HEADERS)
        return res.end()
      }
      const upstreamType = String(upstream.headers.get('content-type') || '').toLowerCase()
      if (upstreamType && !upstreamType.startsWith('image/')) {
        res.writeHead(415, SECURITY_HEADERS)
        return res.end('Not an image')
      }
      const MAX_FIGURE_BYTES = 15 * 1024 * 1024
      if (Number(upstream.headers.get('content-length') || 0) > MAX_FIGURE_BYTES) {
        res.writeHead(413, SECURITY_HEADERS)
        return res.end('Image too large')
      }
      const buf = Buffer.from(await upstream.arrayBuffer())
      if (buf.length > MAX_FIGURE_BYTES) {
        res.writeHead(413, SECURITY_HEADERS)
        return res.end('Image too large')
      }
      try {
        fs.writeFileSync(cacheFile, buf)
      } catch {
        // Ignore cache write errors
      }
      res.writeHead(200, {
        'Content-Type': mimeMap[ext] || 'image/webp',
        ...SECURITY_HEADERS,
        'Content-Length': String(buf.length),
        'Cache-Control': 'public, max-age=604800',
        ...corsHeaders(),
        'Cross-Origin-Resource-Policy': 'cross-origin',
      })
      return res.end(buf)
    }

    // 2) Fast single-round-trip Bootstrap
    if (req.method === 'GET' && pathname === '/api/bootstrap') {
      const feed = queryFeed({ tab: 'for-you', limit: 20, offset: 0 })
      const allPapersSample = db
        .prepare(`SELECT * FROM papers ORDER BY (pmcid IS NOT NULL) DESC, published_date DESC LIMIT 140`)
        .all()
        .map(hydratePaperRow)

      return sendJson(res, 200, {
        plugins: getPlugins(),
        shelves: getShelves(),
        ledgerData: getLedgerData(),
        queuedPaperIds: getQueuedPaperIds(),
        highlights: getHighlights(),
        readingBookmarks: getReadingBookmarks(),
        trending: getTrendingSummary(),
        feed,
        initialPapers: allPapersSample,
        isSyncing: Boolean(activeSyncPromise),
        lastSyncedAt: lastGlobalSyncAt,
      })
    }

    // 3) Paginated & Ranked Twitter-Style Feed
    if (req.method === 'GET' && pathname === '/api/feed') {
      const result = queryFeed({
        tab: url.searchParams.get('tab') || 'for-you',
        specialty: url.searchParams.get('specialty') || 'All',
        evidence: url.searchParams.get('evidence') || 'All',
        pluginId: url.searchParams.get('pluginId') || '',
        journal: url.searchParams.get('journal') || '',
        q: url.searchParams.get('q') || '',
        offset: Number(url.searchParams.get('offset') || 0),
        limit: Number(url.searchParams.get('limit') || 15),
      })
      return sendJson(res, 200, result)
    }

    // 4) Single Paper Detail + Related Trials
    const paperDetailMatch = pathname.match(/^\/api\/papers\/([^/]+)$/)
    if (req.method === 'GET' && paperDetailMatch) {
      const paperId = decodeURIComponent(paperDetailMatch[1])
      const row = db.prepare(`SELECT * FROM papers WHERE id = ?`).get(paperId)
      if (!row) return sendJson(res, 404, { error: 'Manuscript not found' })
      const paper = hydratePaperRow(row)
      const related = db
        .prepare(
          `SELECT * FROM papers
           WHERE specialty = ? AND id != ?
           ORDER BY citations DESC, published_date DESC
           LIMIT 3`,
        )
        .all(paper.specialty, paper.id)
        .map(hydratePaperRow)
      return sendJson(res, 200, { paper, related })
    }

    // 4b) In-House Full Manuscript Endpoint (JATS XML / PLOS Full-Text + SQLite Cache)
    const manuscriptMatch = pathname.match(/^\/api\/papers\/([^/]+)\/manuscript$/)
    if (req.method === 'GET' && manuscriptMatch) {
      const paperId = decodeURIComponent(manuscriptMatch[1])
      const row = db.prepare(`SELECT * FROM papers WHERE id = ?`).get(paperId)
      if (!row) return sendJson(res, 404, { error: 'Manuscript not found' })
      const paper = hydratePaperRow(row)

      const cached = db.prepare(`SELECT * FROM manuscripts WHERE paper_id = ?`).get(paperId)
      if (cached && cached.is_full_text) {
        return sendJson(res, 200, {
          paper,
          highlights: getHighlights(paperId),
          readingBookmark:
            getReadingBookmarks().find((b) => b.paperId === paperId) || null,
          manuscript: {
            source: cached.source,
            isFullText: Boolean(cached.is_full_text),
            sections: JSON.parse(cached.sections_json || '[]'),
            figures: JSON.parse(cached.figures_json || '[]'),
            references: JSON.parse(cached.references_json || '[]'),
          },
        })
      }

      const manuscript = await fetchAndCacheManuscript(paper)
      const updatedRow = db.prepare(`SELECT * FROM papers WHERE id = ?`).get(paperId)
      return sendJson(res, 200, {
        paper: hydratePaperRow(updatedRow),
        highlights: getHighlights(paperId),
        readingBookmark:
          getReadingBookmarks().find((b) => b.paperId === paperId) || null,
        manuscript: {
          source: manuscript.source,
          isFullText: Boolean(manuscript.isFullText),
          sections: manuscript.sections || [],
          figures: manuscript.figures || [],
          references: manuscript.references || [],
        },
      })
    }

    // 5) Toggle Read Stamp in Reading Ledger
    const readMatch = pathname.match(/^\/api\/papers\/([^/]+)\/read$/)
    if (req.method === 'POST' && readMatch) {
      const paperId = decodeURIComponent(readMatch[1])
      const body = await readJsonBody(req)
      const existing = db.prepare(`SELECT paper_id FROM ledger WHERE paper_id = ?`).get(paperId)

      if (existing) {
        db.prepare(`DELETE FROM ledger WHERE paper_id = ?`).run(paperId)
      } else {
        const row = db.prepare(`SELECT * FROM papers WHERE id = ?`).get(paperId)
        const journal = row?.journal || body.journal || 'Open Access Journal'
        const specialty = row?.specialty || body.specialty || 'Internal Medicine'
        const readMinutes = row?.read_minutes || body.readMinutes || 3
        const title = row?.title || body.title || 'Medical Manuscript'
        db.prepare(
          `INSERT OR REPLACE INTO ledger (paper_id, journal, specialty, read_at, read_minutes, title)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(paperId, journal, specialty, new Date().toISOString(), readMinutes, title)
      }

      return sendJson(res, 200, {
        read: !existing,
        ledgerData: getLedgerData(),
      })
    }

    // 6) Toggle Rounds Reading Queue ("Read Next")
    const queueMatch = pathname.match(/^\/api\/papers\/([^/]+)\/queue$/)
    if (req.method === 'POST' && queueMatch) {
      const paperId = decodeURIComponent(queueMatch[1])
      const existing = db.prepare(`SELECT paper_id FROM paper_queue WHERE paper_id = ?`).get(paperId)
      if (existing) {
        db.prepare(`DELETE FROM paper_queue WHERE paper_id = ?`).run(paperId)
      } else {
        db.prepare(`INSERT OR REPLACE INTO paper_queue (paper_id) VALUES (?)`).run(paperId)
      }
      return sendJson(res, 200, {
        queued: !existing,
        queuedPaperIds: getQueuedPaperIds(),
      })
    }

    // 7) Plugins Management & Custom Open-Access Journal Connector
    if (req.method === 'GET' && pathname === '/api/plugins') {
      return sendJson(res, 200, { plugins: getPlugins() })
    }

    if (req.method === 'POST' && pathname === '/api/plugins/custom') {
      const body = await readJsonBody(req)
      const name = cleanText(body.name, 120)
      const issn = cleanText(body.issn, 9)
      const query = cleanText(body.query, 300)
      const category = cleanText(body.category || 'Custom Open Journal', 60)

      if (!name || (!issn && !query)) {
        return sendJson(res, 400, { error: 'Provide a journal name and an ISSN or search query.' })
      }
      if (issn && !/^\d{4}-?\d{3}[\dXx]$/.test(issn)) {
        return sendJson(res, 400, { error: 'ISSN should look like 1234-5678.' })
      }
      const customCount = Number(db.prepare(`SELECT COUNT(*) AS c FROM plugins WHERE is_core = 0`).get().c || 0)
      if (customCount >= 100) {
        return sendJson(res, 400, { error: 'Too many custom journals.' })
      }

      const id = `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 22)}-${Date.now().toString(36).slice(-4)}`
      const shortCode = name
        .replace(/[^A-Za-z\s]/g, '')
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => w[0].toUpperCase())
        .join('')
        .slice(0, 4) || 'CUST'
      const count = Number(db.prepare(`SELECT COUNT(*) AS c FROM plugins`).get().c || 0)
      const romanNumeral = toRoman(count + 1)

      const builtQuery = issn
        ? `ISSN:${issn} AND OPEN_ACCESS:y${query ? ` AND (${query})` : ''}`
        : `OPEN_ACCESS:y AND (${query})`

      db.prepare(
        `INSERT INTO plugins (
          id, name, short_code, roman_numeral, source_type, endpoint_label,
          official_url, category, description, config_json, enabled, is_core, accent
        ) VALUES (?, ?, ?, ?, 'custom', ?, 'https://europepmc.org', ?, ?, ?, 1, 0, '#C6A15B')`,
      ).run(
        id,
        name,
        shortCode,
        romanNumeral,
        issn ? `ISSN ${issn} · OA` : 'Europe PMC · Custom OA',
        category,
        body.description
          ? cleanText(body.description, 400)
          : `Live open-access feed for ${name} (${issn || query}).`,
        JSON.stringify({ issn: issn || undefined, query: builtQuery }),
      )

      // Immediately sync the newly added custom journal plugin
      await runSync({ pluginIds: [id], force: true })
      return sendJson(res, 201, { plugins: getPlugins(), addedId: id })
    }

    const pluginMatch = pathname.match(/^\/api\/plugins\/([^/]+)$/)
    if (req.method === 'PATCH' && pluginMatch) {
      const pluginId = decodeURIComponent(pluginMatch[1])
      const body = await readJsonBody(req)
      const row = db.prepare(`SELECT enabled FROM plugins WHERE id = ?`).get(pluginId)
      if (!row) return sendJson(res, 404, { error: 'Plugin not found' })
      const nextEnabled = typeof body.enabled === 'boolean' ? (body.enabled ? 1 : 0) : row.enabled ? 0 : 1
      db.prepare(`UPDATE plugins SET enabled = ? WHERE id = ?`).run(nextEnabled, pluginId)

      // If newly enabled and has 0 cached papers, trigger background sync for it
      const paperCnt = Number(
        db.prepare(`SELECT COUNT(*) AS c FROM papers WHERE plugin_id = ?`).get(pluginId)?.c || 0,
      )
      if (nextEnabled === 1 && paperCnt === 0) {
        runSync({ pluginIds: [pluginId], force: true }).catch(() => {})
      }

      return sendJson(res, 200, { plugins: getPlugins() })
    }

    if (req.method === 'DELETE' && pluginMatch) {
      const pluginId = decodeURIComponent(pluginMatch[1])
      const row = db.prepare(`SELECT is_core FROM plugins WHERE id = ?`).get(pluginId)
      if (!row) return sendJson(res, 404, { error: 'Plugin not found' })
      if (row.is_core) return sendJson(res, 400, { error: 'Core archives cannot be deleted, only toggled.' })
      db.prepare(`DELETE FROM plugins WHERE id = ?`).run(pluginId)
      return sendJson(res, 200, { plugins: getPlugins() })
    }

    // 8) Live Sync Trigger (all enabled plugins or topic search)
    if (req.method === 'POST' && pathname === '/api/sync') {
      const body = await readJsonBody(req)
      const syncResult = await runSync({
        pluginIds: body.pluginIds || null,
        topic: body.topic || '',
        force: Boolean(body.force),
      })
      return sendJson(res, 200, syncResult)
    }

    // 9) Library Shelves CRUD
    if (req.method === 'GET' && pathname === '/api/shelves') {
      return sendJson(res, 200, { shelves: getShelves() })
    }

    if (req.method === 'POST' && pathname === '/api/shelves') {
      const body = await readJsonBody(req)
      const name = String(body.name || '').trim()
      if (!name) return sendJson(res, 400, { error: 'Shelf name required' })
      const count = Number(db.prepare(`SELECT COUNT(*) AS c FROM shelves`).get().c || 0)
      const id = `shelf-${Date.now().toString(36)}`
      db.prepare(`INSERT INTO shelves (id, name, roman, sort_order) VALUES (?, ?, ?, ?)`).run(
        id,
        name,
        toRoman(count + 1),
        count,
      )
      return sendJson(res, 201, { shelves: getShelves(), createdId: id })
    }

    const shelfDeleteMatch = pathname.match(/^\/api\/shelves\/([^/]+)$/)
    if (req.method === 'DELETE' && shelfDeleteMatch) {
      const shelfId = decodeURIComponent(shelfDeleteMatch[1])
      if (shelfId === 'saved') {
        return sendJson(res, 400, { error: 'Primary Saved Scrolls shelf cannot be removed.' })
      }
      db.prepare(`DELETE FROM shelves WHERE id = ?`).run(shelfId)
      return sendJson(res, 200, { shelves: getShelves() })
    }

    const shelfToggleMatch = pathname.match(/^\/api\/shelves\/([^/]+)\/toggle$/)
    if (req.method === 'POST' && shelfToggleMatch) {
      const shelfId = decodeURIComponent(shelfToggleMatch[1])
      const body = await readJsonBody(req)
      const paperId = String(body.paperId || '').trim()
      if (!paperId) return sendJson(res, 400, { error: 'paperId required' })

      const exists = db
        .prepare(`SELECT 1 FROM shelf_items WHERE shelf_id = ? AND paper_id = ?`)
        .get(shelfId, paperId)
      if (exists) {
        db.prepare(`DELETE FROM shelf_items WHERE shelf_id = ? AND paper_id = ?`).run(shelfId, paperId)
      } else {
        db.prepare(`INSERT OR IGNORE INTO shelf_items (shelf_id, paper_id) VALUES (?, ?)`).run(
          shelfId,
          paperId,
        )
      }
      return sendJson(res, 200, { shelves: getShelves(), saved: !exists })
    }

    // 10) Reading Ledger & Daily Goal
    if (req.method === 'GET' && pathname === '/api/ledger') {
      return sendJson(res, 200, getLedgerData())
    }

    if (req.method === 'PATCH' && pathname === '/api/ledger/goal') {
      const body = await readJsonBody(req)
      const goal = Math.max(1, Math.min(50, Number(body.dailyGoal) || getDailyGoal()))
      db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('daily_goal', ?)`).run(String(goal))
      return sendJson(res, 200, getLedgerData())
    }

    // 11) Trending Specialties & Journals
    if (req.method === 'GET' && pathname === '/api/trending') {
      return sendJson(res, 200, getTrendingSummary())
    }

    // 12) Persistent Article Highlights & Passage Reading Bookmarks
    if (req.method === 'GET' && pathname === '/api/highlights') {
      const paperId = url.searchParams.get('paperId') || ''
      return sendJson(res, 200, { highlights: getHighlights(paperId) })
    }

    if (req.method === 'POST' && pathname === '/api/highlights') {
      const body = await readJsonBody(req)
      const createdId = createHighlight(body)
      return sendJson(res, 201, {
        createdId,
        highlights: getHighlights(body.paperId || ''),
        allHighlights: getHighlights(),
      })
    }

    const hlDeleteMatch = pathname.match(/^\/api\/highlights\/([^/]+)$/)
    if (req.method === 'DELETE' && hlDeleteMatch) {
      const hlId = decodeURIComponent(hlDeleteMatch[1])
      deleteHighlight(hlId)
      const paperId = url.searchParams.get('paperId') || ''
      return sendJson(res, 200, {
        highlights: paperId ? getHighlights(paperId) : [],
        allHighlights: getHighlights(),
      })
    }

    if (req.method === 'GET' && pathname === '/api/bookmarks') {
      return sendJson(res, 200, { readingBookmarks: getReadingBookmarks() })
    }

    const bmMatch = pathname.match(/^\/api\/papers\/([^/]+)\/bookmark$/)
    if (req.method === 'POST' && bmMatch) {
      const paperId = decodeURIComponent(bmMatch[1])
      const body = await readJsonBody(req)
      upsertReadingBookmark({ ...body, paperId })
      return sendJson(res, 200, { readingBookmarks: getReadingBookmarks() })
    }
    if (req.method === 'DELETE' && bmMatch) {
      const paperId = decodeURIComponent(bmMatch[1])
      deleteReadingBookmark(paperId)
      return sendJson(res, 200, { readingBookmarks: getReadingBookmarks() })
    }

    return sendJson(res, 404, { error: `Unknown API endpoint: ${pathname}` })
  } catch (err) {
    if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message })
    console.error('[clio-api]', err)
    return sendJson(res, 500, { error: 'Internal server error' })
  }
})

// Fetch a paper's full text once, store it in SQLite, and share in-flight requests
const manuscriptInFlight = new Map()
function fetchAndCacheManuscript(paper) {
  if (manuscriptInFlight.has(paper.id)) return manuscriptInFlight.get(paper.id)
  const job = (async () => {
    const manuscript = await fetchPaperManuscript(paper)
    db.prepare(
      `INSERT OR REPLACE INTO manuscripts (
        paper_id, source, is_full_text, sections_json, figures_json, references_json
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      paper.id,
      manuscript.source,
      manuscript.isFullText ? 1 : 0,
      JSON.stringify(manuscript.sections || []),
      JSON.stringify(manuscript.figures || []),
      JSON.stringify(manuscript.references || []),
    )
    const row = db.prepare(`SELECT pmcid, image_url FROM papers WHERE id = ?`).get(paper.id)
    if (manuscript.pmcid && row && !row.pmcid) {
      db.prepare(`UPDATE papers SET pmcid = ? WHERE id = ?`).run(manuscript.pmcid, paper.id)
    }
    if (manuscript.figures?.[0]?.url && row && !row.image_url) {
      db.prepare(`UPDATE papers SET image_url = ? WHERE id = ?`).run(manuscript.figures[0].url, paper.id)
    }
    return manuscript
  })().finally(() => manuscriptInFlight.delete(paper.id))
  manuscriptInFlight.set(paper.id, job)
  return job
}

// Pre-fetch full text for every paper that has none cached yet, newest first,
// so opening a paper in the reader is instant instead of waiting on PubMed Central
let warmingManuscripts = false
let warmAgain = false
async function warmManuscriptCache(concurrency = 3) {
  if (warmingManuscripts) {
    warmAgain = true
    return
  }
  warmingManuscripts = true
  try {
    const rows = db
      .prepare(
        `SELECT p.* FROM papers p
         LEFT JOIN manuscripts m ON m.paper_id = p.id
         WHERE m.paper_id IS NULL
         ORDER BY p.published_date DESC`,
      )
      .all()
    if (!rows.length) return
    console.log(`[clio-api] Pre-fetching full text for ${rows.length} papers...`)
    let next = 0
    let done = 0
    const worker = async () => {
      while (next < rows.length) {
        const row = rows[next++]
        try {
          await fetchAndCacheManuscript(hydratePaperRow(row))
          done++
        } catch {
          // Skip papers whose full text cannot be reached right now; they are retried on open
        }
      }
    }
    await Promise.all(Array.from({ length: concurrency }, worker))
    console.log(`[clio-api] Full text cached for ${done}/${rows.length} papers`)
  } finally {
    warmingManuscripts = false
    if (warmAgain) {
      warmAgain = false
      setTimeout(() => warmManuscriptCache(concurrency).catch(() => {}), 500)
    }
  }
}

// Daily top-up: once every 24h, pull the newest papers from every enabled journal.
// The last run is kept in the database, so restarts don't repeat it or skip it.
const DAILY_MS = 24 * 60 * 60 * 1000
let dailyRunning = false
async function dailyNewestSyncIfDue() {
  if (dailyRunning) return
  const row = db.prepare(`SELECT value FROM settings WHERE key = 'last_daily_sync'`).get()
  const last = row ? Date.parse(row.value) : 0
  if (Date.now() - last < DAILY_MS) return
  dailyRunning = true
  try {
    // wait for any sync already running, then do the newest-first pass
    if (activeSyncPromise) await activeSyncPromise.catch(() => {})
    const r = await runSync({ force: true, newest: true })
    db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('last_daily_sync', ?)`).run(new Date().toISOString())
    console.log(`[clio-api] Daily update: +${r.newCount} new papers (${r.trending.totalPapers} total)`)
  } catch (e) {
    console.log(`[clio-api] Daily update failed, will retry: ${e?.message || e}`)
  } finally {
    dailyRunning = false
  }
}

server.listen(PORT, HOST, () => {
  setTimeout(() => dailyNewestSyncIfDue().catch(() => {}), 20000)
  setInterval(() => dailyNewestSyncIfDue().catch(() => {}), 60 * 60 * 1000)
  setTimeout(() => warmManuscriptCache().catch(() => {}), 1500)
  // Pull papers for sources that have never been synced (e.g. newly added regional journals)
  const neverSynced = getPlugins().filter((p) => p.enabled && !p.lastSyncedAt).map((p) => p.id)
  if (neverSynced.length) {
    setTimeout(() => {
      runSync({ pluginIds: neverSynced, force: true })
        .then((r) => console.log(`[clio-api] First sync for ${neverSynced.length} new sources: +${r.newCount} papers`))
        .catch(() => {})
    }, 4000)
  }
  console.log(`[clio-api] SQLite open-access backend listening on http://${HOST}:${PORT}`)
  enrichPmcFiguresInBackground(36).catch(() => {})
  const ftCount = Number(
    db.prepare(`SELECT COUNT(*) AS c FROM papers WHERE pmcid IS NOT NULL`).get().c || 0,
  )
  if (ftCount <= 25) {
    setTimeout(() => {
      runSync({ force: true })
        .then((r) => {
          console.log(`[clio-api] Full-text OA sync complete: +${r.newCount} manuscripts (${r.trending.totalPapers} total)`)
        })
        .catch((e) => {
          console.log(`[clio-api] Initial OA sync warning: ${e?.message || e}`)
        })
    }, 300)
  }
})
