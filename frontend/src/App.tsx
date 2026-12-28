import { untracked, useComputed, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { startJobEvents, useJobs } from './context/JobsContext'
import { ConfirmDialog } from './context/ConfirmContext'
import { InstallPreviewHost } from './components/InstallPreview'
import { startUserDataLoad } from './context/UserDataContext'
import { bump } from './context/RefreshSignal'
import { startWindowSync } from './context/windowSync'
import { startTextSize } from './context/TextSizeSignal'
import { startFullscreenTracking } from './context/FullscreenSignal'
import { startInstalledPackagesPolling } from './context/InstalledPackagesSignal'
import { startSystemInfoPolling } from './context/SystemInfoSignal'
import { startOutdatedPolling } from './context/OutdatedSignal'
import { startUpdateCount, updateCountSignal } from './context/UpdateCountSignal'
import { useUpdateAvailable, startUpdateAvailablePolling } from './context/UpdateAvailableSignal'
import { capabilitiesSignal, startCapabilitiesLoad, useCapabilities } from './context/CapabilitiesSignal'
import { ensureServicesLoaded } from './context/ServicesSignal'
import { ensureAppStoreLoaded } from './context/AppStoreSignal'
import Sidebar, { navItems, type ViewKey } from './components/Sidebar'
import AppMenu from './components/AppMenu'
import Toolbar from './components/Toolbar'
import AssistantPanel from './components/AssistantPanel'
import { panelOpenSignal, startAssistantEvents, chatEnabledSignal } from './context/AssistantChatSignal'
import { projectSetupSignal, startProjectEvents } from './context/ProjectSetupSignal'
import JobConsole from './components/JobConsole'
import Toasts from './components/Toasts'
import RestartBanner from './components/RestartBanner'
import IntelNotice from './components/IntelNotice'
import { dismissIntelNotice, intelNoticeSignal, startIntelNoticeLoad } from './context/IntelNoticeSignal'
import SetupChecklist from './components/SetupChecklist'
import { startSetupChecklist } from './context/SetupSignal'
import CommandPalette from './components/CommandPalette'
import GuideCursor from './components/GuideCursor'
import { startGuideEvents } from './context/GuideCursorSignal'
import { viewRequestSignal } from './context/NavigationSignal'
import { screenViewSignal } from './context/ScreenContextSignal'
import Dashboard from './views/Dashboard'
import Installed, { type Filter as InstalledFilter } from './views/Installed'
import Search from './views/Search'
import Discover from './views/Discover'
import Collections from './views/Collections'
import Updates from './views/Updates'
import Applications from './views/Applications'
import Taps from './views/Taps'
import Services from './views/Services'
import Adopt from './views/Adopt'
import AppStore from './views/AppStore'
import Security from './views/Security'
import Maintenance from './views/Maintenance'
import History from './views/History'
import Settings from './views/Settings'
import PackageDetailModal, { type DetailTarget } from './components/PackageDetailModal'
import { api } from './lib/api'
import type { LinkAction } from './lib/deepLink'
import { resolveLinkTarget } from './lib/deepLink'
import { installedPackagesSignal } from './context/InstalledPackagesSignal'

// How often to refresh Homebrew's own local update index in the background
// (`brew update`, a real network call against Homebrew's taps -- not to be
// confused with InstalledPackagesSignal/SystemInfoSignal's own 60-second
// polls, which are cheap local checks). `brew outdated` only ever compares
// against whatever this index already has cached, so without a periodic
// refresh a long-running session never sees genuinely new releases unless
// the user clicks "Update Homebrew" themselves. 30 minutes is far less
// frequent than the local polls above, but frequent enough that the
// Dashboard's "last updated" indicator (see issue #77) stays meaningfully
// fresh across a session. See issue #88.
const BACKGROUND_HOMEBREW_UPDATE_INTERVAL_MS = 30 * 60 * 1000

const viewTitleKeys: Record<ViewKey, string> = {
  dashboard: 'app.viewTitles.dashboard',
  installed: 'app.viewTitles.installed',
  search: 'app.viewTitles.search',
  discover: 'app.viewTitles.discover',
  collections: 'app.viewTitles.collections',
  updates: 'app.viewTitles.updates',
  applications: 'app.viewTitles.applications',
  taps: 'app.viewTitles.taps',
  services: 'app.viewTitles.services',
  adopt: 'app.viewTitles.adopt',
  appstore: 'app.viewTitles.appstore',
  security: 'app.viewTitles.security',
  maintenance: 'app.viewTitles.maintenance',
  history: 'app.viewTitles.history',
  settings: 'app.viewTitles.settings',
}

function AppShell() {
  const { t } = useTranslation()
  const { runAction, notify } = useJobs()
  const { version: updateAvailableVersion } = useUpdateAvailable()
  const capabilities = useCapabilities()
  const view = useSignal<ViewKey>('dashboard')
  const installedInitialFilter = useSignal<InstalledFilter | undefined>(undefined)
  const searchInitialQuery = useSignal('')
  const updating = useSignal(false)
  const exportingBrewfile = useSignal(false)
  const linkDetail = useSignal<DetailTarget | null>(null)
  const titleKey = useComputed(() => viewTitleKeys[view.value])

  // Starts the app's signal stores exactly once, for the life of the app.
  // startOutdatedPolling() internally defers its first fetch until
  // InstalledPackages' first fetch resolves -- callers don't need to know or
  // care about that ordering. untracked so the stores' own signal reads
  // don't subscribe this effect to them.
  useSignalEffect(() =>
    untracked(() => {
      startJobEvents()
      startTextSize()
      startFullscreenTracking()
      startUserDataLoad()
      startInstalledPackagesPolling()
      startSystemInfoPolling()
      startOutdatedPolling()
      startUpdateCount()
      startUpdateAvailablePolling()
      startCapabilitiesLoad()
      startIntelNoticeLoad()
      void startSetupChecklist()
      // Told once, when mead had to set aside a settings file it couldn't read.
      api
        .damagedStore()
        .then((path) => path && notify('error', t('app.storeDamaged', { path })))
        .catch((e) => console.error('Failed to check the settings file:', e))
      startAssistantEvents()
      startProjectEvents()
      startGuideEvents()
      void startWindowSync()
    })
  )

  // Dashboard's Health tile and stat tiles need to land on Installed
  // pre-filtered (e.g. to the deprecated/disabled/pinned subset), while
  // every other caller of onNavigate (Sidebar, CommandPalette) just wants a
  // plain view switch. changeView is that plain path, and every one of
  // those callers goes through it rather than setView directly, so that a
  // later, unrelated visit to Installed doesn't inherit a stale filter from
  // some earlier Health-tile click -- installedInitialFilter previously
  // stuck around in this state forever once set, since nothing ever cleared
  // it back to undefined (see issue #114): click "Deprecated" on Dashboard,
  // navigate elsewhere, then open Installed again from the sidebar, and it
  // would still land pre-filtered to Deprecated instead of showing All.
  const changeView = (v: ViewKey) => {
    // On macOS, Settings has its own window.
    if (v === 'settings' && capabilitiesSignal.value.caps?.hasSeparateWindows) {
      api.openSettingsWindow(t(viewTitleKeys.settings)).catch((e) => {
        console.error('Failed to open Settings:', e)
      })
      return
    }
    installedInitialFilter.value = undefined
    searchInitialQuery.value = ''
    view.value = v
  }

  // Meadow's ui_open_view and the guide tour ask for a view here. Only the sidebar's views can be asked for.
  useSignalEffect(() => {
    const req = viewRequestSignal.value
    if (req && navItems.some((n) => n.key === req.view)) untracked(() => changeView(req.view as ViewKey))
  })

  // What view is on screen, for Meadow (context/ScreenContextSignal.ts).
  useSignalEffect(() => {
    screenViewSignal.value = view.value
  })

  const navigateToInstalled = (filter?: InstalledFilter) => {
    installedInitialFilter.value = filter
    view.value = 'installed'
  }

  const navigateToSearch = (query: string) => {
    searchInitialQuery.value = query
    view.value = 'search'
  }

  // A mead:// link. It only takes you to a page: a package opens its details,
  // where installing still needs a click on Install.
  const openLink = (action: LinkAction) => {
    if (action.kind === 'updates') changeView('updates')
    else if (action.kind === 'search') {
      if (action.query) navigateToSearch(action.query)
      else changeView('search')
    } else {
      void resolveLinkTarget(action, installedPackagesSignal.peek().packages ?? [], api.getInfo).then(
        (target) => (linkDetail.value = target)
      )
    }
  }

  // Fired on hover, before the click that would actually mount the view --
  // starts Services'/App Store's fetch early so the data's often already
  // back by the time the click lands, instead of only starting once the
  // view mounts. Both entry points are idempotent (see *Signal.ts), so this
  // never causes a second, redundant fetch once the view actually mounts.
  // Scoped to just these two: they're the app's slowest per-view fetches
  // (mas especially) and, unlike most views, have nothing else gating
  // whether it's safe to start the fetch speculatively.
  const handleNavHover = (v: ViewKey) => {
    if (v === 'services') ensureServicesLoaded()
    else if (v === 'appstore') ensureAppStoreLoaded()
  }

  // bump() (see context/RefreshSignal.ts) is the app's single "something
  // changed, refresh now" call.

  // Global "Update Homebrew" trigger for the top bar (see issue #89), so the
  // action is reachable from every view, not just Dashboard's own Quick
  // Actions button. Mirrors Dashboard's own handler: run the job, then call
  // bump() so Dashboard and Updates pick up the fresh state, same as
  // Dashboard's own button does via its local refresh().
  const runHeaderUpdate = () => {
    updating.value = true
    runAction(() => api.update())
      .catch((e) => {
        console.error('Homebrew update failed:', e)
      })
      .finally(() => {
        updating.value = false
        bump()
      })
  }

  // Upgrade all from the menu bar item, shown on the Updates page.
  const runUpgradeAll = () => {
    changeView('updates')
    runAction(() => api.upgradeAll())
      .catch((e) => {
        console.error('Upgrade all failed:', e)
      })
      .finally(bump)
  }

  // Restarts mead from its (already-replaced) on-disk bundle, see
  // RestartBanner.tsx. No confirmation dialog: the banner itself is the
  // confirmation, staying up until the user acts on it rather than
  // vanishing on its own, and RestartApp only relaunches + quits, it never
  // touches Homebrew or installed packages. A failure is only logged --
  // there's no good recovery action beyond "the banner stays up and the
  // user can try again", which is already what happens if this does
  // nothing.
  const handleRestart = () => {
    api.restartApp().catch((e) => {
      console.error('Failed to restart mead:', e)
    })
  }

  // Periodically refresh Homebrew's own update index in the background (see
  // issue #88 and BACKGROUND_HOMEBREW_UPDATE_INTERVAL_MS above), for as long
  // as this component is mounted -- i.e. for the life of the app session.
  // mead is a normal desktop app that's closed rather than backgrounded on
  // macOS, so tying this to the frontend's own lifecycle is a reasonable
  // stand-in for "only while the window is actually open and in front of the
  // user" without needing to detect OS-level window focus.
  //
  // Runs as a quiet job (api.updateQuiet(), not api.update()) so it doesn't
  // pop open the job console or a toast every time it fires -- see
  // jobTracker.ts's handling of JobState.quiet. Once it completes, `bump()`
  // is called regardless of success or failure: it's the app's existing
  // "something changed" signal, and re-running it is harmless even when the
  // update itself failed (e.g. offline). A failure is only logged, mirroring
  // how systemInfoCache.ts/installedPackagesCache.ts already keep background
  // fetch failures silent.
  useSignalEffect(() => {
    const interval = setInterval(() => {
      runAction(() => api.updateQuiet())
        .catch((e) => {
          console.error('Background Homebrew update failed:', e)
        })
        .finally(() => {
          bump()
        })
    }, BACKGROUND_HOMEBREW_UPDATE_INTERVAL_MS)
    return () => clearInterval(interval)
  })

  // The Intel Mac notice offers the same export as Maintenance > Brewfile,
  // with everything included, for the user's next Mac.
  const exportBrewfile = async () => {
    exportingBrewfile.value = true
    try {
      const path = await api.exportBrewfileToFile([])
      if (path) notify('success', t('app.intelNotice.saved', { path }))
    } catch (e) {
      notify('error', String(e))
    } finally {
      exportingBrewfile.value = false
    }
  }

  const restartBanner = (
    <>
      {updateAvailableVersion && <RestartBanner version={updateAvailableVersion} onRestart={handleRestart} />}
      {intelNoticeSignal.value && (
        <IntelNotice exporting={exportingBrewfile.value} onExport={exportBrewfile} onDismiss={dismissIntelNotice} />
      )}
    </>
  )

  return (
    <div className="h-full flex flex-col bg-base-100 text-base-content">
      <div className="flex flex-1 min-h-0">
        <Sidebar
          view={view.value}
          onSelect={changeView}
          onHover={handleNavHover}
          outdatedCount={updateCountSignal.value}
        />
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Below the window's own toolbar on macOS, which would cover it. */}
          {!capabilities.hasNativeToolbar && restartBanner}
          <Toolbar titleKey={titleKey} updating={updating} onUpdate={runHeaderUpdate} />
          {capabilities.hasNativeToolbar && restartBanner}
          <div className="relative flex-1 min-h-0 flex">
            <main className="flex-1 min-w-0 min-h-0 overflow-y-auto">
              <div className="mx-auto max-w-7xl">
                {view.value === 'dashboard' && (
                  <Dashboard
                    onNavigate={changeView}
                    onNavigateInstalled={navigateToInstalled}
                    onSearch={navigateToSearch}
                  />
                )}
                {view.value === 'installed' && (
                  <Installed key={installedInitialFilter.value ?? 'all'} initialFilter={installedInitialFilter.value} />
                )}
                {view.value === 'search' && <Search initialQuery={searchInitialQuery.value} />}
                {view.value === 'discover' && <Discover />}
                {view.value === 'collections' && <Collections />}
                {view.value === 'updates' && <Updates />}
                {view.value === 'applications' && <Applications />}
                {view.value === 'taps' && <Taps />}
                {view.value === 'services' && <Services />}
                {view.value === 'adopt' && <Adopt />}
                {view.value === 'appstore' && <AppStore />}
                {view.value === 'security' && <Security />}
                {view.value === 'maintenance' && <Maintenance />}
                {view.value === 'history' && <History />}
                {view.value === 'settings' && <Settings />}
              </div>
            </main>
            {panelOpenSignal.value && (chatEnabledSignal.value || projectSetupSignal.value !== null) && (
              <div
                id="assistant-panel"
                className="flex min-h-0 w-[24rem] shrink-0 max-[1100px]:absolute max-[1100px]:inset-y-0 max-[1100px]:right-0 max-[1100px]:z-20 max-[1100px]:w-[min(24rem,100%)]"
              >
                <AssistantPanel />
              </div>
            )}
          </div>
          <JobConsole />
        </div>
      </div>
      <Toasts />
      <GuideCursor />
      <CommandPalette onNavigate={changeView} />
      <AppMenu
        updating={updating}
        onUpdate={runHeaderUpdate}
        onUpgradeAll={runUpgradeAll}
        onNavigate={changeView}
        onLink={openLink}
      />
      <PackageDetailModal target={linkDetail.value} onClose={() => (linkDetail.value = null)} onChanged={bump} />
    </div>
  )
}

// All shared state lives in module-level signal stores (see context/), so
// there are no providers to wrap the tree in.
export default function App() {
  return (
    <>
      <AppShell />
      <ConfirmDialog />
      <InstallPreviewHost />
      <SetupChecklist />
    </>
  )
}
