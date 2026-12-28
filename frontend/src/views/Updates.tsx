import { Fragment } from 'preact'
import { untracked, useComputed, useSignal, useSignalEffect } from '@preact/signals'
import { useScreenReport } from '../context/ScreenContextSignal'
import { useTranslation } from 'react-i18next'
import { api, type Deprecation, type Greedy, OutdatedPackage } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { useUserData } from '../context/UserDataContext'
import { outdatedSignal, useOutdated } from '../context/OutdatedSignal'
import { bump, refreshSignal } from '../context/RefreshSignal'
import ReleaseNotes from '../components/ReleaseNotes'
import PackageDetailModal, { DetailTarget } from '../components/PackageDetailModal'
import UpgradePreview from '../components/UpgradePreview'
import TypeBadge from '../components/TypeBadge'
import TableShell from '../components/TableShell'
import LoadingRow from '../components/LoadingRow'
import EmptyState from '../components/EmptyState'
import { ArrowUpCircleIcon, CheckIcon, ChevronDownIcon, ChevronUpIcon, ClockIcon } from '../components/Icons'
import SnoozeMenu from '../components/SnoozeMenu'
import AskMeadowButton from '../components/AskMeadowButton'
import ErrorAlert from '../components/ErrorAlert'
import PageTitle from '../components/PageTitle'
import { DeprecationNotice } from '../components/DeprecationCard'
import { installedPackagesSignal } from '../context/InstalledPackagesSignal'
import { useRowBusy } from '../lib/useRowBusy'
import { useRunningApps } from '../lib/useRunningApps'

/** How often the rows look again for open apps. */
const OPEN_CHECK_MS = 20_000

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
  // (`--greedy-*` pulls in a superset Homebrew normally excludes), so it
  // isn't served by the shared cache and still runs its own fetch, only
  // while active.
  const outdated = useOutdated()
  const greedyItems = useSignal<OutdatedPackage[]>([])
  const greedyLoading = useSignal(false)
  const greedyError = useSignal<string | null>(null)
  const rowBusy = useRowBusy()
  const running = useRunningApps()
  // The casks whose app is open right now.
  const openCasks = useSignal<Set<string>>(new Set())
  const upgradingAll = useSignal(false)
  const previewing = useSignal(false)
  const showSnoozed = useSignal(false)
  useScreenReport('updates', () => [showSnoozed.value ? 'showing: snoozed updates' : ''])
  // The two switches are saved, so they come back as they were left.
  const autoUpdating = useSignal(false)
  const latest = useSignal(false)
  const switchTouched = useSignal(false)
  const greedy = useComputed<Greedy>(() => ({ autoUpdates: autoUpdating.value, latest: latest.value }))
  const anyGreedy = useComputed(() => autoUpdating.value || latest.value)
  const detail = useSignal<DetailTarget | null>(null)
  // The package whose release notes are open, as 'f:name' or 'c:name'.
  const notesOpen = useSignal<string | null>(null)

  // Which of the outdated packages Homebrew has deprecated or disabled, from the
  // installed list the rest of the app already keeps.
  const deprecations = useComputed(() => {
    const found = new Map<string, Deprecation>()
    for (const p of installedPackagesSignal.value.packages ?? []) {
      if (p.deprecation) found.set(`${p.isCask ? 'c' : 'f'}:${p.name}`, p.deprecation)
    }
    return found
  })

  const items = useComputed(() => (anyGreedy.value ? greedyItems.value : (outdatedSignal.value.items ?? [])))
  const loading = anyGreedy.value ? greedyLoading.value : outdated.loading
  const error = anyGreedy.value ? greedyError.value : outdated.error

  function loadGreedy() {
    greedyLoading.value = true
    greedyError.value = null
    api
      .outdated(greedy.peek())
      .then((v) => (greedyItems.value = v))
      .catch((e) => (greedyError.value = String(e)))
      .finally(() => (greedyLoading.value = false))
  }

  useSignalEffect(() => {
    let open = true
    untracked(() => {
      api
        .includeCasks()
        .then((g) => {
          if (!open || !g || switchTouched.peek()) return
          autoUpdating.value = g.autoUpdates
          latest.value = g.latest
        })
        .catch(() => {})
    })
    return () => (open = false)
  })

  function setSwitch(which: 'autoUpdates' | 'latest', on: boolean) {
    switchTouched.value = true
    if (which === 'autoUpdates') autoUpdating.value = on
    else latest.value = on
    void api.setIncludeCasks({ autoUpdates: autoUpdating.value, latest: latest.value }).catch(() => {})
  }

  // Re-fetches the greedy list when the toggle turns on and on every bump()
  // while it's on.
  useSignalEffect(() => {
    void refreshSignal.value
    void greedy.value
    if (anyGreedy.value) untracked(loadGreedy)
  })

  // snoozedUntil reads the user data signal, so this recomputes when a
  // package is snoozed or unsnoozed.
  const split = useComputed(() => {
    const visible: OutdatedPackage[] = []
    const held: OutdatedPackage[] = []
    const snoozed: OutdatedPackage[] = []
    for (const p of items.value) {
      if (userData.snoozedUntil(p.name, p.isCask)) {
        snoozed.push(p)
      } else if (p.heldDays) {
        held.push(p)
      } else {
        visible.push(p)
      }
    }
    return { visible, held, snoozed }
  })
  // visible is what's ready. Held ones, still waiting out the wait in
  // Settings, are listed after them and left out of Upgrade all.
  const { visible, held, snoozed } = split.value

  // bump() already covers the non-greedy refresh via the shared cache's
  // refresh(); only the greedy-specific fetch needs an explicit call here,
  // to avoid firing two outdated fetches back to back in the common case.
  async function upgradeOne(p: OutdatedPackage) {
    await rowBusy.track(p.name, async () => {
      if (p.isCask && !(await running.beforeUpgrade([p.name], p.name))) return
      await runAction(() => api.upgrade(p.name, p.isCask))
    })
    if (anyGreedy.value) loadGreedy()
    bump()
  }

  async function upgradeAll() {
    upgradingAll.value = true
    if (await running.beforeUpgradeAll(greedy.value)) await runAction(() => api.upgradeAll(greedy.value))
    upgradingAll.value = false
    if (anyGreedy.value) loadGreedy()
    bump()
  }

  // Marks the rows whose app is open, looking again now and then, so a good
  // moment to upgrade shows up without reloading.
  useSignalEffect(() => {
    void refreshSignal.value
    const casks = items.value.filter((p) => p.isCask).map((p) => p.name)
    let live = true
    const look = () => {
      if (casks.length === 0) return void (openCasks.value = new Set())
      void running
        .open(casks)
        .then((apps) => live && (openCasks.value = new Set(apps.map((a) => a.cask))))
        .catch(() => {})
    }
    untracked(look)
    const timer = setInterval(() => untracked(look), OPEN_CHECK_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  })

  const list = showSnoozed.value ? snoozed : [...visible, ...held]

  return (
    <div className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 mb-4">
        <div>
          <PageTitle>{t('updates.title')}</PageTitle>
          <p className="text-base-content/60 text-sm" data-testid="updates-summary">
            {error
              ? t('updates.subtitleError')
              : visible.length === 0
                ? t('updates.subtitleUpToDate')
                : t('updates.subtitleCanUpgrade', { count: visible.length })}
            {!error && held.length > 0 && t('updates.subtitleHeldSuffix', { count: held.length })}
            {!error && snoozed.length > 0 && t('updates.subtitleSnoozedSuffix', { count: snoozed.length })}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <label className="label cursor-pointer gap-2 text-sm">
            <input
              data-guide="updates-auto-casks"
              type="checkbox"
              className="checkbox checkbox-sm"
              checked={autoUpdating.value}
              onChange={(e) => setSwitch('autoUpdates', e.currentTarget.checked)}
            />
            <span className="text-base-content">{t('updates.includeAutoUpdatingCasks')}</span>
          </label>
          <label className="label cursor-pointer gap-2 text-sm">
            <input
              data-guide="updates-latest-casks"
              type="checkbox"
              className="checkbox checkbox-sm"
              checked={latest.value}
              onChange={(e) => setSwitch('latest', e.currentTarget.checked)}
            />
            <span className="text-base-content">{t('updates.includeLatestCasks')}</span>
          </label>
          {snoozed.length > 0 && (
            <button
              data-guide="updates-snoozed"
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => (showSnoozed.value = !showSnoozed.value)}
            >
              <ClockIcon className="size-4" />{' '}
              {showSnoozed.value ? t('updates.showActive') : t('updates.showSnoozed', { count: snoozed.length })}
            </button>
          )}
          {!showSnoozed.value && visible.length > 0 && (
            <button
              data-guide="updates-preview"
              type="button"
              className="btn btn-sm"
              disabled={upgradingAll.value}
              onClick={() => (previewing.value = true)}
            >
              {t('updates.preview')}
            </button>
          )}
          {!showSnoozed.value && visible.length > 0 && (
            <button
              data-guide="updates-upgrade-all"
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
      </div>

      {error ? (
        <ErrorAlert title={t('updates.errorTitle')} message={error} />
      ) : loading && items.value.length === 0 ? (
        <LoadingRow>{t('updates.checking')}</LoadingRow>
      ) : list.length === 0 ? (
        <EmptyState icon={CheckIcon} pose={showSnoozed.value ? 'smirk' : 'smug'}>
          {showSnoozed.value ? t('updates.nothingSnoozed') : t('updates.nothingToUpdate')}
        </EmptyState>
      ) : (
        <TableShell
          colgroup={[
            <col />,
            <col className="hidden @3xl:table-column w-24" />,
            <col className="hidden @xl:table-column w-28 @3xl:w-40" />,
            <col className="w-28 @3xl:w-36" />,
            <col className="w-36 @3xl:w-40" />,
          ]}
        >
          <thead>
            <tr>
              <th>{t('updates.colName')}</th>
              <th className="hidden @3xl:table-cell">{t('updates.colType')}</th>
              <th className="hidden @xl:table-cell">{t('updates.colInstalled')}</th>
              <th>{t('updates.colLatest')}</th>
              <th className="text-right">{t('updates.colActions')}</th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => {
              const rowKey = `${p.isCask ? 'c' : 'f'}:${p.name}`
              const open = notesOpen.value === rowKey
              return (
                <Fragment key={rowKey}>
                  <tr className={open ? 'bg-surface-hi' : ''}>
                    <td
                      className="font-semibold cursor-pointer"
                      onClick={() => (detail.value = { name: p.name, isCask: p.isCask })}
                    >
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="wrap-anywhere min-w-0" title={p.name}>
                          {p.name}
                        </span>
                        {p.securityFix && (
                          <span
                            className="badge badge-error badge-sm font-semibold shrink-0 whitespace-nowrap"
                            title={t('updates.securityFixTooltip')}
                          >
                            {t('updates.securityFix')}
                          </span>
                        )}
                        {p.isCask && openCasks.value.has(p.name) && (
                          <span
                            data-guide="updates-row-open"
                            className="badge badge-success badge-soft badge-sm shrink-0 whitespace-nowrap"
                            title={t('runningApps.openTooltip', { name: p.name })}
                          >
                            <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
                            {t('runningApps.open')}
                          </span>
                        )}
                        {p.heldDays > 0 && (
                          <span
                            className="badge badge-warning badge-sm badge-outline shrink-0 whitespace-nowrap"
                            title={t('updates.heldTooltip')}
                          >
                            {t('updates.heldBadge', { count: p.heldDays })}
                          </span>
                        )}
                      </div>

                      {deprecations.value.get(rowKey) && (
                        <DeprecationNotice deprecation={deprecations.value.get(rowKey) as Deprecation} />
                      )}
                    </td>
                    <td className="hidden @3xl:table-cell">
                      <TypeBadge isCask={p.isCask} />
                    </td>
                    <td
                      className="hidden @xl:table-cell font-mono text-xs truncate"
                      title={p.installedVersions.join(', ')}
                    >
                      {p.installedVersions.join(', ')}
                    </td>
                    <td className="font-mono text-xs font-semibold text-primary truncate" title={p.currentVersion}>
                      {p.currentVersion}
                    </td>
                    <td className="text-right">
                      <div className="flex justify-end gap-1">
                        {!showSnoozed.value && (
                          <button
                            data-guide="updates-row-notes"
                            type="button"
                            className="btn btn-xs btn-ghost btn-square"
                            aria-expanded={open}
                            aria-label={t('releaseNotes.toggle', { name: p.name })}
                            title={t('releaseNotes.toggleTitle')}
                            onClick={(e) => {
                              e.stopPropagation()
                              notesOpen.value = open ? null : rowKey
                            }}
                          >
                            {open ? <ChevronUpIcon className="size-4" /> : <ChevronDownIcon className="size-4" />}
                          </button>
                        )}
                        <AskMeadowButton
                          compact
                          item={{
                            label: t('assistant.attachOutdated', { name: p.name }),
                            detail: `outdated ${p.isCask ? 'cask' : 'formula'}: ${p.name}, installed ${(p.installedVersions ?? []).join(', ') || 'unknown'}, latest ${p.currentVersion}${p.pinned ? ' (pinned)' : ''}`,
                          }}
                          question={t('assistant.askOutdated', {
                            name: p.name,
                            from: (p.installedVersions ?? [])[0] ?? '',
                            to: p.currentVersion,
                          })}
                        />
                        {showSnoozed.value ? (
                          <button
                            type="button"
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
                            <SnoozeMenu
                              guide="updates-row-snooze"
                              onSnooze={(days) => userData.snooze(p.name, p.isCask, days)}
                            />
                            <button
                              data-guide="updates-row-upgrade"
                              type="button"
                              className="btn btn-xs btn-primary"
                              disabled={rowBusy.has(p.name)}
                              onClick={(e) => {
                                e.stopPropagation()
                                upgradeOne(p)
                              }}
                            >
                              {rowBusy.has(p.name) ? (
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
                  {open && (
                    <tr>
                      <td colSpan={5} className="bg-surface-hi whitespace-normal border-t border-base-300">
                        <ReleaseNotes name={p.name} isCask={p.isCask} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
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
          if (anyGreedy.value) loadGreedy()
          bump()
        }}
      />
    </div>
  )
}
