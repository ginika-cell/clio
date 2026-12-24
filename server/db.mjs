// SQLite + FTS5 Persistence & Ranking Engine for Clio (using Node v24 built-in node:sqlite)

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { SEED_LEDGER, SEED_PAPERS, SEED_PLUGINS, SEED_SHELVES } from './seedData.mjs'
import { normalizeDoi } from './extractors.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.join(__dirname, 'data')
const DB_PATH = path.join(DATA_DIR, 'clio.sqlite')

fs.mkdirSync(DATA_DIR, { recursive: true })

export const db = new DatabaseSync(DB_PATH)

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS plugins (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    short_code TEXT NOT NULL,
    roman_numeral TEXT NOT NULL,
    source_type TEXT NOT NULL,
    endpoint_label TEXT NOT NULL,
    official_url TEXT DEFAULT '',
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    config_json TEXT NOT NULL DEFAULT '{}',
    enabled INTEGER NOT NULL DEFAULT 1,
    is_core INTEGER NOT NULL DEFAULT 0,
    accent TEXT NOT NULL DEFAULT '#B91C3C',
    cursor_mark TEXT DEFAULT '*',
    last_synced_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS papers (
    id TEXT PRIMARY KEY,
    doi TEXT UNIQUE,
    pmid TEXT,
    pmcid TEXT,
    plugin_id TEXT NOT NULL,
    journal TEXT NOT NULL,
    journal_abbrev TEXT NOT NULL,
    title TEXT NOT NULL,
    title_norm TEXT NOT NULL,
    authors_json TEXT NOT NULL,
    published_date TEXT NOT NULL,
    specialty TEXT NOT NULL,
    evidence_level TEXT NOT NULL,
    sample_size TEXT,
    sample_n INTEGER NOT NULL DEFAULT 0,
    citations INTEGER NOT NULL DEFAULT 0,
    read_minutes INTEGER NOT NULL DEFAULT 3,
    is_open_access INTEGER NOT NULL DEFAULT 1,
    is_curated INTEGER NOT NULL DEFAULT 0,
    oa_pdf_url TEXT,
    url TEXT NOT NULL,
    license TEXT DEFAULT 'Open Access',
    tldr TEXT DEFAULT '',
    pico_json TEXT NOT NULL,
    abstract TEXT NOT NULL,
    structured_abstract_json TEXT NOT NULL DEFAULT '[]',
    visual_metrics_json TEXT NOT NULL DEFAULT '[]',
    ingested_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_papers_plugin ON papers(plugin_id);
  CREATE INDEX IF NOT EXISTS idx_papers_specialty ON papers(specialty);
  CREATE INDEX IF NOT EXISTS idx_papers_pubdate ON papers(published_date DESC);
  CREATE INDEX IF NOT EXISTS idx_papers_title_norm ON papers(title_norm);

  CREATE VIRTUAL TABLE IF NOT EXISTS papers_fts USING fts5(
    paper_id UNINDEXED,
    title,
    abstract,
    tldr,
    journal,
    authors,
    specialty,
    doi
  );

  CREATE TABLE IF NOT EXISTS shelves (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    roman TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS shelf_items (
    shelf_id TEXT NOT NULL,
    paper_id TEXT NOT NULL,
    saved_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (shelf_id, paper_id),
    FOREIGN KEY (shelf_id) REFERENCES shelves(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS ledger (
    paper_id TEXT PRIMARY KEY,
    journal TEXT NOT NULL,
    specialty TEXT NOT NULL,
    read_at TEXT NOT NULL,
    read_minutes INTEGER NOT NULL DEFAULT 3,
    title TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS paper_queue (
    paper_id TEXT PRIMARY KEY,
    queued_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS manuscripts (
    paper_id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    is_full_text INTEGER NOT NULL DEFAULT 0,
    sections_json TEXT NOT NULL DEFAULT '[]',
    figures_json TEXT NOT NULL DEFAULT '[]',
    references_json TEXT NOT NULL DEFAULT '[]',
    fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS highlights (
    id TEXT PRIMARY KEY,
    paper_id TEXT NOT NULL,
    paper_title TEXT NOT NULL,
    journal TEXT NOT NULL,
    section_id TEXT NOT NULL,
    section_heading TEXT NOT NULL,
    quote TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT 'gold',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_highlights_paper ON highlights(paper_id);

  CREATE TABLE IF NOT EXISTS reading_bookmarks (
    paper_id TEXT PRIMARY KEY,
    paper_title TEXT NOT NULL,
    journal TEXT NOT NULL,
    section_id TEXT NOT NULL,
    section_heading TEXT NOT NULL,
    scroll_pct INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`)

try {
  db.exec(`ALTER TABLE papers ADD COLUMN image_url TEXT`)
} catch {
  // Column already exists
}

function normalizeTitleKey(title) {
  return (title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 140)
}

function syncPaperToFts(paper) {
  db.prepare(`DELETE FROM papers_fts WHERE paper_id = ?`).run(paper.id)
  db.prepare(
    `INSERT INTO papers_fts (paper_id, title, abstract, tldr, journal, authors, specialty, doi)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    paper.id,
    paper.title,
    paper.abstract,
    paper.tldr || '',
    paper.journal,
    (paper.authors || []).join(' '),
    paper.specialty,
    paper.doi || '',
  )
}

// Links come from outside sources: only pass through plain http(s) URLs, never javascript: etc.
export function safeHttpUrl(value) {
  if (!value) return ''
  try {
    const u = new URL(String(value))
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : ''
  } catch {
    return ''
  }
}

export function upsertPaper(paper) {
  const doi = normalizeDoi(paper.doi) || null
  const titleNorm = normalizeTitleKey(paper.title)
  if (!titleNorm) return { inserted: false, id: null }

  const existing = doi
    ? db.prepare(`SELECT * FROM papers WHERE doi = ? OR title_norm = ? LIMIT 1`).get(doi, titleNorm)
    : db.prepare(`SELECT * FROM papers WHERE title_norm = ? LIMIT 1`).get(titleNorm)

  if (existing) {
    // Merge richest metadata without creating duplicate tweets
    const mergedCitations = Math.max(existing.citations || 0, paper.citations || 0)
    const mergedPdf = existing.oa_pdf_url || paper.oaPdfUrl || null
    const mergedPmcid = existing.pmcid || paper.pmcid || null
    const mergedPmid = existing.pmid || paper.pmid || null
    const existingMetrics = JSON.parse(existing.visual_metrics_json || '[]')
    const nextMetrics =
      existingMetrics.length >= (paper.visualMetrics || []).length
        ? existingMetrics
        : paper.visualMetrics || []
    const existingSections = JSON.parse(existing.structured_abstract_json || '[]')
    const nextSections =
      existingSections.length >= (paper.structuredAbstract || []).length
        ? existingSections
        : paper.structuredAbstract || []
    const nextTldr =
      paper.tldr && (!existing.tldr || paper.tldr.length > existing.tldr.length)
        ? paper.tldr
        : existing.tldr

    db.prepare(
      `UPDATE papers
       SET citations = ?,
           oa_pdf_url = ?,
           pmcid = ?,
           pmid = ?,
           tldr = ?,
           visual_metrics_json = ?,
           structured_abstract_json = ?
       WHERE id = ?`,
    ).run(
      mergedCitations,
      mergedPdf,
      mergedPmcid,
      mergedPmid,
      nextTldr || '',
      JSON.stringify(nextMetrics),
      JSON.stringify(nextSections),
      existing.id,
    )
    return { inserted: false, id: existing.id }
  }

  db.prepare(
    `INSERT INTO papers (
      id, doi, pmid, pmcid, plugin_id, journal, journal_abbrev, title, title_norm,
      authors_json, published_date, specialty, evidence_level, sample_size, sample_n,
      citations, read_minutes, is_open_access, is_curated, oa_pdf_url, url, license,
      tldr, pico_json, abstract, structured_abstract_json, visual_metrics_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    paper.id,
    doi,
    paper.pmid || null,
    paper.pmcid || null,
    paper.pluginId,
    paper.journal,
    paper.journalAbbrev,
    paper.title,
    titleNorm,
    JSON.stringify(paper.authors || []),
    paper.publishedDate,
    paper.specialty,
    paper.evidenceLevel,
    paper.sampleSize || null,
    paper.sampleN || 0,
    paper.citations || 0,
    paper.readMinutes || 3,
    paper.isOpenAccess ? 1 : 0,
    paper.isCurated ? 1 : 0,
    paper.oaPdfUrl || null,
    paper.url,
    paper.license || 'Open Access',
    paper.tldr || '',
    JSON.stringify(paper.pico),
    paper.abstract,
    JSON.stringify(paper.structuredAbstract || []),
    JSON.stringify(paper.visualMetrics || []),
  )

  syncPaperToFts({ ...paper, doi })
  return { inserted: true, id: paper.id }
}

const GENERAL_PLATES = [
  '/assets/plates/plate-clinical.jpg',
  '/assets/plates/plate-cardiology.jpg',
  '/assets/plates/plate-neurology.jpg',
  '/assets/plates/plate-oncology.jpg',
  '/assets/plates/plate-endocrinology.jpg',
  '/assets/plates/plate-infectious.jpg',
  '/assets/plates/plate-pulmonology.jpg',
  '/assets/plates/plate-nephrology.jpg',
]

function hashString(str = '') {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

function resolveSpecialtyPlate(row) {
  const hay = `${row.title || ''} ${row.specialty || ''} ${row.abstract || ''}`.toLowerCase()
  if (/\b(lung|pulmon|respirat|asthma|copd|bronch|bronquit|ventilat|pneumonia|airway|thorac|oxygen)\b/.test(hay)) {
    return '/assets/plates/plate-pulmonology.jpg'
  }
  if (/\b(diabetes|obesity|semaglutide|glp-1|tirzepatide|insulin|metabolic|thyroid|endocrin|bmi|cortisol|acth|hormon|glucose|lipid)\b/.test(hay)) {
    return '/assets/plates/plate-endocrinology.jpg'
  }
  if (/\b(cardiac|cardiovascular|heart|myocardial|coronary|atrial|ecg|aortic|mace|arrhythmia|hypertens|vascular|arter|stroke volume|blood pressure)\b/.test(hay)) {
    return '/assets/plates/plate-cardiology.jpg'
  }
  if (/\b(stroke|thrombectomy|brain|neuro|alzheimer|dementia|parkinson|epilep|psychiatric|depress|schizophren|cognit|migraine|headache|spinal|mental|sleep|anxiety)\b/.test(hay)) {
    return '/assets/plates/plate-neurology.jpg'
  }
  if (/\b(cancer|tumor|tumour|oncol|carcinoma|chemotherap|immunotherap|ctdna|leukemia|lymphoma|colorectal|melanoma|dna|gene|genom|proteom|cell|blood component|hematol)\b/.test(hay)) {
    return '/assets/plates/plate-oncology.jpg'
  }
  if (/\b(infect|antibiotic|beta-lactam|sepsis|viral|virus|vaccine|hiv|malaria|tuberculosis|bacter|antimicrobial|pathogen|immune|autoimmun|inflammat)\b/.test(hay)) {
    return '/assets/plates/plate-infectious.jpg'
  }
  if (/\b(renal|kidney|nephro|dialysis|glomerul|hepatic|liver|gastro|gut|urolog)\b/.test(hay)) {
    return '/assets/plates/plate-nephrology.jpg'
  }
  // Varied museum plate selection by deterministic paper ID hash so adjacent general trials never look identical
  const pool = ['/assets/plates/plate-clinical.jpg', ...GENERAL_PLATES]
  return pool[hashString(row.id || row.title || '') % pool.length]
}

export function hydratePaperRow(row) {
  if (!row) return null
  const fallbackImage = resolveSpecialtyPlate(row)
  return {
    id: row.id,
    pluginId: row.plugin_id,
    journal: row.journal,
    journalAbbrev: row.journal_abbrev,
    title: row.title,
    authors: JSON.parse(row.authors_json || '[]'),
    publishedDate: row.published_date,
    specialty: row.specialty,
    evidenceLevel: row.evidence_level,
    sampleSize: row.sample_size || undefined,
    sampleN: row.sample_n || 0,
    doi: row.doi || undefined,
    pmid: row.pmid || undefined,
    pmcid: row.pmcid || undefined,
    url: safeHttpUrl(row.url),
    oaPdfUrl: safeHttpUrl(row.oa_pdf_url) || undefined,
    imageUrl: row.image_url || fallbackImage,
    fallbackImageUrl: fallbackImage,
    license: row.license || 'Open Access',
    citations: row.citations || 0,
    readMinutes: row.read_minutes || 3,
    isOpenAccess: Boolean(row.is_open_access),
    isLive: !row.is_curated,
    isCurated: Boolean(row.is_curated),
    tldr: row.tldr || '',
    pico: JSON.parse(row.pico_json || '{}'),
    abstract: row.abstract,
    structuredAbstract: JSON.parse(row.structured_abstract_json || '[]'),
    visualMetrics: JSON.parse(row.visual_metrics_json || '[]'),
  }
}

export function seedDatabaseIfNeeded() {
  // Upsert core & catalog plugins without clobbering user enabled states
  const existingPluginCount = db.prepare(`SELECT COUNT(*) AS c FROM plugins`).get().c
  const insertPluginStmt = db.prepare(`
    INSERT OR IGNORE INTO plugins (
      id, name, short_code, roman_numeral, source_type, endpoint_label,
      official_url, category, description, config_json, enabled, is_core, accent
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  for (const p of SEED_PLUGINS) {
    insertPluginStmt.run(
      p.id,
      p.name,
      p.shortCode,
      p.romanNumeral,
      p.sourceType,
      p.endpointLabel,
      p.officialUrl,
      p.category,
      p.description,
      JSON.stringify(p.config || {}),
      p.enabled,
      p.isCore,
      p.accent,
    )
    if (p.isCore || !p.id.startsWith('custom-')) {
      db.prepare(`UPDATE plugins SET config_json = ? WHERE id = ?`).run(
        JSON.stringify(p.config || {}),
        p.id,
      )
    }
  }

  const paperCount = db.prepare(`SELECT COUNT(*) AS c FROM papers`).get().c
  if (paperCount === 0) {
    for (const sp of SEED_PAPERS) {
      upsertPaper(sp)
    }
  }

  const shelfCount = db.prepare(`SELECT COUNT(*) AS c FROM shelves`).get().c
  if (shelfCount === 0) {
    const insShelf = db.prepare(`INSERT INTO shelves (id, name, roman, sort_order) VALUES (?, ?, ?, ?)`)
    const insItem = db.prepare(`INSERT OR IGNORE INTO shelf_items (shelf_id, paper_id) VALUES (?, ?)`)
    SEED_SHELVES.forEach((s, idx) => {
      insShelf.run(s.id, s.name, s.roman, idx)
      s.paperIds.forEach((pid) => insItem.run(s.id, pid))
    })
  }

  if (existingPluginCount === 0) {
    const insLedger = db.prepare(
      `INSERT OR IGNORE INTO ledger (paper_id, journal, specialty, read_at, read_minutes, title)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    for (const entry of SEED_LEDGER) {
      const readAt = new Date(Date.now() - entry.hoursAgo * 3600 * 1000).toISOString()
      insLedger.run(entry.paperId, entry.journal, entry.specialty, readAt, entry.readMinutes, entry.title)
    }
    db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('daily_goal', '5')`).run()
  }
}

// Region for the built-in sources that predate per-plugin regions
const PLUGIN_REGIONS = {
  'jama-open': 'North America',
  'plos-med': 'North America',
  'bmj-open': 'Europe',
  'lancet-oa': 'Europe',
  'comms-med': 'Europe',
}

export function getPlugins() {
  const counts = db.prepare(`SELECT plugin_id, COUNT(*) AS cnt FROM papers GROUP BY plugin_id`).all()
  const countMap = new Map(counts.map((r) => [r.plugin_id, Number(r.cnt)]))

  return db
    .prepare(`SELECT * FROM plugins ORDER BY is_core DESC, created_at ASC`)
    .all()
    .map((row) => ({
      id: row.id,
      name: row.name,
      shortCode: row.short_code,
      romanNumeral: row.roman_numeral,
      sourceType: row.source_type,
      endpointLabel: row.endpoint_label,
      officialUrl: row.official_url,
      category: row.category,
      description: row.description,
      config: JSON.parse(row.config_json || '{}'),
      region: JSON.parse(row.config_json || '{}').region || PLUGIN_REGIONS[row.id] || 'Global',
      enabled: Boolean(row.enabled),
      isCore: Boolean(row.is_core),
      isCustom: row.source_type === 'custom',
      accent: row.accent,
      cursorMark: row.cursor_mark || '*',
      lastSyncedAt: row.last_synced_at,
      lastError: row.last_error,
      liveCount: countMap.get(row.id) || 0,
    }))
}

export function getShelves() {
  const shelves = db.prepare(`SELECT * FROM shelves ORDER BY sort_order ASC, created_at ASC`).all()
  const items = db.prepare(`SELECT shelf_id, paper_id FROM shelf_items ORDER BY saved_at DESC`).all()
  const byShelf = new Map()
  for (const it of items) {
    if (!byShelf.has(it.shelf_id)) byShelf.set(it.shelf_id, [])
    byShelf.get(it.shelf_id).push(it.paper_id)
  }
  return shelves.map((s) => ({
    id: s.id,
    name: s.name,
    roman: s.roman,
    paperIds: byShelf.get(s.id) || [],
  }))
}

export function getQueuedPaperIds() {
  return db
    .prepare(`SELECT paper_id FROM paper_queue ORDER BY queued_at DESC`)
    .all()
    .map((r) => r.paper_id)
}

export function getDailyGoal() {
  const row = db.prepare(`SELECT value FROM settings WHERE key = 'daily_goal'`).get()
  return row ? Math.max(1, parseInt(row.value, 10) || 5) : 5
}

export function getLedgerData() {
  const entries = db
    .prepare(`SELECT * FROM ledger ORDER BY read_at DESC`)
    .all()
    .map((r) => ({
      paperId: r.paper_id,
      journal: r.journal,
      specialty: r.specialty,
      readAt: r.read_at,
      readMinutes: r.read_minutes,
      title: r.title,
    }))

  const dailyGoal = getDailyGoal()
  const todayKey = new Date().toISOString().slice(0, 10)
  const byDay = new Map()
  for (const e of entries) {
    const day = (e.readAt || '').slice(0, 10)
    if (day) byDay.set(day, (byDay.get(day) || 0) + 1)
  }

  const todayCount = byDay.get(todayKey) || 0

  // Compute reading streak (consecutive days up to today or yesterday)
  let streakDays = 0
  const cursor = new Date()
  if (!byDay.has(todayKey)) {
    cursor.setUTCDate(cursor.getUTCDate() - 1)
  }
  for (let i = 0; i < 365; i++) {
    const key = cursor.toISOString().slice(0, 10)
    if (byDay.has(key)) {
      streakDays++
      cursor.setUTCDate(cursor.getUTCDate() - 1)
    } else {
      break
    }
  }

  // Last 14 days activity series
  const activity14d = []
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400 * 1000)
    const key = d.toISOString().slice(0, 10)
    activity14d.push({
      date: key,
      label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      count: byDay.get(key) || 0,
    })
  }

  return {
    entries,
    dailyGoal,
    todayCount,
    streakDays: Math.max(streakDays, entries.length > 0 ? 1 : 0),
    totalMinutes: entries.reduce((sum, e) => sum + (e.readMinutes || 0), 0),
    activity14d,
  }
}

function buildFtsMatchQuery(rawQuery) {
  const tokens = (rawQuery || '')
    .trim()
    .replace(/["'*^():]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2)
  if (!tokens.length) return null
  return tokens.map((t) => `"${t.replace(/"/g, '')}"*`).join(' AND ')
}

const RIGOR_WEIGHT = {
  'Double-Blind RCT': 26,
  'Phase III Trial': 26,
  'Meta-Analysis': 23,
  'Systematic Review': 19,
  'Prospective Cohort': 16,
  'Clinical Study': 11,
  Preprint: 8,
}

export function queryFeed({
  tab = 'for-you',
  specialty = 'All',
  evidence = 'All',
  pluginId = '',
  journal = '',
  q = '',
  offset = 0,
  limit = 15,
} = {}) {
  const enabledIds = db
    .prepare(`SELECT id FROM plugins WHERE enabled = 1`)
    .all()
    .map((r) => r.id)

  if (enabledIds.length === 0 && !pluginId && !journal && tab !== 'queue' && tab !== 'saved') {
    return { papers: [], total: 0, hasMore: false, nextOffset: 0 }
  }

  const where = []
  const params = []

  // A journal view shows every paper we hold from that journal, whichever source fetched it
  if (journal) {
    where.push(`LOWER(p.journal) = LOWER(?)`)
    params.push(journal)
  }

  if (pluginId) {
    where.push(`p.plugin_id = ?`)
    params.push(pluginId)
  } else if (!journal && tab !== 'queue' && tab !== 'saved' && tab !== 'read') {
    where.push(`p.plugin_id IN (${enabledIds.map(() => '?').join(',')})`)
    params.push(...enabledIds)
  }

  if (specialty && specialty !== 'All') {
    where.push(`(LOWER(p.specialty) = LOWER(?) OR LOWER(p.title) LIKE ? OR LOWER(p.abstract) LIKE ?)`)
    const like = `%${specialty.toLowerCase()}%`
    params.push(specialty, like, like)
  }

  if (evidence && evidence !== 'All') {
    if (evidence === 'RCT / Trial') {
      where.push(`p.evidence_level IN ('Double-Blind RCT', 'Phase III Trial')`)
    } else if (evidence === 'Meta-Analysis') {
      where.push(`p.evidence_level IN ('Meta-Analysis', 'Systematic Review')`)
    } else if (evidence === 'Cohort') {
      where.push(`p.evidence_level = 'Prospective Cohort'`)
    } else if (evidence === 'Preprint') {
      where.push(`p.evidence_level = 'Preprint'`)
    }
  }

  if (tab === 'unread') {
    where.push(`p.id NOT IN (SELECT paper_id FROM ledger)`)
  } else if (tab === 'read') {
    where.push(`p.id IN (SELECT paper_id FROM ledger)`)
  } else if (tab === 'queue') {
    where.push(`p.id IN (SELECT paper_id FROM paper_queue)`)
  } else if (tab === 'high-impact') {
    where.push(
      `(p.evidence_level IN ('Double-Blind RCT', 'Phase III Trial', 'Meta-Analysis', 'Systematic Review') OR p.citations >= 15)`,
    )
  }

  const ftsQuery = buildFtsMatchQuery(q)
  let sql = `SELECT p.* FROM papers p`
  if (ftsQuery) {
    sql += ` JOIN papers_fts f ON f.paper_id = p.id`
    where.push(`papers_fts MATCH ?`)
    params.push(ftsQuery)
  }

  if (where.length > 0) {
    sql += ` WHERE ${where.join(' AND ')}`
  }

  if (tab === 'latest') {
    sql += ` ORDER BY p.published_date DESC, p.ingested_at DESC`
  } else if (tab === 'high-impact') {
    sql += ` ORDER BY p.citations DESC, p.sample_n DESC, p.published_date DESC`
  } else {
    sql += ` ORDER BY p.published_date DESC`
  }

  const rows = db.prepare(sql).all(...params)
  let hydrated = rows.map(hydratePaperRow)

  // Personalized Twitter-style "For You" ranking + source interleaving so no single journal floods the timeline
  if (tab === 'for-you' && !ftsQuery) {
    const specAffinity = new Map()
    const ledgerSpecs = db.prepare(`SELECT specialty, COUNT(*) AS cnt FROM ledger GROUP BY specialty`).all()
    for (const r of ledgerSpecs) {
      specAffinity.set(r.specialty, Math.min(12, Number(r.cnt) * 3))
    }

    const nowMs = Date.now()
    const scored = hydrated.map((p) => {
      const ageDays = Math.max(
        0,
        (nowMs - new Date(p.publishedDate || Date.now()).getTime()) / (86400 * 1000),
      )
      const recencyScore = Math.max(0, 28 - ageDays * 0.35)
      const rigorScore = RIGOR_WEIGHT[p.evidenceLevel] || 10
      const metricBonus = (p.visualMetrics?.length || 0) > 0 ? 12 : 0
      const citationBonus = Math.min(16, Math.log10((p.citations || 0) + 1) * 6)
      const affinityBonus = specAffinity.get(p.specialty) || 0
      const fullTextBonus =
        p.pmcid || (p.doi && p.doi.startsWith('10.1371/')) ? 35 : 0
      const realFigBonus = p.imageUrl && p.imageUrl.startsWith('/api/figure') ? 10 : 0
      return {
        paper: p,
        score:
          recencyScore +
          rigorScore +
          metricBonus +
          citationBonus +
          affinityBonus +
          fullTextBonus +
          realFigBonus,
      }
    })

    scored.sort((a, b) => b.score - a.score)

    // Round-robin diversity pass across pluginId buckets so adjacent cards come from diverse journals
    const buckets = new Map()
    for (const item of scored) {
      const key = item.paper.pluginId
      if (!buckets.has(key)) buckets.set(key, [])
      buckets.get(key).push(item.paper)
    }
    const interleaved = []
    let added = true
    while (added) {
      added = false
      for (const list of buckets.values()) {
        if (list.length > 0) {
          interleaved.push(list.shift())
          added = true
        }
      }
    }
    hydrated = interleaved
  }

  const total = hydrated.length
  const safeOffset = Math.max(0, Number(offset) || 0)
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 15))
  const slice = hydrated.slice(safeOffset, safeOffset + safeLimit)

  return {
    papers: slice,
    total,
    hasMore: safeOffset + slice.length < total,
    nextOffset: safeOffset + slice.length,
  }
}

export function getTrendingSummary() {
  const totalPapers = Number(db.prepare(`SELECT COUNT(*) AS c FROM papers`).get().c || 0)

  const specialties = db
    .prepare(
      `SELECT specialty, COUNT(*) AS count
       FROM papers
       GROUP BY specialty
       ORDER BY count DESC
       LIMIT 7`,
    )
    .all()
    .map((r) => {
      const top = db
        .prepare(
          `SELECT title, journal_abbrev, evidence_level
           FROM papers
           WHERE specialty = ?
           ORDER BY citations DESC, published_date DESC
           LIMIT 1`,
        )
        .get(r.specialty)
      return {
        specialty: r.specialty,
        count: Number(r.count),
        headline: top?.title || '',
        journalAbbrev: top?.journal_abbrev || 'OA',
        evidenceLevel: top?.evidence_level || 'Clinical Study',
      }
    })

  const topJournals = db
    .prepare(
      `SELECT journal, journal_abbrev, COUNT(*) AS count
       FROM papers
       GROUP BY journal
       ORDER BY count DESC
       LIMIT 6`,
    )
    .all()
    .map((r) => ({
      journal: r.journal,
      journalAbbrev: r.journal_abbrev,
      count: Number(r.count),
    }))

  return {
    totalPapers,
    specialties,
    topJournals,
  }
}

export function getHighlights(paperId = '') {
  if (paperId) {
    return db
      .prepare(`SELECT * FROM highlights WHERE paper_id = ? ORDER BY created_at ASC`)
      .all(paperId)
      .map((r) => ({
        id: r.id,
        paperId: r.paper_id,
        paperTitle: r.paper_title,
        journal: r.journal,
        sectionId: r.section_id,
        sectionHeading: r.section_heading,
        quote: r.quote,
        color: r.color,
        createdAt: r.created_at,
      }))
  }
  return db
    .prepare(`SELECT * FROM highlights ORDER BY created_at DESC LIMIT 200`)
    .all()
    .map((r) => ({
      id: r.id,
      paperId: r.paper_id,
      paperTitle: r.paper_title,
      journal: r.journal,
      sectionId: r.section_id,
      sectionHeading: r.section_heading,
      quote: r.quote,
      color: r.color,
      createdAt: r.created_at,
    }))
}

export function createHighlight({
  paperId,
  paperTitle,
  journal,
  sectionId,
  sectionHeading,
  quote,
  color = 'gold',
}) {
  const cleanQuote = String(quote || '').trim().slice(0, 1200)
  if (!paperId || cleanQuote.length < 4) return null

  const existing = db
    .prepare(`SELECT id FROM highlights WHERE paper_id = ? AND quote = ? LIMIT 1`)
    .get(paperId, cleanQuote)
  if (existing) {
    db.prepare(`UPDATE highlights SET color = ? WHERE id = ?`).run(color, existing.id)
    return existing.id
  }

  const id = `hl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  db.prepare(
    `INSERT INTO highlights (id, paper_id, paper_title, journal, section_id, section_heading, quote, color)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    paperId,
    paperTitle || 'Medical Article',
    journal || 'Open Access Journal',
    sectionId || 'sec-1',
    sectionHeading || 'Article',
    cleanQuote,
    color,
  )
  return id
}

export function deleteHighlight(id) {
  db.prepare(`DELETE FROM highlights WHERE id = ?`).run(id)
}

export function getReadingBookmarks() {
  return db
    .prepare(`SELECT * FROM reading_bookmarks ORDER BY updated_at DESC`)
    .all()
    .map((r) => ({
      paperId: r.paper_id,
      paperTitle: r.paper_title,
      journal: r.journal,
      sectionId: r.section_id,
      sectionHeading: r.section_heading,
      scrollPct: r.scroll_pct,
      updatedAt: r.updated_at,
    }))
}

export function upsertReadingBookmark({
  paperId,
  paperTitle,
  journal,
  sectionId,
  sectionHeading,
  scrollPct = 0,
}) {
  db.prepare(
    `INSERT OR REPLACE INTO reading_bookmarks (
      paper_id, paper_title, journal, section_id, section_heading, scroll_pct, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
  ).run(
    paperId,
    paperTitle || 'Medical Article',
    journal || 'Open Access Journal',
    sectionId || 'sec-1',
    sectionHeading || 'Article',
    Math.max(0, Math.min(100, Math.round(Number(scrollPct) || 0))),
  )
}

export function deleteReadingBookmark(paperId) {
  db.prepare(`DELETE FROM reading_bookmarks WHERE paper_id = ?`).run(paperId)
}
