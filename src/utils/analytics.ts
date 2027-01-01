// Small helpers around Google Analytics (gtag is loaded in index.html).
// Only page names and what kind of thing was done are sent: never reading history,
// highlights' text, or anything else stored in the visitor's browser.

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void
  }
}

const SITE_TITLE = 'Clio - Doomscroll Medical Papers'

const PAGE_TITLES: Record<string, string> = {
  '/': SITE_TITLE,
  '/feed': 'Feed · Clio',
  '/library': 'Library · Clio',
  '/plugins': 'Archives · Clio',
  '/ledger': 'Reading Ledger · Clio',
}

export function titleForPath(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '') || '/'
  return PAGE_TITLES[clean] || 'Page not found · Clio'
}

/** Set the tab title for a page. Call it before the address changes, so the page view gets this title. */
export function setPageTitle(pathname: string) {
  document.title = titleForPath(pathname)
}

/** Title shown while a paper is open in the reader */
export function setReaderTitle(paperTitle: string | null, pathname: string) {
  document.title = paperTitle ? `${paperTitle.slice(0, 90)} · Clio` : titleForPath(pathname)
}

type Params = Record<string, string | number | boolean | undefined>

export function track(event: string, params: Params = {}) {
  try {
    window.gtag?.('event', event, params)
  } catch {
    // Analytics must never break the app
  }
}

/** The bits of a paper worth reporting: what was opened, not who opened it */
export function paperParams(paper: { title: string; journal: string; specialty?: string }) {
  return {
    paper_title: paper.title.slice(0, 100),
    journal: paper.journal.slice(0, 100),
    specialty: paper.specialty || '',
  }
}
