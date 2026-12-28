import { duplicatesSignal, openDuplicatesTab, scanDuplicates } from '../context/DuplicatesSignal'
import { duplicateCount } from '../lib/duplicates'
import { useRunningApps } from '../lib/useRunningApps'
import { untracked, useComputed, useSignal, useSignalEffect } from '@preact/signals'
import type { ComponentChildren } from 'preact'
import { useTranslation } from 'react-i18next'
import { isBroken } from '../components/BrokenCasksCard'
import { openRepairTab } from '../context/RepairSignal'
import { api, type CacheInfo, type HistoryEntry, type OutdatedPackage } from '../lib/api'
import { dashboardUpdates, serviceCounts, vulnerableCount } from '../lib/dashboard'
import { formatHomebrewLastUpdated } from '../lib/formatHomebrewLastUpdated'
import { useJobs } from '../context/JobsContext'
import { outdatedSignal } from '../context/OutdatedSignal'
import { ensureServicesLoaded, loadServices, servicesSignal } from '../context/ServicesSignal'
import { snoozedUntil } from '../context/UserDataContext'
import { useSystemInfo } from '../context/SystemInfoSignal'
import { scanVulnerabilities, vulnScanSignal } from '../context/VulnScanSignal'
import { bump, refreshSignal, useRefreshEffect } from '../context/RefreshSignal'
import {
  ArrowUpCircleIcon,
  CheckIcon,
  ClockIcon,
  ExternalLinkIcon,
  RefreshIcon,
  SearchIcon,
  ShieldIcon,
  WrenchIcon,
  XIcon,
} from '../components/Icons'
import Bee, { Honeycomb } from '../components/Bee'
import CodeBox from '../components/CodeBox'
import ErrorAlert from '../components/ErrorAlert'
import { openSetupChecklist } from '../context/SetupSignal'
import ExternalLink from '../components/ExternalLink'
import LoadingRow from '../components/LoadingRow'
import PackageDetailModal, { type DetailTarget } from '../components/PackageDetailModal'
import PackageIcon from '../components/PackageIcon'
import RenamedPackages from '../components/RenamedPackages'
import type { ViewKey } from '../components/Sidebar'
import type { Filter as InstalledFilter } from './Installed'
import PageTitle from '../components/PageTitle'

const UPDATES_SHOWN = 6
const ACTIVITY_SHOWN = 5
/** With no updates to list there's room for more. */
const ACTIVITY_SHOWN_UP_TO_DATE = 8

interface Props {
  onNavigate: (v: ViewKey) => void
  onNavigateInstalled: (filter?: InstalledFilter) => void
  onSearch: (query: string) => void
}

/** A titled panel, with an optional link to the view it summarises. */
interface PanelProps {
  title: string
  onViewAll?: () => void
  className?: string
  children: ComponentChildren
}

function Panel({ title, onViewAll, className = '', children }: PanelProps) {
  const { t } = useTranslation()
  return (
    <section className={`rounded-box border border-base-300 bg-base-200 shadow-card p-4 min-w-0 ${className}`}>
      <div className="flex items-center justify-between gap-2 min-h-6 mb-2">
        <h2 className="font-semibold text-base">{title}</h2>
        {onViewAll && (
          <button type="button" className="btn btn-xs btn-ghost" onClick={onViewAll}>
            {t('dashboard.viewAll')}
          </button>
        )}
      </div>
      {children}
    </section>
  )
}

function Stat({
  label,
  value,
  onClick,
  guide,
}: {
  label: string
  value: ComponentChildren
  onClick: () => void
  guide?: string
}) {
  return (
    <button
      data-guide={guide}
      type="button"
      className="rounded-box border border-base-300 bg-base-200 shadow-card px-5 py-4 text-left cursor-pointer transition-colors hover:border-primary/60 hover:bg-surface-hi"
      onClick={onClick}
    >
      <div className="text-4xl font-bold tabular-nums tracking-tight leading-none">{value}</div>
      <div className="text-sm text-(--text-muted) mt-2">{label}</div>
    </button>
  )
}

interface HealthRowProps {
  label: string
  value: number | null
  /** Text colour for a count above zero. */
  tone?: string
  title?: string
  onClick: () => void
  guide?: string
}

function HealthRow({ label, value, tone = '', title, onClick, guide }: HealthRowProps) {
  return (
    <button
      data-guide={guide}
      type="button"
      className="w-full flex items-center justify-between gap-3 rounded-field px-2 py-1.5 -mx-2 box-content text-sm text-left cursor-pointer hover:bg-surface-hi"
      title={title}
      onClick={onClick}
    >
      {label}
      <span className={`font-semibold tabular-nums ${value ? tone : 'text-(--text-muted)'}`}>{value ?? '\u2013'}</span>
    </button>
  )
}

export default function Dashboard({ onNavigate, onNavigateInstalled, onSearch }: Props) {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const openApps = useRunningApps()
  const { info, loading, error, refresh } = useSystemInfo()
  /** What's running: 'all', 'doctor', or the key of one package. */
  const busy = useSignal<string | null>(null)
  const query = useSignal('')
  const detail = useSignal<DetailTarget | null>(null)
  const cache = useSignal<CacheInfo | null>(null)
  /** Casks whose app is missing or half updated. Null until looked at. */
  const brokenCasks = useSignal<number | null>(null)
  const history = useSignal<HistoryEntry[] | null>(null)
  const scanError = useSignal<string | null>(null)

  const outdated = outdatedSignal.value
  const updates = useComputed(() =>
    dashboardUpdates(outdatedSignal.value.items ?? [], (name, isCask) => !!snoozedUntil(name, isCask))
  )
  const { visible, canUpgrade } = updates.value
  const scan = vulnScanSignal.value
  const services = servicesSignal.value
  const { running, failed } = serviceCounts(services.services)

  useRefreshEffect(() => {
    api
      .getUserData()
      .then((d) => (history.value = (d.history ?? []).slice(-ACTIVITY_SHOWN_UP_TO_DATE).reverse()))
      .catch(() => (history.value = []))
  })

  // mead opens on this page, so the extra brew calls wait until the outdated
  // check is done and don't slow down the packages and updates loading first.
  const updatesLoaded = useComputed(() => !outdatedSignal.value.loading)
  const mountedAtRefresh = useSignal(refreshSignal.peek())
  useSignalEffect(() => {
    const token = refreshSignal.value
    if (!updatesLoaded.value) return
    untracked(() => {
      if (token === mountedAtRefresh.peek()) ensureServicesLoaded()
      else loadServices()
      api
        .cacheInfo()
        .then((v) => (cache.value = v))
        .catch(() => {})
      api
        .checkCasks()
        .then((v) => (brokenCasks.value = v.issues.filter(isBroken).length))
        .catch(() => {})
      void scanDuplicates()
    })
  })

  /** Runs a job, after `ask` says to go ahead (it asks about open apps, which can take a while). */
  async function run(key: string, action: () => Promise<string>, ask?: () => Promise<boolean>) {
    busy.value = key
    try {
      if (ask && !(await ask())) return
      await runAction(action)
    } finally {
      busy.value = null
      bump()
    }
  }

  async function runScan() {
    scanError.value = null
    try {
      await scanVulnerabilities()
    } catch (e) {
      scanError.value = String(e)
    }
  }

  function submitSearch(e: Event) {
    e.preventDefault()
    const q = query.value.trim()
    if (q) onSearch(q)
  }

  if (!loading && error) {
    return (
      <div className="p-6">
        <PageTitle className="mb-1">{t('dashboard.title')}</PageTitle>
        <ErrorAlert title={t('dashboard.errorTitle')} message={error} className="mt-4" />
        <p className="text-sm text-base-content/70 mt-4">{t('dashboard.installHint')}</p>
        <CodeBox label={t('codeBox.installCommand')} className="mt-2" nowrap={false}>
          /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
        </CodeBox>
        <div className="flex items-center gap-3 mt-3">
          <ExternalLink className="link inline-flex items-center gap-1 text-sm" href="https://brew.sh">
            brew.sh <ExternalLinkIcon className="size-3" />
          </ExternalLink>
          <button type="button" className="btn btn-sm" onClick={refresh}>
            <RefreshIcon className="size-4" /> {t('common.tryAgain')}
          </button>
          <button type="button" className="btn btn-sm" onClick={openSetupChecklist}>
            {t('setup.checkMySetup')}
          </button>
        </div>
      </div>
    )
  }

  if (!info) {
    return (
      <div className="p-6">
        <LoadingRow>{t('common.loading')}</LoadingRow>
      </div>
    )
  }

  const keyOf = (p: OutdatedPackage) => `${p.isCask ? 'c' : 'f'}:${p.name}`
  const headline = outdated.items
    ? visible.length > 0
      ? t('updates.subtitleCanUpgrade', { count: visible.length })
      : t('updates.subtitleUpToDate')
    : outdated.loading
      ? t('updates.checking')
      : t('updates.subtitleError')
  const showUpdates = !outdated.items || visible.length > 0
  const upToDate = !!outdated.items && visible.length === 0
  const spinner = <span className="loading loading-spinner loading-xs" />

  return (
    // Sized by its own width, which the sidebar and text size both change.
    <div className="@container p-6">
      <PageTitle className="mb-3">{t('dashboard.title')}</PageTitle>
      <div className="space-y-4">
        <div className="relative overflow-hidden rounded-box border border-primary/35 bg-linear-to-br from-surface-hi to-base-200 shadow-card p-6">
          {/* Warm glow and a faint honeycomb in the corner. Nothing is drawn behind the text. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-16 size-80 rounded-full bg-primary/20 blur-3xl"
          />
          <Honeycomb className="absolute top-0 right-0 hidden @2xl:block w-72 h-40" />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              {upToDate && <Bee pose="smug" size={64} className="shrink-0" />}
              <p role="status" className="text-2xl @2xl:text-3xl font-bold tracking-tight">
                {headline}
              </p>
            </div>
            {canUpgrade && (
              <div className="flex items-center gap-2">
                <button
                  data-guide="dashboard-review"
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => onNavigate('updates')}
                >
                  {t('dashboard.review')}
                </button>
                <button
                  data-guide="dashboard-upgrade-all"
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={busy.value !== null}
                  onClick={() =>
                    run(
                      'all',
                      () => api.upgradeAll(),
                      () => openApps.beforeUpgradeAll({ autoUpdates: false, latest: false })
                    )
                  }
                >
                  {busy.value === 'all' ? spinner : <ArrowUpCircleIcon className="size-4" />}
                  {t('common.upgradeAll')}
                </button>
              </div>
            )}
          </div>
          <form className="relative mt-5" role="search" onSubmit={submitSearch}>
            <label className="input w-full">
              <SearchIcon className="size-4 opacity-50" />
              <input
                data-guide="dashboard-search"
                type="search"
                placeholder={t('dashboard.searchPlaceholder')}
                aria-label={t('dashboard.searchPlaceholder')}
                value={query.value}
                onInput={(e) => (query.value = e.currentTarget.value)}
              />
            </label>
          </form>
        </div>

        <div className="grid grid-cols-2 @2xl:grid-cols-4 gap-4">
          <Stat
            label={t('dashboard.statFormulaeInstalled')}
            value={info.installedFormulaCount}
            onClick={() => onNavigateInstalled('formula')}
            guide="dashboard-stat-formulae"
          />
          <Stat
            label={t('dashboard.statCasksInstalled')}
            value={info.installedCaskCount}
            onClick={() => onNavigateInstalled('cask')}
            guide="dashboard-stat-casks"
          />
          <Stat
            label={t('dashboard.servicesRunning')}
            value={services.loading || services.error ? '\u2013' : running}
            onClick={() => onNavigate('services')}
            guide="dashboard-stat-services"
          />
          <Stat
            label={t('maintenance.downloadCache')}
            value={cache.value?.sizeHuman ?? '\u2013'}
            onClick={() => onNavigate('maintenance')}
            guide="dashboard-stat-cache"
          />
        </div>

        <RenamedPackages />

        <div className="grid grid-cols-1 @3xl:grid-cols-3 gap-4">
          {/* Left out when there's nothing to list: the headline says so. */}
          {showUpdates && (
            <Panel title={t('updates.title')} onViewAll={() => onNavigate('updates')} className="@3xl:col-span-2">
              {outdated.error ? (
                <ErrorAlert title={t('updates.errorTitle')} message={outdated.error} className="text-sm" />
              ) : !outdated.items ? (
                <LoadingRow>{t('updates.checking')}</LoadingRow>
              ) : (
                <ul className="divide-y divide-base-300/60">
                  {visible.slice(0, UPDATES_SHOWN).map((p) => (
                    <li key={keyOf(p)} className="flex items-center gap-3 py-2">
                      <button
                        type="button"
                        className="flex flex-1 items-center gap-3 min-w-0 text-left cursor-pointer"
                        onClick={() => (detail.value = { name: p.name, isCask: p.isCask })}
                      >
                        <PackageIcon name={p.name} isCask={p.isCask} className="size-8" />
                        <span className="min-w-0">
                          <span className="block font-medium truncate">{p.name}</span>
                          <span
                            className="block font-mono text-xs text-(--text-muted) truncate"
                            title={`${p.installedVersions.join(', ')} \u2192 ${p.currentVersion}`}
                          >
                            {p.installedVersions.join(', ')} {'\u2192'}{' '}
                            <span className="text-base-content">{p.currentVersion}</span>
                          </span>
                        </span>
                      </button>
                      {p.pinned ? (
                        <span className="badge badge-ghost badge-sm">{t('common.badgePinned')}</span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label={`${t('common.upgrade')} ${p.name}`}
                          disabled={busy.value !== null}
                          onClick={() =>
                            run(
                              keyOf(p),
                              () => api.upgrade(p.name, p.isCask),
                              () => (p.isCask ? openApps.beforeUpgrade([p.name], p.name) : Promise.resolve(true))
                            )
                          }
                        >
                          {busy.value === keyOf(p) ? spinner : t('common.upgrade')}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}

          <Panel title={t('dashboard.healthTitle')} className="flex flex-col">
            {scan.results ? (
              <HealthRow
                label={t('dashboard.vulnerable')}
                value={vulnerableCount(scan.results)}
                tone="text-error"
                onClick={() => onNavigate('security')}
              />
            ) : (
              <div className="flex items-center justify-between gap-3 py-1 text-sm">
                {t('dashboard.vulnerable')}
                <button
                  data-guide="dashboard-scan"
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={scan.busy !== null}
                  onClick={runScan}
                >
                  {scan.busy === 'scan' ? spinner : <ShieldIcon className="size-4" />}
                  {t('dashboard.scan')}
                </button>
              </div>
            )}
            {scanError.value && (
              <ErrorAlert title={t('security.scanErrorTitle')} message={scanError.value} className="text-sm my-2" />
            )}
            <HealthRow
              label={t('dashboard.servicesFailed')}
              value={services.loading || services.error ? null : failed}
              tone="text-error"
              onClick={() => onNavigate('services')}
            />
            <HealthRow
              label={t('dashboard.deprecated')}
              value={info.deprecatedCount}
              tone="text-warning"
              title={t('dashboard.deprecatedTooltip')}
              onClick={() => onNavigateInstalled('deprecated')}
            />
            <HealthRow
              label={t('dashboard.disabled')}
              value={info.disabledCount}
              tone="text-error"
              title={t('dashboard.disabledTooltip')}
              onClick={() => onNavigateInstalled('disabled')}
            />
            <HealthRow
              label={t('dashboard.brokenCasks')}
              value={brokenCasks.value}
              tone="text-warning"
              title={t('dashboard.brokenCasksTooltip')}
              onClick={() => {
                openRepairTab()
                onNavigate('maintenance')
              }}
            />
            <HealthRow
              guide="dashboard-duplicates"
              label={t('dashboard.duplicates')}
              value={duplicateCount(duplicatesSignal.value.groups)}
              tone="text-warning"
              title={t('dashboard.duplicatesTooltip')}
              onClick={() => {
                openDuplicatesTab()
                onNavigate('maintenance')
              }}
            />
            <HealthRow
              label={t('dashboard.pinned')}
              value={info.pinnedCount}
              title={t('dashboard.pinnedTooltip')}
              onClick={() => onNavigateInstalled('pinned')}
            />
            <div className="mt-auto pt-3">
              <button
                data-guide="dashboard-doctor"
                type="button"
                className="btn btn-sm btn-primary"
                disabled={busy.value !== null}
                onClick={() => run('doctor', () => api.doctor())}
              >
                {busy.value === 'doctor' ? spinner : <WrenchIcon className="size-4" />}
                {t('dashboard.runDoctor')}
              </button>
            </div>
          </Panel>

          <Panel
            title={t('dashboard.recentActivity')}
            onViewAll={() => onNavigate('history')}
            className={showUpdates ? '@3xl:col-span-3' : '@3xl:col-span-2 @3xl:order-first'}
          >
            {history.value?.length === 0 ? (
              <div className="flex flex-col items-center text-center gap-2 py-8 px-4">
                <span className="grid place-items-center size-12 rounded-full bg-surface-hi border border-base-300 text-primary">
                  <ClockIcon className="size-6" />
                </span>
                <p className="font-medium">{t('history.noActivity')}</p>
                <p className="text-sm text-(--text-muted) max-w-xs">{t('dashboard.noActivityHint')}</p>
                <div className="flex flex-wrap justify-center gap-2 mt-1">
                  <button
                    data-guide="dashboard-first-search"
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => onNavigate('search')}
                  >
                    {t('dashboard.searchPlaceholder')}
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => onNavigate('history')}>
                    {t('app.viewTitles.history')}
                  </button>
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-base-300/60 text-sm">
                {history.value?.slice(0, showUpdates ? ACTIVITY_SHOWN : ACTIVITY_SHOWN_UP_TO_DATE).map((e) => (
                  <li key={`${e.time}${e.name}`} className="flex items-center gap-3 py-2.5">
                    {e.success ? (
                      <CheckIcon className="size-4 shrink-0 text-success" />
                    ) : (
                      <XIcon className="size-4 shrink-0 text-error" />
                    )}
                    <span className="flex-1 truncate" title={e.name}>
                      <span className="capitalize">{e.action}</span> <span className="font-medium">{e.name}</span>
                    </span>
                    <span className="text-xs text-(--text-muted) whitespace-nowrap">
                      {formatHomebrewLastUpdated(t, e.time)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      <PackageDetailModal target={detail.value} onClose={() => (detail.value = null)} onChanged={bump} />
    </div>
  )
}
