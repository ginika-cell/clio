// Builds the read-only database snapshot that the hosted site serves.
// Runs during every deploy: it pulls the newest papers (and more of the archive), pre-fetches
// full texts within a time budget, then writes a compact copy to server/snapshot/clio.sqlite.
// The working database is kept in the build cache when Vercel offers it, so the archive keeps growing
// between deploys; without it the build pages back until it has CLIO_TARGET_PAPERS papers.
import fs from 'node:fs'
import path from 'node:path'

const WORK_DIR = path.resolve(process.env.CLIO_SNAPSHOT_CACHE || 'node_modules/.cache/clio')
const OUT_DIR = path.resolve('server/snapshot')
const OUT_FILE = path.join(OUT_DIR, 'clio.sqlite')
const BUDGET_MS = Number(process.env.CLIO_BUILD_MINUTES || 20) * 60 * 1000
const started = Date.now()
const TARGET = Number(process.env.CLIO_TARGET_PAPERS || 4000)
const MAX_PAGES = Number(process.env.CLIO_BACKFILL_PAGES || 10)
// Vercel caps a deployment at 250 MB. A listed paper (title, abstract, picture link) takes ~10 KB;
// a stored full text ~40 KB. So keep many papers listed, but store full text only for the newest:
// older ones are fetched from the archive the moment someone opens them.
const MAX_KEEP = Number(process.env.CLIO_MAX_PAPERS || 12000)
const MAX_FULLTEXT = Number(process.env.CLIO_MAX_FULLTEXT || 1500)
const BACKFILL_MS = Number(process.env.CLIO_BACKFILL_MINUTES || 8) * 60 * 1000

process.env.CLIO_DATA_DIR = WORK_DIR
process.env.CLIO_NO_AUTO_WARM = '1'
delete process.env.CLIO_READONLY

const { db } = await import('../server/db.mjs')
const { runSync, warmManuscriptCache } = await import('../server/index.mjs')

const count = () => Number(db.prepare('SELECT COUNT(*) AS c FROM papers').get().c)
console.log(`[snapshot] starting with ${count()} papers`)

try {
  const newest = await runSync({ force: true, newest: true })
  console.log(`[snapshot] newest papers: +${newest.newCount}`)
  // Page back through each archive until there is a full set, so a build that starts
  // without the cache (e.g. a manual redeploy) still serves the whole archive
  const backfillEnd = started + BACKFILL_MS
  for (let page = 1; page <= MAX_PAGES && count() < TARGET && Date.now() < backfillEnd; page++) {
    const deeper = await runSync({ force: true })
    console.log(`[snapshot] archive page ${page}: +${deeper.newCount} (now ${count()})`)
    if (deeper.newCount === 0) break
  }
} catch (err) {
  console.log(`[snapshot] sync problem (continuing with what we have): ${err?.message || err}`)
}

await warmManuscriptCache(6, started + BUDGET_MS, MAX_FULLTEXT)

// Drop stored full texts beyond the newest MAX_FULLTEXT papers (the papers themselves stay listed)
const dropped = db
  .prepare(
    `DELETE FROM manuscripts WHERE paper_id NOT IN (SELECT id FROM papers ORDER BY published_date DESC LIMIT ?)`,
  )
  .run(MAX_FULLTEXT).changes
if (dropped) console.log(`[snapshot] ${dropped} older papers will load their full text from the archive when opened`)

// Only past MAX_KEEP papers are the oldest removed from the list altogether
const extra = count() - MAX_KEEP
if (extra > 0) {
  const old = `SELECT id FROM papers ORDER BY published_date ASC, ingested_at ASC LIMIT ${extra}`
  db.exec(`DELETE FROM manuscripts WHERE paper_id IN (${old})`)
  db.exec(`DELETE FROM papers_fts WHERE paper_id IN (${old})`)
  db.exec(`DELETE FROM papers WHERE id IN (${old})`)
  console.log(`[snapshot] trimmed the ${extra} oldest papers (keeping ${MAX_KEEP})`)
}

db.exec(`DELETE FROM papers_fts WHERE paper_id NOT IN (SELECT id FROM papers)`)
db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('snapshot_built_at', ?)`).run(new Date().toISOString())
db.exec('PRAGMA wal_checkpoint(TRUNCATE)')

fs.mkdirSync(OUT_DIR, { recursive: true })
for (const suffix of ['', '-wal', '-shm', '-journal']) fs.rmSync(OUT_FILE + suffix, { force: true })
db.exec(`VACUUM INTO '${OUT_FILE.replace(/'/g, "''")}'`)

const sizeMb = (fs.statSync(OUT_FILE).size / 1024 / 1024).toFixed(1)
console.log(`[snapshot] ${count()} papers, ${sizeMb} MB, in ${Math.round((Date.now() - started) / 1000)}s`)
process.exit(0)
