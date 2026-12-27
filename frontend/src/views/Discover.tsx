import { untracked, useComputed, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, DiscoverResult } from '../lib/api'
import { filterByKind, DiscoverKind } from '../lib/discover'
import { useJobs } from '../context/JobsContext'
import { bump, useRefreshEffect } from '../context/RefreshSignal'
import PackageDetailModal, { DetailTarget } from '../components/PackageDetailModal'
import SearchResultCard from '../components/SearchResultCard'
import PageTitle from '../components/PageTitle'
import LoadingRow from '../components/LoadingRow'
import ErrorAlert from '../components/ErrorAlert'
import EmptyState from '../components/EmptyState'
import { TrendingIcon } from '../components/Icons'

type Tab = 'popular' | 'trending'

export default function Discover() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const tab = useSignal<Tab>('popular')
  const kind = useSignal<DiscoverKind>('all')
  const enabled = useSignal<boolean | null>(null)
  const lists = useSignal<Partial<Record<Tab, DiscoverResult>>>({})
  // Tabs with a request in flight, so a tab is never fetched twice at once.
  const inFlight = useSignal<ReadonlySet<Tab>>(new Set())
  const loading = useComputed(() => inFlight.value.has(tab.value))
  const turnOnError = useSignal<string | null>(null)
  const error = useSignal<string | null>(null)
  // Bumped to fetch the current tab again after an error or turning Discover on.
  const reload = useSignal(0)
  const detail = useSignal<DetailTarget | null>(null)
  const installedKeys = useSignal<Set<string>>(new Set())
  const rowBusy = useSignal<string | null>(null)

  useRefreshEffect(() => {
    api
      .listInstalled()
      .then((pkgs) => (installedKeys.value = new Set(pkgs.map((p) => `${p.isCask ? 'c' : 'f'}:${p.name}`))))
      .catch(() => {})
  })

  useSignalEffect(() => {
    api
      .discoverEnabled()
      .then((on) => (enabled.value = on))
      .catch(() => (enabled.value = true))
  })

  // Loads the selected tab once, then keeps it for the life of the page.
  useSignalEffect(() => {
    const current = tab.value
    void reload.value
    if (enabled.value !== true) return
    untracked(() => {
      if (lists.value[current] || inFlight.value.has(current)) return
      inFlight.value = new Set(inFlight.value).add(current)
      error.value = null
      api
        .discover(current)
        .then((r) => (lists.value = { ...lists.value, [current]: r }))
        .catch((e) => {
          if (tab.peek() === current) error.value = String(e)
        })
        .finally(() => {
          const next = new Set(inFlight.value)
          next.delete(current)
          inFlight.value = next
        })
    })
  })

  const current = useComputed(() => lists.value[tab.value])
  const shown = useComputed(() => filterByKind(current.value?.items ?? [], kind.value))

  async function turnOn() {
    turnOnError.value = null
    try {
      await api.setDiscoverEnabled(true)
      enabled.value = true
    } catch (e) {
      turnOnError.value = String(e)
    }
  }

  async function quickInstall(name: string, isCask: boolean) {
    const key = `${isCask ? 'c' : 'f'}:${name}`
    rowBusy.value = key
    const job = await runAction(() => api.install(name, isCask))
    rowBusy.value = null
    if (job.status === 'success') installedKeys.value = new Set(installedKeys.value).add(key)
    bump()
  }

  const tabButton = (value: Tab, label: string) => (
    <button
      role="tab"
      aria-selected={tab.value === value}
      className={`tab ${tab.value === value ? 'tab-active' : ''}`}
      onClick={() => {
        tab.value = value
        error.value = null
      }}
    >
      {label}
    </button>
  )
  const kindButton = (value: DiscoverKind, label: string) => (
    <button
      role="tab"
      aria-selected={kind.value === value}
      className={`tab ${kind.value === value ? 'tab-active' : ''}`}
      onClick={() => (kind.value = value)}
    >
      {label}
    </button>
  )

  return (
    <div className="p-6">
      <PageTitle className="mb-1">{t('discover.title')}</PageTitle>
      <p className="text-base-content/60 text-sm mb-4">{t('discover.subtitle')}</p>

      {enabled.value === false ? (
        <EmptyState icon={TrendingIcon}>
          <p className="mb-3">{t('discover.disabled')}</p>
          <button className="btn btn-sm btn-primary" onClick={() => void turnOn()}>
            {t('discover.turnOn')}
          </button>
          {turnOnError.value && (
            <ErrorAlert
              title={t('discover.turnOnFailedTitle')}
              message={turnOnError.value}
              className="mt-3 text-left text-sm"
            />
          )}
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mb-4">
            <div role="tablist" aria-label={t('discover.listLabel')} className="tabs tabs-box tabs-sm w-fit">
              {tabButton('popular', t('discover.tabPopular'))}
              {tabButton('trending', t('discover.tabTrending'))}
            </div>
            <div role="tablist" aria-label={t('discover.kindLabel')} className="tabs tabs-box tabs-sm w-fit">
              {kindButton('all', t('discover.kindAll'))}
              {kindButton('formula', t('discover.kindFormulae'))}
              {kindButton('cask', t('discover.kindCasks'))}
            </div>
          </div>

          <p className="text-xs text-base-content/50 mb-3">
            {tab.value === 'popular' ? t('discover.popularNote') : t('discover.trendingNote')}
          </p>

          {current.value?.stale && (
            <div role="status" className="alert alert-warning alert-soft mb-4 text-sm">
              {t('discover.stale', { date: new Date(current.value.fetchedAt).toLocaleDateString() })}
            </div>
          )}

          {error.value && (
            <ErrorAlert
              title={t('discover.offlineTitle')}
              message={t('discover.offlineBody', { error: error.value })}
              onRetry={() => (reload.value = reload.value + 1)}
            />
          )}

          {loading.value && <LoadingRow>{t('discover.loading')}</LoadingRow>}

          {current.value && (
            <div className="flex flex-col gap-3">
              {shown.value.map((r) => {
                const key = `${r.isCask ? 'c' : 'f'}:${r.name}`
                return (
                  <SearchResultCard
                    key={key}
                    result={r}
                    installed={installedKeys.value.has(key)}
                    busy={rowBusy.value === key}
                    onOpenDetail={() => (detail.value = { name: r.name, isCask: r.isCask })}
                    onInstall={() => void quickInstall(r.name, r.isCask)}
                  />
                )
              })}
              {shown.value.length === 0 && (
                <div className="text-base-content/50 text-sm py-8 text-center">{t('discover.empty')}</div>
              )}
            </div>
          )}
        </>
      )}

      <PackageDetailModal target={detail.value} onClose={() => (detail.value = null)} onChanged={() => bump()} />
    </div>
  )
}
