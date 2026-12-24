// Vercel entry point: serves the API from the read-only snapshot built at deploy time.
import path from 'node:path'

process.env.CLIO_READONLY = '1'
process.env.CLIO_DB_PATH ||= path.join(process.cwd(), 'server', 'snapshot', 'clio.sqlite')

const { handleRequest } = await import('../server/index.mjs')

export default function handler(req, res) {
  // vercel.json rewrites /api/<path> to this function as ?__path=<path>; restore the original URL
  const url = new URL(req.url || '/', 'http://local')
  const original = url.searchParams.get('__path')
  if (original !== null) {
    url.searchParams.delete('__path')
    const qs = url.searchParams.toString()
    req.url = `/api/${original}${qs ? `?${qs}` : ''}`
  }
  return handleRequest(req, res)
}
