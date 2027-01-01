import React, { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { LandingPage } from './components/landing/LandingPage'
import { AppTab, ClioAppShell } from './components/app/ClioAppShell'
import { NotFoundPage } from './components/shared/NotFoundPage'
import { useClioStore } from './hooks/useClioStore'
import { useTheme } from './hooks/useTheme'
import { setPageTitle, track } from './utils/analytics'

// The first page view (sent when Google's tag loads) should carry the right title too
setPageTitle(window.location.pathname)

type RouteState =
  | { view: 'landing' }
  | { view: 'app'; tab: AppTab }
  | { view: 'not-found'; path: string }

function parseRoute(pathname: string): RouteState {
  const clean = pathname.replace(/\/+$/, '') || '/'
  if (clean === '/' || clean === '/index.html') return { view: 'landing' }
  if (clean === '/app' || clean === '/feed' || clean === '/stream') return { view: 'app', tab: 'feed' }
  if (clean === '/library') return { view: 'app', tab: 'library' }
  if (clean === '/plugins' || clean === '/archives') return { view: 'app', tab: 'plugins' }
  if (clean === '/ledger') return { view: 'app', tab: 'ledger' }
  return { view: 'not-found', path: pathname }
}

const TAB_PATHS: Record<AppTab, string> = {
  feed: '/feed',
  library: '/library',
  plugins: '/plugins',
  ledger: '/ledger',
}

export function App() {
  const [route, setRoute] = useState<RouteState>(() => parseRoute(window.location.pathname))
  const store = useClioStore()
  const { preference: themePreference, resolvedTheme, setPreference: setThemePreference } = useTheme()

  useEffect(() => {
    const onPopState = () => {
      setPageTitle(window.location.pathname)
      setRoute(parseRoute(window.location.pathname))
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = useCallback((path: string) => {
    if (window.location.pathname !== path) {
      setPageTitle(path)
      window.history.pushState({}, '', path)
    }
    setRoute(parseRoute(path))
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [])

  const handleEnterApp = useCallback(
    (tab: AppTab = 'feed') => {
      track('enter_app', { destination: tab })
      navigate(TAB_PATHS[tab])
    },
    [navigate],
  )

  const handleTabRouteChange = useCallback((tab: AppTab) => {
    const path = TAB_PATHS[tab]
    if (window.location.pathname !== path) {
      setPageTitle(path)
      window.history.pushState({}, '', path)
    }
    setRoute({ view: 'app', tab })
  }, [])

  const handleBackToLanding = useCallback(() => {
    navigate('/')
  }, [navigate])

  return (
    <AnimatePresence mode="wait">
      {route.view === 'landing' ? (
        <motion.div
          key="landing"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35 }}
          className="bg-[var(--clio-bg)] min-h-screen"
        >
          <LandingPage
            plugins={store.corePlugins}
            archiveCount={store.plugins.length}
            onTogglePlugin={store.togglePlugin}
            papers={store.allPapers}
            readPaperIds={store.readPaperIds}
            onToggleRead={store.toggleReadPaper}
            ledger={store.ledger}
            dailyGoal={store.dailyGoal}
            themePreference={themePreference}
            resolvedTheme={resolvedTheme}
            onThemeChange={setThemePreference}
            onEnterApp={handleEnterApp}
          />
        </motion.div>
      ) : route.view === 'app' ? (
        <motion.div
          key="app"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
        >
          <ClioAppShell
            initialTab={route.tab}
            onTabRouteChange={handleTabRouteChange}
            onBackToLanding={handleBackToLanding}
            plugins={store.plugins}
            onTogglePlugin={store.togglePlugin}
            onAddCustomPlugin={store.addCustomPlugin}
            onDeleteCustomPlugin={store.deleteCustomPlugin}
            allPapers={store.allPapers}
            feedPapers={store.feedPapers}
            feedTotal={store.feedTotal}
            hasMore={store.hasMore}
            isLoadingFeed={store.isLoadingFeed}
            isLoadingMore={store.isLoadingMore}
            onLoadMore={store.loadMoreFeed}
            feedTab={store.feedTab}
            onFeedTabChange={store.setFeedTab}
            topicFilter={store.topicFilter}
            onTopicChange={store.setTopicFilter}
            evidenceFilter={store.evidenceFilter}
            onEvidenceChange={store.setEvidenceFilter}
            pluginFilter={store.pluginFilter}
            onPluginFilterChange={store.setPluginFilter}
            journalFilter={store.journalFilter}
            onJournalFilterChange={store.setJournalFilter}
            highlights={store.allHighlights}
            readingBookmarks={store.readingBookmarks}
            onAddHighlight={store.addHighlight}
            onRemoveHighlight={store.removeHighlight}
            onSaveReadingSpot={store.saveReadingSpot}
            onRemoveReadingSpot={store.removeReadingSpot}
            searchQuery={store.searchQuery}
            onSearchChange={store.setSearchQuery}
            isSyncing={store.isSyncing}
            lastSyncedAt={store.lastSyncedAt}
            pendingNewCount={store.pendingNewCount}
            onApplyPendingNew={store.applyPendingNewPapers}
            onSync={store.syncLiveJournals}
            shelves={store.shelves}
            savedPaperIds={store.savedPaperIds}
            onToggleShelf={store.toggleSaveToShelf}
            onCreateShelf={store.createShelf}
            onDeleteShelf={store.deleteShelf}
            queuedPaperIds={store.queuedPaperIds}
            onToggleQueue={store.toggleQueuePaper}
            ledger={store.ledger}
            ledgerStats={store.ledgerStats}
            readPaperIds={store.readPaperIds}
            onToggleRead={store.toggleReadPaper}
            dailyGoal={store.dailyGoal}
            onDailyGoalChange={store.setDailyGoal}
            trending={store.trending}
            themePreference={themePreference}
            onThemeChange={setThemePreference}
          />
        </motion.div>
      ) : (
        <motion.div
          key="not-found"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
        >
          <NotFoundPage
            requestedPath={route.path}
            themePreference={themePreference}
            resolvedTheme={resolvedTheme}
            onThemeChange={setThemePreference}
            onGoHome={handleBackToLanding}
            onOpenFeed={() => handleEnterApp('feed')}
          />
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export default App
