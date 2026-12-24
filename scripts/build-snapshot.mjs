// Builds the read-only database snapshot that the hosted site serves.
// Runs during every deploy: it pulls the newest papers (and more of the archive), pre-fetches
// full texts within a time budget, then writes a compact copy to server/snapshot/clio.sqlite.
// The working database is kept in the build cache so the archive keeps growing between deploys.
import fs from 'node:fs'
import path from 'node:path'

const WORK_DIR = path.resolve(process.env.CLIO_SNAPSHOT_CACHE || 'node_modules/.cache/clio')
const OUT_DIR = path.resolve('server/snapshot')
const OUT_FILE = path.join(OUT_DIR, 'clio.sqlite')
const BUDGET_MS = Number(process.env.CLIO_BUILD_MINUTES || 20) * 60 * 1000
const started = Date.now()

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
  const deeper = await runSync({ force: true })
  console.log(`[snapshot] archive backfill: +${deeper.newCount}`)
} catch (err) {
  console.log(`[snapshot] sync problem (continuing with what we have): ${err?.message || err}`)
}

await warmManuscriptCache(6, started + BUDGET_MS)

db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('snapshot_built_at', ?)`).run(new Date().toISOString())
db.exec('PRAGMA wal_checkpoint(TRUNCATE)')

fs.mkdirSync(OUT_DIR, { recursive: true })
for (const suffix of ['', '-wal', '-shm', '-journal']) fs.rmSync(OUT_FILE + suffix, { force: true })
db.exec(`VACUUM INTO '${OUT_FILE.replace(/'/g, "''")}'`)

const sizeMb = (fs.statSync(OUT_FILE).size / 1024 / 1024).toFixed(1)
console.log(`[snapshot] ${count()} papers, ${sizeMb} MB, in ${Math.round((Date.now() - started) / 1000)}s`)
process.exit(0)
