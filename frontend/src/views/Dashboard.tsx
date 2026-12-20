import { useComputed, useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { outdatedSignal } from '../context/OutdatedSignal'
import { snoozedUntil } from '../context/UserDataContext'
import { useSystemInfo } from '../context/SystemInfoSignal'
import { useRefreshEffect } from '../context/RefreshSignal'
import { ArrowUpCircleIcon, ExternalLinkIcon, RefreshIcon, WrenchIcon } from '../components/Icons'
import ExternalLink from '../components/ExternalLink'
import LoadingRow from '../components/LoadingRow'
import type { ViewKey } from '../components/Sidebar'
import ErrorAlert from '../components/ErrorAlert'
import type { Filter as InstalledFilter } from './Installed'

interface Props {
  onNavigate: (v: ViewKey) => void
  onNavigateInstalled: (filter?: InstalledFilter) => void
}

export default function Dashboard({ onNavigate, onNavigateInstalled }: Props) {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const { info, loading, error, refresh } = useSystemInfo()
  const busy = useSignal<string | null>(null)

  // Upgrade all skips snoozed packages, so with nothing else outdated it has
  // nothing to do.
  const allSnoozed = useComputed(() => {
    const items = outdatedSignal.value.items ?? []
    return items.length > 0 && items.every((p) => snoozedUntil(p.name, p.isCask))
  })

  // Forces the shared system info cache to re-fetch on mount and on every
  // bump(), so Dashboard never shows a stale cached copy.
  useRefreshEffect(refresh)

  async function run(key: string, action: () => Promise<string>) {
    busy.value = key
    await runAction(action)
    busy.value = null
    refresh()
  }

  if (!loading && error) {
    return (
      <div className="p-6 max-w-2xl">
        <h1 className="text-2xl font-bold mb-1">{t('dashboard.title')}</h1>
        <ErrorAlert title={t('dashboard.errorTitle')} message={error} className="mt-4" />
        <p className="text-sm text-base-content/70 mt-4">{t('dashboard.installHint')}</p>
        <pre className="mockup-code text-xs mt-2">
          <code className="px-4">
            /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
          </code>
        </pre>
        <div className="flex items-center gap-3 mt-3">
          <ExternalLink className="link inline-flex items-center gap-1 text-sm" href="https://brew.sh">
            brew.sh <ExternalLinkIcon className="size-3" />
          </ExternalLink>
          <button className="btn btn-sm" onClick={refresh}>
            <RefreshIcon className="size-4" /> {t('common.tryAgain')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="p-6 max-w-2xl">
      <h1 className="text-2xl font-bold mb-1">{t('dashboard.title')}</h1>
      <p className="text-base-content/60 mb-6">{t('dashboard.subtitle')}</p>

      {loading && !info && <LoadingRow>{t('common.loading')}</LoadingRow>}

      {info && (
        <>
          <div className="stats shadow stats-vertical sm:stats-horizontal w-full bg-base-200 mb-6">
            <div className="stat cursor-pointer" onClick={() => onNavigateInstalled('formula')}>
              <div className="stat-title">{t('dashboard.statFormulaeInstalled')}</div>
              <div className="stat-value text-primary">{info.installedFormulaCount}</div>
            </div>
            <div className="stat cursor-pointer" onClick={() => onNavigateInstalled('cask')}>
              <div className="stat-title">{t('dashboard.statCasksInstalled')}</div>
              <div className="stat-value text-secondary">{info.installedCaskCount}</div>
            </div>
            <div className="stat cursor-pointer" onClick={() => onNavigate('updates')}>
              <div className="stat-title">{t('dashboard.statOutdated')}</div>
              <div className="stat-value text-warning">{info.outdatedCount}</div>
              {info.outdatedCount > 0 && <div className="stat-desc">{t('dashboard.statOutdatedDesc')}</div>}
            </div>
          </div>

          <div className="card bg-base-200 mb-6">
            <div className="card-body">
              <h2 className="card-title text-base">{t('dashboard.quickActionsTitle')}</h2>
              <div className="flex flex-wrap gap-2 mt-1">
                <button
                  className="btn btn-sm btn-warning"
                  disabled={busy.value !== null || info.outdatedCount === 0 || allSnoozed.value}
                  onClick={() => run('upgrade', () => api.upgradeAll())}
                >
                  {busy.value === 'upgrade' ? (
                    <span className="loading loading-spinner loading-xs" />
                  ) : (
                    <ArrowUpCircleIcon className="size-4" />
                  )}
                  {t('common.upgradeAll')}
                </button>
                <button
                  className="btn btn-sm"
                  disabled={busy.value !== null}
                  onClick={() => run('doctor', () => api.doctor())}
                >
                  {busy.value === 'doctor' ? (
                    <span className="loading loading-spinner loading-xs" />
                  ) : (
                    <WrenchIcon className="size-4" />
                  )}
                  {t('dashboard.runDoctor')}
                </button>
              </div>
            </div>
          </div>

          <div className="card bg-base-200 mb-6">
            <div className="card-body py-3">
              <h3 className="font-medium text-xs uppercase text-base-content/50">{t('dashboard.healthTitle')}</h3>
              <div className="flex flex-wrap gap-2 mt-1">
                <button
                  className="btn btn-sm btn-ghost justify-start gap-2"
                  onClick={() => onNavigateInstalled('deprecated')}
                  title={t('dashboard.deprecatedTooltip')}
                >
                  <span
                    className={`font-mono font-semibold ${info.deprecatedCount > 0 ? 'text-warning' : 'text-base-content/60'}`}
                  >
                    {info.deprecatedCount}
                  </span>
                  {t('dashboard.deprecated')}
                </button>
                <button
                  className="btn btn-sm btn-ghost justify-start gap-2"
                  onClick={() => onNavigateInstalled('disabled')}
                  title={t('dashboard.disabledTooltip')}
                >
                  <span
                    className={`font-mono font-semibold ${info.disabledCount > 0 ? 'text-error' : 'text-base-content/60'}`}
                  >
                    {info.disabledCount}
                  </span>
                  {t('dashboard.disabled')}
                </button>
                <button
                  className="btn btn-sm btn-ghost justify-start gap-2"
                  onClick={() => onNavigateInstalled('pinned')}
                  title={t('dashboard.pinnedTooltip')}
                >
                  <span className="font-mono font-semibold text-base-content/60">{info.pinnedCount}</span>
                  {t('dashboard.pinned')}
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="card bg-base-200">
              <div className="card-body py-4">
                <h3 className="font-medium text-xs uppercase text-base-content/50">
                  {t('dashboard.homebrewSectionTitle')}
                </h3>
                <div className="font-mono text-xs mt-1 break-all">{info.brewPath}</div>
              </div>
            </div>
            <div className="card bg-base-200">
              <div className="card-body py-4">
                <h3 className="font-medium text-xs uppercase text-base-content/50">
                  {t('dashboard.prefixSectionTitle')}
                </h3>
                <div className="font-mono text-xs mt-1 break-all">{info.prefix}</div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
