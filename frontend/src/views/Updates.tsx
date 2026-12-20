import { untracked, useComputed, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, OutdatedPackage } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { useUserData } from '../context/UserDataContext'
import { outdatedSignal, useOutdated } from '../context/OutdatedSignal'
import { bump, refreshSignal } from '../context/RefreshSignal'
import PackageDetailModal, { DetailTarget } from '../components/PackageDetailModal'
import UpgradePreview from '../components/UpgradePreview'
import TypeBadge from '../components/TypeBadge'
import TableShell from '../components/TableShell'
import LoadingRow from '../components/LoadingRow'
import EmptyState from '../components/EmptyState'
import { ArrowUpCircleIcon, CheckIcon, ClockIcon } from '../components/Icons'
import ErrorAlert from '../components/ErrorAlert'
import PageTitle from '../components/PageTitle'

const SNOOZE_OPTIONS = [
  { labelKey: 'updates.snoozeOneDay', days: 1 },
  { labelKey: 'updates.snoozeOneWeek', days: 7 },
  { labelKey: 'updates.snoozeOneMonth', days: 30 },
]

export default function Updates() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const userData = useUserData()
  // Non-greedy reads from the shared outdated cache (same source the
  // sidebar badge uses), rather than this view running its own independent
  // `api.outdated()` fetch -- two separate fetches racing to resolve is
  // exactly what made the sidebar badge and this page's own count disagree
  // for a moment after every refresh, even with nothing snoozed (issue
  // #124). The greedy toggle below is a genuinely different query
  // (`--greedy` pulls in a superset Homebrew normally excludes), so it
  // isn't served by the shared cache and still runs its own fetch, only
  // while active.
  const outdated = useOutdated()
  const greedyItems = useSignal<OutdatedPackage[]>([])
  const greedyLoading = useSignal(false)
  const greedyError = useSignal<string | null>(null)
  const rowBusy = useSignal<string | null>(null)
  const upgradingAll = useSignal(false)
  const previewing = useSignal(false)
  const showSnoozed = useSignal(false)
  const greedy = useSignal(false)
  const detail = useSignal<DetailTarget | null>(null)

  const items = useComputed(() => (greedy.value ? greedyItems.value : (outdatedSignal.value.items ?? [])))
  const loading = greedy.value ? greedyLoading.value : outdated.loading
  const error = greedy.value ? greedyError.value : outdated.error

  function loadGreedy() {
    greedyLoading.value = true
    greedyError.value = null
    api
      .outdated(true)
      .then((v) => (greedyItems.value = v))
      .catch((e) => (greedyError.value = String(e)))
      .finally(() => (greedyLoading.value = false))
  }

  // Re-fetches the greedy list when the toggle turns on and on every bump()
  // while it's on.
  useSignalEffect(() => {
    void refreshSignal.value
    if (greedy.value) untracked(loadGreedy)
  })

  // snoozedUntil reads the user data signal, so this recomputes when a
  // package is snoozed or unsnoozed.
  const split = useComputed(() => {
    const visible: OutdatedPackage[] = []
    const snoozed: OutdatedPackage[] = []
    for (const p of items.value) {
      if (userData.snoozedUntil(p.name, p.isCask)) {
        snoozed.push(p)
      } else {
        visible.push(p)
      }
    }
    return { visible, snoozed }
  })
  const { visible, snoozed } = split.value

  // bump() already covers the non-greedy refresh via the shared cache's
  // refresh(); only the greedy-specific fetch needs an explicit call here,
  // to avoid firing two outdated fetches back to back in the common case.
  async function upgradeOne(p: OutdatedPackage) {
    rowBusy.value = p.name
    await runAction(() => api.upgrade(p.name, p.isCask))
    rowBusy.value = null
    if (greedy.value) loadGreedy()
    bump()
  }

  async function upgradeAll() {
    upgradingAll.value = true
    await runAction(() => api.upgradeAll(greedy.value))
    upgradingAll.value = false
    if (greedy.value) loadGreedy()
    bump()
  }

  const list = showSnoozed.value ? snoozed : visible

  return (
    <div className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 mb-4">
        <div>
          <PageTitle>{t('updates.title')}</PageTitle>
          <p className="text-base-content/60 text-sm">
            {error
              ? t('updates.subtitleError')
              : visible.length === 0
                ? t('updates.subtitleUpToDate')
                : t('updates.subtitleCanUpgrade', { count: visible.length })}
            {!error && snoozed.length > 0 && t('updates.subtitleSnoozedSuffix', { count: snoozed.length })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="label cursor-pointer gap-2 text-sm">
            <input
              type="checkbox"
              className="checkbox checkbox-sm"
              checked={greedy.value}
              onChange={(e) => (greedy.value = e.currentTarget.checked)}
            />
            <span className="text-base-content">{t('updates.includeAutoUpdatingCasks')}</span>
          </label>
          {snoozed.length > 0 && (
            <button className="btn btn-sm btn-ghost" onClick={() => (showSnoozed.value = !showSnoozed.value)}>
              <ClockIcon className="size-4" />{' '}
              {showSnoozed.value ? t('updates.showActive') : t('updates.showSnoozed', { count: snoozed.length })}
            </button>
          )}
          {!showSnoozed.value && visible.length > 0 && (
            <button className="btn btn-sm" disabled={upgradingAll.value} onClick={() => (previewing.value = true)}>
              {t('updates.preview')}
            </button>
          )}
          {!showSnoozed.value && visible.length > 0 && (
            <button className="btn btn-sm btn-primary" disabled={upgradingAll.value} onClick={upgradeAll}>
              {upgradingAll.value ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <ArrowUpCircleIcon className="size-4" />
              )}
              {t('common.upgradeAll')}
            </button>
          )}
        </div>
      </div>

      {error ? (
        <ErrorAlert title={t('updates.errorTitle')} message={error} />
      ) : loading && items.value.length === 0 ? (
        <LoadingRow>{t('updates.checking')}</LoadingRow>
      ) : list.length === 0 ? (
        <EmptyState icon={CheckIcon}>
          {showSnoozed.value ? t('updates.nothingSnoozed') : t('updates.nothingToUpdate')}
        </EmptyState>
      ) : (
        <TableShell
          colgroup={[
            <col />,
            <col className="hidden lg:table-column w-24" />,
            <col className="w-24 lg:w-40" />,
            <col className="w-24 lg:w-28" />,
            <col className="w-36 lg:w-40" />,
          ]}
        >
          <thead>
            <tr>
              <th>{t('updates.colName')}</th>
              <th className="hidden lg:table-cell">{t('updates.colType')}</th>
              <th>{t('updates.colInstalled')}</th>
              <th>{t('updates.colLatest')}</th>
              <th className="text-right">{t('updates.colActions')}</th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={`${p.isCask ? 'c' : 'f'}:${p.name}`} className="hover:bg-base-200">
                <td
                  className="font-medium truncate cursor-pointer"
                  onClick={() => (detail.value = { name: p.name, isCask: p.isCask })}
                >
                  {p.name}
                </td>
                <td className="hidden lg:table-cell">
                  <TypeBadge isCask={p.isCask} />
                </td>
                <td className="font-mono text-xs truncate" title={p.installedVersions.join(', ')}>
                  {p.installedVersions.join(', ')}
                </td>
                <td className="font-mono text-xs text-warning truncate" title={p.currentVersion}>
                  {p.currentVersion}
                </td>
                <td className="text-right">
                  <div className="flex justify-end gap-1">
                    {showSnoozed.value ? (
                      <button
                        className="btn btn-xs btn-ghost"
                        onClick={(e) => {
                          e.stopPropagation()
                          userData.unsnooze(p.name, p.isCask)
                        }}
                      >
                        {t('updates.unsnooze')}
                      </button>
                    ) : p.pinned ? (
                      <span className="badge badge-ghost badge-sm">{t('common.badgePinned')}</span>
                    ) : (
                      <>
                        <div className="dropdown dropdown-end">
                          <div
                            tabIndex={0}
                            role="button"
                            className="btn btn-xs btn-ghost"
                            title={t('updates.snoozeTooltip')}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <ClockIcon className="size-3.5" />
                          </div>
                          <ul
                            tabIndex={0}
                            className="dropdown-content menu menu-sm bg-base-100 rounded-box z-10 w-32 p-1 shadow border border-base-300"
                          >
                            {SNOOZE_OPTIONS.map((o) => (
                              <li key={o.days}>
                                <a
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    userData.snooze(p.name, p.isCask, o.days)
                                  }}
                                >
                                  {t(o.labelKey)}
                                </a>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <button
                          className="btn btn-xs btn-primary"
                          disabled={rowBusy.value === p.name}
                          onClick={(e) => {
                            e.stopPropagation()
                            upgradeOne(p)
                          }}
                        >
                          {rowBusy.value === p.name ? (
                            <span className="loading loading-spinner loading-xs" />
                          ) : (
                            t('common.upgrade')
                          )}
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}

      {previewing.value && (
        <UpgradePreview
          greedy={greedy.value}
          onClose={() => (previewing.value = false)}
          onUpgrade={() => {
            previewing.value = false
            void upgradeAll()
          }}
        />
      )}

      <PackageDetailModal
        target={detail.value}
        onClose={() => (detail.value = null)}
        onChanged={() => {
          if (greedy.value) loadGreedy()
          bump()
        }}
      />
    </div>
  )
}
