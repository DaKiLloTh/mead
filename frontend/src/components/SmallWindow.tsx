import { untracked, useSignalEffect } from '@preact/signals'
import { Window } from '@wailsio/runtime'
import { useTranslation } from 'react-i18next'
import { startCapabilitiesLoad } from '../context/CapabilitiesSignal'
import { ConfirmDialog } from '../context/ConfirmContext'
import { InstallPreviewHost } from './InstallPreview'
import { startInstalledPackagesPolling } from '../context/InstalledPackagesSignal'
import { startJobEvents } from '../context/JobsContext'
import { bump } from '../context/RefreshSignal'
import { startTextSize } from '../context/TextSizeSignal'
import { startUserDataLoad } from '../context/UserDataContext'
import { startWindowSync } from '../context/windowSync'
import { languageSignal } from '../i18n'
import type { WindowView } from '../lib/thisWindow'
import Settings from '../views/Settings'
import { PackageDetail } from './PackageDetailModal'
import Toasts from './Toasts'

/** A window that shows one thing: Settings, or a package. */
export default function SmallWindow({ view }: { view: Exclude<WindowView, { kind: 'main' }> }) {
  const { t } = useTranslation()

  useSignalEffect(() =>
    untracked(() => {
      startCapabilitiesLoad()
      startJobEvents()
      startTextSize()
      startUserDataLoad()
      void startWindowSync()
      // The dependency graph shows which packages are installed.
      if (view.kind === 'package') startInstalledPackagesPolling()
    })
  )

  useSignalEffect(() => {
    void languageSignal.value
    if (view.kind === 'settings') void Window.SetTitle(t('app.viewTitles.settings'))
  })

  return (
    <div className="h-full flex flex-col bg-base-100 text-base-content">
      {/* macOS draws the title and window buttons over this. In pixels because
          it doesn't scale them with mead's text size. */}
      <div className="drag-region h-[32px] shrink-0" />
      <main className="flex-1 min-h-0 overflow-y-auto">
        {view.kind === 'settings' ? (
          <Settings />
        ) : (
          <PackageDetail
            inWindow
            target={view}
            onClose={() => void Window.Close()}
            onChanged={bump}
            onView={(name) => void Window.SetTitle(name)}
          />
        )}
      </main>
      <Toasts />
      <ConfirmDialog />
      <InstallPreviewHost />
    </div>
  )
}
