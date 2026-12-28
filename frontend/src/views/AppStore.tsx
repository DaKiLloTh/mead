import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { Trans, useTranslation } from 'react-i18next'
import { api, type MasSearchResult, type TouchIDStatus } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import { appStoreSignal, ensureAppStoreLoaded, loadAppStore } from '../context/AppStoreSignal'
import {
  ArrowUpCircleIcon,
  DownloadIcon,
  ExternalLinkIcon,
  SearchIcon,
  StoreIcon,
  TrashIcon,
} from '../components/Icons'
import ExternalLink from '../components/ExternalLink'
import PackageIcon from '../components/PackageIcon'
import { appStoreUrl } from '../lib/appStoreUrl'
import TableShell from '../components/TableShell'
import LoadingRow from '../components/LoadingRow'
import TouchIdBanner from '../components/TouchIdBanner'
import ErrorAlert from '../components/ErrorAlert'
import PageTitle from '../components/PageTitle'
import StatusBanner from '../components/StatusBanner'

// How often, and for how long, to check whether the Terminal window finished.
const TOUCH_ID_POLL_MS = 2000
const TOUCH_ID_WAIT_MS = 5 * 60 * 1000

export default function AppStore() {
  const { t } = useTranslation()
  const { runAction, notify } = useJobs()
  const confirm = useConfirm()
  const { available, apps, outdated, loading, error } = appStoreSignal.value
  const rowBusy = useSignal<string | null>(null)
  const installingMas = useSignal(false)
  const upgradingAll = useSignal(false)
  const touchId = useSignal<TouchIDStatus | null>(null)
  const awaitingTouchId = useSignal(false)
  const query = useSignal('')
  const results = useSignal<MasSearchResult[] | null>(null)
  const searching = useSignal(false)
  const searchError = useSignal<string | null>(null)

  function loadTouchIdStatus() {
    api
      .touchIDSudoStatus()
      .then((v) => (touchId.value = v))
      .catch(() => {})
  }

  // Idempotent: a no-op if Sidebar's onMouseEnter already started this
  // fetch before the view mounted. mas is the slowest CLI this app shells
  // out to, so the hover head-start matters more here than most views.
  useSignalEffect(() =>
    untracked(() => {
      ensureAppStoreLoaded()
      loadTouchIdStatus()
    })
  )

  async function installMas() {
    installingMas.value = true
    await runAction(() => api.install('mas', false))
    installingMas.value = false
    loadAppStore()
  }

  // Only ever runs from an explicit click plus a confirm: this edits a
  // system-wide security setting (sudo's PAM config), so mead never does it
  // silently. The write happens in a Terminal window the user types their
  // password into (macOS blocks mead from writing /etc/pam.d itself), so this
  // only opens it, then polls until the setting shows up.
  async function enableTouchId() {
    const { ok } = await confirm({
      title: t('appstore.touchIdConfirmTitle'),
      body: t('appstore.touchIdConfirmBody'),
      confirmLabel: t('appstore.touchIdConfirmLabel'),
    })
    if (!ok) return
    try {
      await api.startTouchIDSudoSetup()
      awaitingTouchId.value = true
    } catch (e) {
      notify('error', String(e))
    }
  }

  // Polls while waiting for Touch ID setup to land. Only awaitingTouchId is
  // tracked; the interval's own reads and writes happen outside the run.
  useSignalEffect(() => {
    if (!awaitingTouchId.value) return
    const started = Date.now()
    const timer = setInterval(async () => {
      try {
        const status = await api.touchIDSudoStatus()
        touchId.value = status
        if (status.enabled) {
          awaitingTouchId.value = false
          notify('success', t('appstore.touchIdEnabledToast'))
        }
      } catch {
        // keep polling; a transient failure shouldn't end the wait early
      }
      if (Date.now() - started > TOUCH_ID_WAIT_MS) awaitingTouchId.value = false
    }, TOUCH_ID_POLL_MS)
    return () => clearInterval(timer)
  })

  // If mas needs sudo partway through (Xcode's App Store delivery pipeline
  // is the known case), the backend job runs with a controlling pty, so sudo
  // prompts normally: a Touch ID sheet if enabled (see the banner above),
  // otherwise a "Password:" line in the job console with an input box.
  // Nothing for this view to catch or retry.
  async function upgrade(id: string) {
    rowBusy.value = id
    await runAction(() => api.masUpgrade(id))
    rowBusy.value = null
    loadAppStore()
  }

  async function upgradeAll() {
    upgradingAll.value = true
    await runAction(() => api.masUpgradeAll())
    upgradingAll.value = false
    loadAppStore()
  }

  // Searches only on submit: mas search goes to Apple's servers, so it isn't
  // run on every keystroke.
  async function search() {
    const term = query.value.trim()
    if (!term) return
    searching.value = true
    searchError.value = null
    try {
      results.value = await api.masSearch(term)
    } catch (e) {
      results.value = null
      searchError.value = String(e)
    }
    searching.value = false
  }

  async function installApp(r: MasSearchResult) {
    const { ok } = await confirm({
      title: t('appstore.installConfirmTitle', { name: r.name }),
      body: t(r.free ? 'appstore.installConfirmBodyFree' : 'appstore.installConfirmBodyPaid', { price: r.price }),
      confirmLabel: t('common.install'),
    })
    if (!ok) return
    rowBusy.value = r.id
    await runAction(() => api.masInstall(r.id, r.free))
    rowBusy.value = null
    loadAppStore()
  }

  async function uninstallApp(id: string, name: string) {
    const { ok } = await confirm({
      title: t('appstore.uninstallConfirmTitle', { name }),
      body: t('appstore.uninstallConfirmBody'),
      confirmLabel: t('common.uninstall'),
      danger: true,
    })
    if (!ok) return
    rowBusy.value = id
    await runAction(() => api.masUninstall(id))
    rowBusy.value = null
    loadAppStore()
  }

  const installedIds = new Set(apps.map((a) => a.id))
  const outdatedIds = new Set(outdated.map((o) => o.id))

  return (
    <div className="p-6">
      <PageTitle>{t('appstore.title')}</PageTitle>
      <p className="text-(--text-muted) text-sm mb-4">
        <Trans i18nKey="appstore.subtitle" components={{ cli: <span className="font-mono" /> } as any} />
      </p>

      {loading && (
        <LoadingRow>
          <Trans i18nKey="appstore.checkingForMas" components={{ cli: <span className="font-mono" /> } as any} />
        </LoadingRow>
      )}

      {!loading && error && <ErrorAlert title={t('appstore.errorTitle')} message={error} onRetry={loadAppStore} />}

      {!loading && !error && available === false && (
        <StatusBanner
          tone="idle"
          pose="smirk"
          title={
            <span className="flex items-center gap-2">
              <StoreIcon className="size-5" />
              <Trans i18nKey="appstore.installMasTitle" components={{ cli: <span className="font-mono" /> } as any} />
            </span>
          }
          actions={
            <button
              data-guide="appstore-install-mas"
              type="button"
              className="btn btn-sm btn-primary"
              disabled={installingMas.value}
              onClick={installMas}
            >
              {installingMas.value ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <DownloadIcon className="size-4" />
              )}
              {t('appstore.installMasButton')}
            </button>
          }
        >
          <Trans
            i18nKey="appstore.installMasDescription"
            components={
              {
                a1: (
                  <ExternalLink className="link" href="https://github.com/mas-cli/mas">
                    mas
                  </ExternalLink>
                ),
              } as any
            }
          />
        </StatusBanner>
      )}

      {!loading && !error && available && (
        <>
          {touchId.value?.available && !touchId.value.enabled && (
            <TouchIdBanner waiting={awaitingTouchId.value} onEnable={enableTouchId} />
          )}
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm text-base-content/60">
              {t('appstore.countsSummary', { appCount: apps.length, outdatedCount: outdated.length })}
            </p>
            {outdated.length > 0 && (
              <button
                data-guide="appstore-upgrade-all"
                type="button"
                className="btn btn-sm btn-primary"
                disabled={upgradingAll.value}
                onClick={upgradeAll}
              >
                {upgradingAll.value ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <ArrowUpCircleIcon className="size-4" />
                )}
                {t('common.upgradeAll')}
              </button>
            )}
          </div>

          <form
            className="flex gap-2 mb-2"
            onSubmit={(e) => {
              e.preventDefault()
              void search()
            }}
          >
            <label className="input input-sm flex-1">
              <SearchIcon className="size-4 opacity-50" />
              <input
                data-guide="appstore-search"
                type="search"
                placeholder={t('appstore.searchPlaceholder')}
                aria-label={t('appstore.searchPlaceholder')}
                value={query.value}
                onInput={(e) => (query.value = e.currentTarget.value)}
              />
            </label>
            <button
              data-guide="appstore-search-button"
              type="submit"
              className="btn btn-sm btn-primary"
              disabled={searching.value || !query.value.trim()}
            >
              {searching.value ? <span className="loading loading-spinner loading-xs" /> : t('appstore.searchButton')}
            </button>
          </form>
          {searchError.value && (
            <div role="alert" className="alert alert-error alert-soft text-sm mb-3">
              {searchError.value}
            </div>
          )}
          {results.value && (
            <div className="mb-6" data-testid="appstore-results">
              <div className="flex items-center justify-between mb-1">
                <h2 className="font-semibold">{t('appstore.searchResultsTitle')}</h2>
                <button
                  data-guide="appstore-clear"
                  type="button"
                  className="btn btn-xs btn-ghost"
                  onClick={() => (results.value = null)}
                >
                  {t('appstore.clearResults')}
                </button>
              </div>
              <TableShell
                colgroup={[
                  <col />,
                  <col className="hidden @xl:table-column w-24" />,
                  <col className="hidden @md:table-column w-20 @xl:w-24" />,
                  <col className="w-28" />,
                ]}
              >
                <tbody>
                  {results.value.map((r) => (
                    <tr key={r.id}>
                      <td className="font-medium">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <PackageIcon name={r.name} isCask={false} isMas className="size-5" />
                          <span className="wrap-anywhere min-w-0" title={r.name}>
                            {r.name}
                          </span>
                        </div>
                      </td>
                      <td className="hidden @xl:table-cell font-mono text-xs">{r.version}</td>
                      <td className="hidden @md:table-cell text-xs">{r.free ? t('appstore.priceFree') : r.price}</td>
                      <td className="text-right">
                        {installedIds.has(r.id) ? (
                          <span className="badge badge-sm badge-ghost">{t('common.badgeInstalled')}</span>
                        ) : (
                          <button
                            data-guide="appstore-row-install"
                            type="button"
                            className="btn btn-xs btn-primary"
                            disabled={rowBusy.value === r.id}
                            onClick={() => void installApp(r)}
                          >
                            {rowBusy.value === r.id ? (
                              <span className="loading loading-spinner loading-xs" />
                            ) : (
                              t('common.install')
                            )}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {results.value.length === 0 && (
                    <tr>
                      <td colSpan={4} className="text-center text-base-content/50 py-6">
                        {t('appstore.searchNoResults')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </TableShell>
              <p className="text-xs text-base-content/60 mt-1">{t('appstore.signInHint')}</p>
            </div>
          )}

          <TableShell colgroup={[<col />, <col className="w-32 @2xl:w-56" />, <col className="w-28" />]}>
            <thead>
              <tr>
                <th>{t('appstore.colName')}</th>
                <th>{t('appstore.colVersion')}</th>
                <th className="text-right">{t('appstore.colActions')}</th>
              </tr>
            </thead>
            <tbody>
              {apps.map((app) => (
                <tr key={app.id}>
                  <td className="font-medium">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <PackageIcon name={app.name} isCask={false} isMas className="size-5" />
                      <span className="wrap-anywhere min-w-0">{app.name}</span>
                    </div>
                  </td>
                  <td className="font-mono text-xs wrap-break-word">
                    {app.installedVersion}
                    {outdatedIds.has(app.id) && (
                      <>
                        {' '}
                        → <span className="text-warning">{outdated.find((o) => o.id === app.id)?.latestVersion}</span>
                      </>
                    )}
                  </td>
                  <td className="text-right">
                    <div className="flex justify-end gap-1">
                      {appStoreUrl(app.id) && (
                        <ExternalLink
                          href={appStoreUrl(app.id)!}
                          className="btn btn-xs btn-ghost btn-square"
                          title={t('appstore.openInAppStore')}
                        >
                          <ExternalLinkIcon className="size-3.5" />
                        </ExternalLink>
                      )}
                      {outdatedIds.has(app.id) && (
                        <button
                          data-guide="appstore-row-upgrade"
                          type="button"
                          className="btn btn-xs btn-primary"
                          disabled={rowBusy.value === app.id}
                          onClick={() => upgrade(app.id)}
                        >
                          {rowBusy.value === app.id ? (
                            <span className="loading loading-spinner loading-xs" />
                          ) : (
                            t('common.upgrade')
                          )}
                        </button>
                      )}
                      <button
                        data-guide="appstore-row-uninstall"
                        type="button"
                        className="btn btn-xs btn-ghost btn-square text-error"
                        disabled={rowBusy.value === app.id}
                        title={t('appstore.uninstallTooltip')}
                        aria-label={t('appstore.uninstallAria', { name: app.name })}
                        onClick={() => void uninstallApp(app.id, app.name)}
                      >
                        <TrashIcon className="size-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {apps.length === 0 && (
                <tr>
                  <td colSpan={3} className="text-center text-base-content/50 py-8">
                    {t('appstore.noApps')}
                  </td>
                </tr>
              )}
            </tbody>
          </TableShell>
        </>
      )}
    </div>
  )
}
