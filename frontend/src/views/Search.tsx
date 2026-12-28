import { untracked, useComputed, useSignal, useSignalEffect } from '@preact/signals'
import { useScreenReport } from '../context/ScreenContextSignal'
import { useTranslation } from 'react-i18next'
import { api, SearchResult } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { bump, useRefreshEffect } from '../context/RefreshSignal'
import { confirmInstall } from '../context/InstallPreviewSignal'
import PackageDetailModal, { DetailTarget } from '../components/PackageDetailModal'
import SearchResultCard from '../components/SearchResultCard'
import TryToolDialog from '../components/TryToolDialog'
import UntrustedTapNotice from '../components/UntrustedTapNotice'
import { SearchIcon } from '../components/Icons'
import { loadTaps, untrustedTaps } from '../context/TapsSignal'
import Tabs, { TabPanel } from '../components/Tabs'
import EmptyState from '../components/EmptyState'
import PageTitle from '../components/PageTitle'
import { Popularity, sortByPopularity } from '../lib/discover'
import { useRowBusy } from '../lib/useRowBusy'

type Filter = 'all' | 'formula' | 'cask'
type Sort = 'relevance' | 'popularity'

export default function Search({ initialQuery = '' }: { initialQuery?: string }) {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const query = useSignal(initialQuery)
  const results = useSignal<SearchResult[] | null>(null)
  const loading = useSignal(false)
  const providers = useSignal<{ command: string; results: SearchResult[] } | null>(null)
  const filter = useSignal<Filter>('all')
  useScreenReport('search', () => [query.value.trim() ? `search: “${query.value.trim()}”` : '', `tab: ${filter.value}`])
  const detail = useSignal<DetailTarget | null>(null)
  const tryTarget = useSignal<{ name: string; installed: boolean } | null>(null)
  const installedKeys = useSignal<Set<string>>(new Set())
  const rowBusy = useRowBusy()
  const searchDesc = useSignal(false)
  const sort = useSignal<Sort>('relevance')
  const popularity = useSignal<Popularity | null>(null)
  const sortError = useSignal<string | null>(null)
  // Bumped to run the same search again, after trusting a tap reveals more.
  const rerun = useSignal(0)
  // issuedSeq: id of the most recently *fired* search request (assigned
  // when its debounce elapses, not on every keystroke). appliedSeq: id
  // of the most recently *applied* (rendered) response. Together these let
  // every request run to completion and update the UI as it lands -- a
  // response is only refused if something newer has already been applied,
  // not merely because a newer request has since started. That's what
  // keeps typing responsive (an early, fast response can render before a
  // slower later one arrives) while still guaranteeing a slow, broader,
  // out-of-order response (e.g. "ard" arriving after "arduino" already
  // rendered) can never clobber a fresher, more relevant one.
  // Never rendered, so they're only read inside callbacks and never
  // subscribe anything.
  const issuedSeq = useSignal(0)
  const appliedSeq = useSignal(0)

  useRefreshEffect(() => {
    void loadTaps()
    api
      .listInstalled()
      .then((pkgs) => (installedKeys.value = new Set(pkgs.map((p) => `${p.isCask ? 'c' : 'f'}:${p.name}`))))
      .catch(() => {})
  })

  // Tracks only the query, the descriptions toggle and rerun; the rest runs
  // untracked so writing results/loading doesn't re-trigger it.
  useSignalEffect(() => {
    const q = query.value.trim()
    const desc = searchDesc.value
    void rerun.value
    return untracked(() => {
      if (!q) {
        results.value = null
        loading.value = false
        return
      }
      loading.value = true
      // Debounced so fast, continuous typing doesn't fire a real search on
      // every keystroke -- but once a request does fire, it's left to run
      // and its response is allowed to render (not aborted) purely because
      // a newer request has since started. Only an out-of-order response --
      // one that resolves after something issued later has already been
      // applied -- gets dropped. That's the actual bug: a broader query
      // (e.g. "ard", which matches far more packages than "arduino" and so
      // takes longer to enrich/rank) arriving after a narrower one and
      // clobbering its more relevant results, not merely that two requests
      // overlapped.
      const handle = setTimeout(() => {
        const seq = ++issuedSeq.value
        api
          .search(q, desc)
          .then((r) => {
            if (seq > appliedSeq.value) {
              appliedSeq.value = seq
              results.value = r
            }
          })
          .catch(() => {
            if (seq > appliedSeq.value) {
              appliedSeq.value = seq
              results.value = []
            }
          })
          .finally(() => {
            // Only the most recently *issued* request controls the spinner
            // -- an older one settling after a newer one has already started
            // shouldn't flip loading back off.
            if (seq === issuedSeq.value) loading.value = false
          })
      }, 300)
      return () => clearTimeout(handle)
    })
  })

  // Which packages provide a command with this name. Separate from the search
  // above, so neither waits for the other.
  useSignalEffect(() => {
    const command = query.value.trim()
    if (!command) return
    const handle = setTimeout(() => {
      api
        .providers(command)
        .then((r) => {
          if (untracked(() => query.value.trim()) === command) providers.value = { command, results: r }
        })
        .catch(() => {})
    }, 300)
    return () => clearTimeout(handle)
  })

  const provided = useComputed(() => {
    const p = providers.value
    return p && p.command === query.value.trim() && filter.value !== 'cask' ? p.results : []
  })

  async function chooseSort(next: Sort) {
    sortError.value = null
    if (next === 'popularity') {
      // Asked for each time: the backend caches it, and it refuses once Discover is turned off.
      try {
        popularity.value = await api.searchPopularity()
      } catch (e) {
        popularity.value = null
        sortError.value = String(e)
        sort.value = 'relevance'
        return
      }
    }
    sort.value = next
  }

  const filtered = useComputed(() => {
    if (!results.value) return []
    const ordered =
      sort.value === 'popularity' && popularity.value
        ? sortByPopularity(results.value, popularity.value)
        : results.value
    return ordered.filter((r) => {
      if (filter.value === 'formula') return !r.isCask
      if (filter.value === 'cask') return r.isCask
      return true
    })
  })

  async function quickInstall(r: SearchResult) {
    const key = `${r.isCask ? 'c' : 'f'}:${r.name}`
    const choice = await confirmInstall(r.name, r.isCask)
    if (!choice) return
    const job = await rowBusy.track(key, () => runAction(() => api.installWith(r.name, r.isCask, choice.options)))
    if (job.status === 'success') installedKeys.value = new Set(installedKeys.value).add(key)
    bump()
  }

  const card = (r: SearchResult) => {
    const key = `${r.isCask ? 'c' : 'f'}:${r.name}`
    return (
      <SearchResultCard
        key={key}
        result={r}
        installed={installedKeys.value.has(key)}
        busy={rowBusy.has(key)}
        onOpenDetail={() => (detail.value = { name: r.name, isCask: r.isCask })}
        onInstall={() => void quickInstall(r)}
        onTry={() => (tryTarget.value = { name: r.name, installed: installedKeys.value.has(key) })}
      />
    )
  }

  return (
    <div className="p-6">
      <PageTitle>{t('search.title')}</PageTitle>
      <p className="text-(--text-muted) text-sm mb-4">{t('search.subtitle')}</p>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mb-4">
        <label className="input w-full max-w-lg">
          <SearchIcon className="size-4 opacity-50" />
          <input
            data-guide="search-input"
            type="text"
            placeholder={t('search.placeholder')}
            value={query.value}
            autoFocus
            onInput={(e) => (query.value = e.currentTarget.value)}
          />
          {loading.value && <span className="loading loading-spinner loading-xs" />}
        </label>

        <label className="label cursor-pointer gap-2 text-sm w-fit">
          <input
            data-guide="search-desc"
            type="checkbox"
            className="checkbox checkbox-sm"
            checked={searchDesc.value}
            onChange={(e) => (searchDesc.value = e.currentTarget.checked)}
          />
          <span className="text-base-content">{t('search.searchDescLabel')}</span>
        </label>

        <label className="label gap-2 text-sm w-fit">
          <span className="text-base-content">{t('search.sortLabel')}</span>
          <select
            data-guide="search-sort"
            className="select select-sm w-auto"
            value={sort.value}
            onChange={(e) => void chooseSort(e.currentTarget.value as Sort)}
          >
            <option value="relevance">{t('search.sortRelevance')}</option>
            <option value="popularity">{t('search.sortPopularity')}</option>
          </select>
        </label>
      </div>

      {sortError.value && (
        <p role="status" className="text-warning text-sm mb-4">
          {t('search.sortPopularityFailed', { error: sortError.value })}
        </p>
      )}

      {results.value && (
        <Tabs
          idBase="search"
          guide="search-tabs"
          value={filter.value}
          onChange={(id) => (filter.value = id)}
          items={[
            { id: 'all', label: t('search.tabAll', { count: results.value.length }) },
            { id: 'formula', label: t('search.tabFormulae', { count: results.value.filter((r) => !r.isCask).length }) },
            { id: 'cask', label: t('search.tabCasks', { count: results.value.filter((r) => r.isCask).length }) },
          ]}
          className="tabs tabs-box tabs-sm w-fit mb-4"
        />
      )}

      {!results.value && !loading.value && <EmptyState>{t('search.emptyPrompt')}</EmptyState>}

      {results.value && untrustedTaps.value.length > 0 && (
        <div className="mb-4">
          <UntrustedTapNotice taps={untrustedTaps.value} onTrusted={() => rerun.value++} />
        </div>
      )}

      {provided.value.length > 0 && (
        <section className="mb-6">
          <h2 className="text-sm font-medium text-(--text-muted) mb-2">
            {t('search.providesCommand', { command: query.value.trim() })}
          </h2>
          <div className="flex flex-col gap-3">{provided.value.map(card)}</div>
        </section>
      )}

      {results.value && (
        // Dimmed rather than cleared while a newer query is in flight --
        // these results are about to be superseded by whatever's loading
        // now (see the effect above), so this keeps that visible instead
        // of letting a stale, possibly-irrelevant list sit there looking
        // current until the new one lands.
        <TabPanel
          idBase="search"
          value={filter.value}
          className={`flex flex-col gap-3 transition-opacity ${loading.value ? 'opacity-50' : ''}`}
        >
          {filtered.value.map(card)}
          {filtered.value.length === 0 && !loading.value && <EmptyState>{t('search.noResults')}</EmptyState>}
        </TabPanel>
      )}

      <PackageDetailModal
        target={detail.value}
        onClose={() => (detail.value = null)}
        onChanged={() => {
          bump()
        }}
      />
      {tryTarget.value && (
        <TryToolDialog
          key={tryTarget.value.name}
          name={tryTarget.value.name}
          installed={tryTarget.value.installed}
          onClose={() => (tryTarget.value = null)}
        />
      )}
    </div>
  )
}
