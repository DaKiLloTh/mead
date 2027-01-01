import { useRunningApps } from '../lib/useRunningApps'
import { useComputed, useSignal } from '@preact/signals'
import AskMeadowButton from '../components/AskMeadowButton'
import { useScreenReport } from '../context/ScreenContextSignal'
import { useTranslation } from 'react-i18next'
import { api, BrewPackage } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import { useUserData } from '../context/UserDataContext'
import { installedPackagesSignal, useInstalledPackages } from '../context/InstalledPackagesSignal'
import { bump, useRefreshEffect } from '../context/RefreshSignal'
import { brewfileEntries, isInBrewfile, loadBrewfileEntries, toggleInBrewfile } from '../context/BrewfileSignal'
import PackageDetailModal, { DetailTarget } from '../components/PackageDetailModal'
import PackageIcon from '../components/PackageIcon'
import TypeBadge from '../components/TypeBadge'
import EmptyState from '../components/EmptyState'
import TableShell from '../components/TableShell'
import Tabs, { TabPanel } from '../components/Tabs'
import LoadingRow from '../components/LoadingRow'
import {
  ArrowUpCircleIcon,
  BadgeOutdatedIcon,
  BrewfileIcon,
  PinIcon,
  SearchIcon,
  StarIcon,
  TrashIcon,
} from '../components/Icons'
import ErrorAlert from '../components/ErrorAlert'
import { useUninstall, useUninstallMany } from '../lib/useUninstall'
import { rankBySearch } from '../lib/searchRelevance'
import { showContextMenu } from '../lib/contextMenu'
import PageTitle from '../components/PageTitle'
import { DeprecationNotice } from '../components/DeprecationCard'
import { useRowBusy } from '../lib/useRowBusy'

export type Filter = 'all' | 'formula' | 'cask' | 'outdated' | 'favorites' | 'deprecated' | 'disabled' | 'pinned'

interface Props {
  initialFilter?: Filter
}

function rowKey(p: BrewPackage) {
  return `${p.isCask ? 'c' : 'f'}:${p.name}`
}

export default function Installed({ initialFilter }: Props) {
  const { t } = useTranslation()
  const { runAction, notify } = useJobs()
  const confirm = useConfirm()
  const uninstallWithElevation = useUninstall()
  const running = useRunningApps()
  const uninstallMany = useUninstallMany()
  const userData = useUserData()
  const { packages: cachedPkgs, loading, error, refresh: refreshPackages } = useInstalledPackages()
  const pkgs = cachedPkgs ?? []
  const leaves = useSignal<Set<string>>(new Set())
  const filter = useSignal<Filter>(initialFilter ?? 'all')

  const query = useSignal('')
  useScreenReport('installed', () => [`tab: ${filter.value}`, query.value ? `search: “${query.value}”` : ''])
  const detail = useSignal<DetailTarget | null>(null)
  const rowBusy = useRowBusy()
  const selected = useSignal<Set<string>>(new Set())
  const bulkBusy = useSignal(false)

  function loadLeaves() {
    api
      .leaves()
      .then((l) => (leaves.value = new Set(l)))
      .catch(() => {})
  }

  useRefreshEffect(loadLeaves)
  useRefreshEffect(() => void loadBrewfileEntries())

  async function toggleBrewfile(p: BrewPackage) {
    const listed = isInBrewfile(brewfileEntries.value, p.name, p.isCask, p.tap)
    try {
      await toggleInBrewfile(p.name, p.tap, p.isCask)
      notify('success', t(listed ? 'keptBrewfile.removedToast' : 'keptBrewfile.addedToast', { name: p.name }))
    } catch (e) {
      notify('error', String(e))
    }
  }

  // Full reload of both the shared package cache and this view's own leaves
  // lookup — used by the error-retry button and by actions (pin/unpin) that
  // don't otherwise call `bump()`. Actions that do call `bump()` already get
  // the package cache refreshed via that shared signal (see App.tsx), so
  // they only need to refresh `leaves` themselves.
  function load() {
    refreshPackages()
    loadLeaves()
  }

  const filtered = useComputed(() => {
    const inTab = (installedPackagesSignal.value.packages ?? []).filter((p) => {
      if (filter.value === 'formula' && p.isCask) return false
      if (filter.value === 'cask' && !p.isCask) return false
      if (filter.value === 'outdated' && !p.outdated) return false
      if (filter.value === 'favorites' && !userData.isFavorite(p.name, p.isCask)) return false
      if (filter.value === 'deprecated' && !p.deprecated) return false
      if (filter.value === 'disabled' && !p.disabled) return false
      if (filter.value === 'pinned' && !p.pinned) return false
      return true
    })
    // With a query, matches are ordered by relevance (an exact name first)
    // instead of the list's own order.
    return rankBySearch(inTab, query.value)
  })

  function toggleSelected(p: BrewPackage) {
    const key = rowKey(p)
    const next = new Set(selected.value)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    selected.value = next
  }

  function toggleSelectAll() {
    if (selected.value.size === filtered.value.length) {
      selected.value = new Set()
    } else {
      selected.value = new Set(filtered.value.map(rowKey))
    }
  }

  const selectedPkgs = filtered.value.filter((p) => selected.value.has(rowKey(p)))

  async function quickUninstall(p: BrewPackage) {
    const openApps = p.isCask ? await running.open([p.name]) : []
    const answer = await confirm({
      title: t('installed.confirmUninstallTitle', { name: p.name }),
      body:
        openApps.length > 0
          ? `${t('installed.confirmUninstallBody')}\n\n${running.note}`
          : t('installed.confirmUninstallBody'),
      danger: true,
      confirmLabel: t('common.uninstall'),
      checkboxes: p.isCask ? [{ label: t('installed.checkboxRemoveAppData') }] : [],
      apps: openApps,
    })
    const { checked } = answer
    if (!(await running.settle(openApps, answer))) return
    const zap = checked[0] ?? false
    await rowBusy.track(p.name, () =>
      uninstallWithElevation(
        { name: p.name, isCask: p.isCask, zap },
        {
          title: t('installed.elevateUninstallTitle'),
          body: t('installed.elevateUninstallBody'),
          confirmLabel: t('installed.elevateUninstallConfirmLabel'),
        }
      )
    )
    loadLeaves()
    bump()
  }

  async function quickUpgrade(p: BrewPackage) {
    await rowBusy.track(p.name, async () => {
      if (p.isCask && !(await running.beforeUpgrade([p.name], p.name))) return
      await runAction(() => api.upgrade(p.name, p.isCask))
    })
    loadLeaves()
    bump()
  }

  async function togglePin(p: BrewPackage) {
    await rowBusy.track(p.name, () =>
      runAction(() => (p.pinned ? api.unpin(p.name, p.isCask) : api.pin(p.name, p.isCask)))
    )
    load()
  }

  // The same actions as the row's own buttons.
  function openRowMenu(e: MouseEvent, p: BrewPackage) {
    const disabled = rowBusy.has(p.name)
    showContextMenu(e, [
      { label: t('menu.showDetails'), run: () => (detail.value = { name: p.name, isCask: p.isCask }) },
      { label: t('menu.openInNewWindow'), run: () => void api.openPackageWindow(p.name, p.isCask) },
      ...(p.outdated ? [{ label: t('common.upgrade'), disabled, run: () => void quickUpgrade(p) }] : []),
      { label: p.pinned ? t('common.unpin') : t('common.pin'), disabled, run: () => void togglePin(p) },
      {
        label: isInBrewfile(brewfileEntries.value, p.name, p.isCask, p.tap)
          ? t('keptBrewfile.removeFromBrewfile')
          : t('keptBrewfile.addToBrewfile'),
        run: () => void toggleBrewfile(p),
      },
      { label: t('common.uninstall'), disabled, run: () => void quickUninstall(p) },
    ])
  }

  async function bulkUninstall() {
    const anyCasks = selectedPkgs.some((p) => p.isCask)
    const openApps = await running.open(selectedPkgs.filter((p) => p.isCask).map((p) => p.name))
    const names = selectedPkgs.map((p) => p.name).join(', ')
    const answer = await confirm({
      title: t('installed.confirmBulkUninstallTitle', { count: selectedPkgs.length }),
      body: openApps.length > 0 ? `${names}\n\n${running.note}` : names,
      danger: true,
      confirmLabel: t('installed.confirmBulkUninstallLabel'),
      checkboxes: anyCasks ? [{ label: t('installed.checkboxRemoveAppDataCasks') }] : [],
      apps: openApps,
    })
    const { checked } = answer
    if (!(await running.settle(openApps, answer))) return
    const zap = checked[0] ?? false
    bulkBusy.value = true
    await uninstallMany(
      selectedPkgs.map((p) => ({ name: p.name, isCask: p.isCask, zap })),
      (names) => ({
        title: t('installed.elevateUninstallTitle'),
        body: t('installed.elevateBulkUninstallBody', { names: names.join(', ') }),
        confirmLabel: t('installed.elevateUninstallConfirmLabel'),
      })
    )
    bulkBusy.value = false
    selected.value = new Set()
    loadLeaves()
    bump()
  }

  async function bulkUpgrade() {
    bulkBusy.value = true
    for (const p of selectedPkgs.filter((p) => p.outdated)) {
      if (p.isCask && !(await running.beforeUpgrade([p.name], p.name))) continue
      await runAction(() => api.upgrade(p.name, p.isCask))
    }
    bulkBusy.value = false
    selected.value = new Set()
    loadLeaves()
    bump()
  }

  async function bulkPin() {
    bulkBusy.value = true
    for (const p of selectedPkgs.filter((p) => !p.pinned)) {
      await runAction(() => api.pin(p.name, p.isCask))
    }
    bulkBusy.value = false
    selected.value = new Set()
    load()
  }

  const formulaCount = pkgs.filter((p) => !p.isCask).length
  const caskCount = pkgs.filter((p) => p.isCask).length
  const outdatedCount = pkgs.filter((p) => p.outdated).length
  const favoriteCount = pkgs.filter((p) => userData.isFavorite(p.name, p.isCask)).length
  const deprecatedCount = pkgs.filter((p) => p.deprecated).length
  const disabledCount = pkgs.filter((p) => p.disabled).length
  const pinnedCount = pkgs.filter((p) => p.pinned).length

  const statusBadges = (p: BrewPackage) => (
    <div className="flex gap-1 flex-wrap">
      {p.outdated && (
        <span className="badge badge-sm badge-warning gap-1">
          <BadgeOutdatedIcon className="size-3" />
          {t('common.badgeOutdated')}
        </span>
      )}
      {p.pinned && <span className="badge badge-sm badge-ghost">{t('common.badgePinned')}</span>}
      {!p.isCask && leaves.value.has(p.name) && (
        <span className="badge badge-sm badge-ghost">{t('installed.badgeLeaf')}</span>
      )}
      {!p.isCask && !p.linked && (
        <span className="badge badge-sm badge-warning badge-outline">{t('common.badgeUnlinked')}</span>
      )}
      {p.isCask && p.autoUpdates && (
        <span className="badge badge-sm badge-ghost whitespace-nowrap">{t('common.badgeAutoUpdates')}</span>
      )}
    </div>
  )

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-4 gap-4">
        <div>
          <PageTitle>{t('installed.title')}</PageTitle>
          <p className="text-(--text-muted) text-sm">
            {error ? t('installed.subtitleError') : t('installed.subtitleCount', { count: pkgs.length })}
          </p>
        </div>
        <label className="input input-sm w-64">
          <SearchIcon className="size-4 opacity-50" />
          <input
            data-guide="installed-filter"
            type="text"
            placeholder={t('installed.filterPlaceholder')}
            value={query.value}
            onInput={(e) => (query.value = e.currentTarget.value)}
          />
        </label>
      </div>

      <div className="flex items-center justify-between mb-4 gap-4 flex-wrap">
        <Tabs
          idBase="installed"
          guide="installed-tabs"
          value={filter.value}
          onChange={(id) => (filter.value = id)}
          items={[
            { id: 'all', label: t('installed.tabAll', { count: pkgs.length }) },
            { id: 'formula', label: t('installed.tabFormulae', { count: formulaCount }) },
            { id: 'cask', label: t('installed.tabCasks', { count: caskCount }) },
            { id: 'outdated', label: t('installed.tabOutdated', { count: outdatedCount }) },
            { id: 'favorites', label: t('installed.tabFavorites', { count: favoriteCount }) },
            { id: 'deprecated', label: t('installed.tabDeprecated', { count: deprecatedCount }) },
            { id: 'disabled', label: t('installed.tabDisabled', { count: disabledCount }) },
            { id: 'pinned', label: t('installed.tabPinned', { count: pinnedCount }) },
          ]}
          className="tabs tabs-box tabs-sm w-fit"
        />

        {selected.value.size > 0 && (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-(--text-muted)">{t('installed.selectedCount', { count: selected.value.size })}</span>
            <button
              data-guide="installed-bulk-upgrade"
              type="button"
              className="btn btn-xs"
              disabled={bulkBusy.value}
              onClick={bulkUpgrade}
            >
              {t('common.upgrade')}
            </button>
            <button
              data-guide="installed-bulk-pin"
              type="button"
              className="btn btn-xs"
              disabled={bulkBusy.value}
              onClick={bulkPin}
            >
              {t('common.pin')}
            </button>
            <button
              data-guide="installed-bulk-uninstall"
              type="button"
              className="btn btn-xs btn-error"
              disabled={bulkBusy.value}
              onClick={bulkUninstall}
            >
              {t('common.uninstall')}
            </button>
          </div>
        )}
      </div>

      <TabPanel idBase="installed" value={filter.value}>
        {error ? (
          <ErrorAlert title={t('installed.errorTitle')} message={error} onRetry={load} />
        ) : loading && pkgs.length === 0 ? (
          <LoadingRow>{t('common.loading')}</LoadingRow>
        ) : filtered.value.length === 0 ? (
          <EmptyState icon={SearchIcon} pose={false}>
            {t('installed.noMatches')}
          </EmptyState>
        ) : (
          <div className="@container">
            <TableShell
              colgroup={[
                <col className="w-8" />,
                <col />,
                <col className="hidden @3xl:table-column w-24" />,
                <col className="w-24 @xl:w-28 @3xl:w-40 @5xl:w-52" />,
                <col className="hidden @2xl:table-column w-32 @3xl:w-40 @5xl:w-56" />,
                <col className="w-28" />,
              ]}
            >
              <thead>
                <tr>
                  <th>
                    <input
                      data-guide="installed-select-all"
                      type="checkbox"
                      className="checkbox checkbox-xs"
                      aria-label={t('installed.selectAllRows')}
                      checked={filtered.value.length > 0 && selected.value.size === filtered.value.length}
                      onChange={toggleSelectAll}
                    />
                  </th>
                  <th>{t('installed.colName')}</th>
                  <th className="hidden @3xl:table-cell">{t('installed.colType')}</th>
                  <th>{t('installed.colVersion')}</th>
                  <th className="hidden @2xl:table-cell">{t('installed.colStatus')}</th>
                  <th className="text-right">{t('installed.colActions')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.value.map((p) => {
                  const key = rowKey(p)
                  const favorite = userData.isFavorite(p.name, p.isCask)
                  return (
                    <tr key={key} className="hover:bg-surface-hi" onContextMenu={(e) => openRowMenu(e, p)}>
                      <td>
                        <input
                          type="checkbox"
                          className="checkbox checkbox-xs"
                          aria-label={t('installed.selectRow', { name: p.name })}
                          checked={selected.value.has(key)}
                          onChange={() => toggleSelected(p)}
                        />
                      </td>
                      <td
                        className="cursor-pointer"
                        onClick={() => (detail.value = { name: p.name, isCask: p.isCask })}
                      >
                        <div className="font-medium flex items-center gap-1.5 min-w-0">
                          <PackageIcon name={p.name} isCask={p.isCask} className="size-5" />
                          {favorite && <StarIcon filled className="size-3.5 text-warning shrink-0" />}
                          <button
                            type="button"
                            className="wrap-anywhere text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-primary rounded"
                            onClick={(e) => {
                              e.stopPropagation()
                              detail.value = { name: p.name, isCask: p.isCask }
                            }}
                          >
                            {p.name}
                          </button>
                        </div>
                        {p.desc && <div className="text-xs text-(--text-muted) truncate">{p.desc}</div>}
                        {p.deprecation && <DeprecationNotice deprecation={p.deprecation} />}

                        <div className="@3xl:hidden mt-1 flex flex-wrap items-center gap-1">
                          <TypeBadge isCask={p.isCask} />
                          <span className="@2xl:hidden contents">{statusBadges(p)}</span>
                        </div>
                      </td>
                      <td className="hidden @3xl:table-cell">
                        <TypeBadge isCask={p.isCask} />
                      </td>
                      <td className="font-mono text-xs truncate" title={p.installedVersion || p.version}>
                        {p.installedVersion || p.version}
                      </td>
                      <td className="hidden @2xl:table-cell">{statusBadges(p)}</td>
                      <td>
                        <div className="flex justify-end gap-1">
                          {p.outdated && (
                            <AskMeadowButton
                              compact
                              item={{
                                label: t('assistant.attachOutdated', { name: p.name }),
                                detail: `outdated ${p.isCask ? 'cask' : 'formula'}: ${p.name}, installed ${p.installedVersion}${p.pinned ? ' (pinned)' : ''}`,
                              }}
                              question={t('assistant.askOutdated', {
                                name: p.name,
                                from: p.installedVersion,
                                to: t('installed.tabOutdated'),
                              })}
                            />
                          )}
                          {p.outdated && (
                            <button
                              data-guide="installed-row-upgrade"
                              type="button"
                              className="btn btn-xs btn-ghost text-warning"
                              disabled={rowBusy.has(p.name)}
                              onClick={() => quickUpgrade(p)}
                              title={t('installed.upgradeTooltip')}
                            >
                              <ArrowUpCircleIcon className="size-4" />
                            </button>
                          )}
                          <button
                            data-guide="installed-row-brewfile"
                            type="button"
                            className="btn btn-xs btn-ghost"
                            onClick={() => void toggleBrewfile(p)}
                            title={
                              isInBrewfile(brewfileEntries.value, p.name, p.isCask, p.tap)
                                ? t('keptBrewfile.removeFromBrewfile')
                                : t('keptBrewfile.addToBrewfile')
                            }
                            aria-label={
                              isInBrewfile(brewfileEntries.value, p.name, p.isCask, p.tap)
                                ? t('keptBrewfile.removeFromBrewfile')
                                : t('keptBrewfile.addToBrewfile')
                            }
                          >
                            <BrewfileIcon
                              filled={isInBrewfile(brewfileEntries.value, p.name, p.isCask, p.tap)}
                              className="size-4"
                            />
                          </button>
                          <button
                            data-guide="installed-row-pin"
                            type="button"
                            className="btn btn-xs btn-ghost"
                            disabled={rowBusy.has(p.name)}
                            onClick={() => togglePin(p)}
                            title={
                              p.pinned
                                ? t('installed.unpinTooltip')
                                : p.isCask && p.autoUpdates
                                  ? t('installed.pinCaskTooltip')
                                  : t('installed.pinTooltip')
                            }
                          >
                            <PinIcon className="size-4" />
                          </button>
                          <button
                            data-guide="installed-row-uninstall"
                            type="button"
                            className="btn btn-xs btn-ghost text-error"
                            disabled={rowBusy.has(p.name)}
                            onClick={() => quickUninstall(p)}
                            title={t('installed.uninstallTooltip')}
                          >
                            <TrashIcon className="size-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </TableShell>
          </div>
        )}
      </TabPanel>

      <PackageDetailModal
        target={detail.value}
        onClose={() => (detail.value = null)}
        onChanged={() => {
          loadLeaves()
          bump()
        }}
      />
    </div>
  )
}
