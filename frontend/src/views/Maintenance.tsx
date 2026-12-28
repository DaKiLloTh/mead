import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useScreenReport } from '../context/ScreenContextSignal'
import { useTranslation } from 'react-i18next'
import {
  api,
  BundleCleanupItem,
  DoctorWarning,
  BundleEntryType,
  CacheInfo,
  LeftoverItem,
  LeftoverKind,
  PackageSize,
} from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import { useCapabilities } from '../context/CapabilitiesSignal'
import { bump } from '../context/RefreshSignal'
import { orphansIn } from '../lib/orphans'
import { EXPORT_GROUPS, exportSkippedSignal, skippedTypes, toggleExportGroup } from '../context/BrewfileExportSignal'
import {
  AppWindowIcon,
  BeakerIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  DownloadIcon,
  ImportIcon,
  GearIcon,
  RefreshIcon,
  TrashIcon,
  WrenchIcon,
} from '../components/Icons'
import RepairTab from '../components/RepairTab'
import DuplicatesTab from '../components/DuplicatesTab'
import CodeBox from '../components/CodeBox'
import CleanupSuggestions from '../components/CleanupSuggestions'
import KeptBrewfile from '../components/KeptBrewfile'
import MoveToNewMac from '../components/MoveToNewMac'
import Snapshots from '../components/Snapshots'
import { openMoveTabSignal } from '../context/MoveSignal'
import { openRepairTabSignal } from '../context/RepairSignal'
import { openDuplicatesTabSignal } from '../context/DuplicatesSignal'
import TypeBadge from '../components/TypeBadge'
import BundleEntryBadge from '../components/BundleEntryBadge'
import TableShell from '../components/TableShell'
import LoadingRow from '../components/LoadingRow'
import Tabs, { TabPanel } from '../components/Tabs'
import PageTitle from '../components/PageTitle'
import StatusBanner from '../components/StatusBanner'
import DoctorWarnings from '../components/DoctorWarnings'
import CopyDiagnosticsButton from '../components/CopyDiagnosticsButton'
import MacOutlookCard from '../components/MacOutlookCard'
import ArmMoveCard from '../components/ArmMoveCard'
import VersionManagersCard from '../components/VersionManagersCard'
import SetupChecks from '../components/SetupChecks'
import ErrorAlert from '../components/ErrorAlert'

type Tab = 'doctor' | 'repair' | 'duplicates' | 'cleanup' | 'leftovers' | 'brewfile' | 'snapshots' | 'move' | 'config'

const leftoverKindLabelKeys: Record<LeftoverKind, string> = {
  applicationSupport: 'maintenance.kindApplicationSupport',
  caches: 'maintenance.kindCaches',
  preferences: 'maintenance.kindPreferences',
  logs: 'maintenance.kindLogs',
  savedState: 'maintenance.kindSavedState',
}

export default function Maintenance() {
  const { t } = useTranslation()
  const { runAction, notify } = useJobs()
  const confirm = useConfirm()
  const capabilities = useCapabilities()
  const tab = useSignal<Tab>('doctor')
  useScreenReport('maintenance', () => [`tab: ${tab.value}`])

  // The command palette can ask for the Move to a new Mac tab.
  useSignalEffect(() => {
    if (openMoveTabSignal.value) {
      tab.value = 'move'
      openMoveTabSignal.value = false
    }
  })

  // So can the Dashboard's health rows.
  useSignalEffect(() => {
    if (openRepairTabSignal.value) {
      tab.value = 'repair'
      openRepairTabSignal.value = false
    }
    if (openDuplicatesTabSignal.value) {
      tab.value = 'duplicates'
      openDuplicatesTabSignal.value = false
    }
  })

  const doctorOutput = useSignal<DoctorWarning[] | null>(null)
  const doctorError = useSignal<string | null>(null)
  const doctorRunning = useSignal(false)

  const cache = useSignal<CacheInfo | null>(null)
  const largest = useSignal<PackageSize[] | null>(null)
  const largestLoading = useSignal(false)
  const cleanupOutput = useSignal<string[] | null>(null)
  const cleanupRunning = useSignal<'preview' | 'real' | 'autoremove' | 'autoremove-preview' | null>(null)
  const clearingCache = useSignal(false)
  const orphans = useSignal<string[]>([])
  const keeping = useSignal<string | null>(null)

  const leftovers = useSignal<LeftoverItem[] | null>(null)
  const leftoversLoading = useSignal(false)
  const selectedLeftovers = useSignal<Set<string>>(new Set())
  const deletingLeftovers = useSignal(false)

  const config = useSignal<string | null>(null)
  const configLoading = useSignal(false)

  const exporting = useSignal(false)
  const exportedPath = useSignal<string | null>(null)
  const importing = useSignal(false)
  const importUpgrades = useSignal(true)

  const bundlePath = useSignal<string | null>(null)
  const bundleCheckResult = useSignal<string | null>(null)
  const bundleCheckLoading = useSignal(false)
  const bundleListResult = useSignal<string | null>(null)
  const bundleListLoading = useSignal(false)
  const cleanupPreview = useSignal<BundleCleanupItem[] | null>(null)
  const cleanupPreviewLoading = useSignal(false)
  const cleanupRunningReal = useSignal(false)

  useSignalEffect(() =>
    untracked(() => {
      api
        .cacheInfo()
        .then((v) => (cache.value = v))
        .catch(() => {})
      loadLargest()
    })
  )

  async function loadLargest() {
    largestLoading.value = true
    try {
      largest.value = await api.largestInstalledPackages()
    } catch {
      // best-effort report; leave whatever was previously loaded in place
    } finally {
      largestLoading.value = false
    }
  }

  async function runAutoremove(dryRun: boolean) {
    cleanupRunning.value = dryRun ? 'autoremove-preview' : 'autoremove'
    cleanupOutput.value = null
    orphans.value = []
    const job = await runAction(() => api.autoremove(dryRun))
    const lines = job.lines.map((l) => l.text)
    cleanupOutput.value = lines
    if (dryRun) orphans.value = orphansIn(lines)
    cleanupRunning.value = null
  }

  // Keeping a package also saves whatever it depends on, so look again.
  async function keepOrphan(name: string) {
    keeping.value = name
    const job = await runAction(() => api.setKeep(name, true))
    if (job.status === 'success') {
      bump()
      const preview = await runAction(() => api.autoremove(true))
      if (preview.status === 'success') {
        cleanupOutput.value = preview.lines.map((l) => l.text)
        orphans.value = orphansIn(cleanupOutput.value)
      }
    }
    keeping.value = null
  }

  async function doExport() {
    exporting.value = true
    exportedPath.value = null
    try {
      const path = await api.exportBrewfileToFile(skippedTypes(exportSkippedSignal.value))
      exportedPath.value = path || null
    } catch (e) {
      notify('error', String(e))
    } finally {
      exporting.value = false
    }
  }

  async function doImport() {
    importing.value = true
    await runAction(() => api.importBrewfile(importUpgrades.value))
    importing.value = false
  }

  async function pickBundlePath() {
    const path = await api.pickBrewfile()
    if (!path) return
    bundlePath.value = path
    bundleCheckResult.value = null
    bundleListResult.value = null
    cleanupPreview.value = null
  }

  async function doBundleCheck() {
    if (!bundlePath.value) return
    bundleCheckLoading.value = true
    try {
      bundleCheckResult.value = await api.bundleCheck(bundlePath.value)
    } catch (e) {
      bundleCheckResult.value = String(e)
    } finally {
      bundleCheckLoading.value = false
    }
  }

  async function doBundleList() {
    if (!bundlePath.value) return
    bundleListLoading.value = true
    try {
      bundleListResult.value = await api.bundleList(bundlePath.value)
    } catch (e) {
      bundleListResult.value = String(e)
    } finally {
      bundleListLoading.value = false
    }
  }

  async function doCleanupPreview() {
    if (!bundlePath.value) return
    cleanupPreviewLoading.value = true
    try {
      cleanupPreview.value = await api.bundleCleanupPreview(bundlePath.value)
    } finally {
      cleanupPreviewLoading.value = false
    }
  }

  async function doCleanupReal() {
    const path = bundlePath.value
    if (!path || !cleanupPreview.value || cleanupPreview.value.length === 0) return
    const { ok, checked } = await confirm({
      title: t('maintenance.confirmRemoveTitle', { count: cleanupPreview.value.length }),
      body: t('maintenance.confirmRemoveBody', { names: cleanupPreview.value.map((i) => i.name).join(', ') }),
      confirmLabel: t('maintenance.confirmRemoveLabel'),
      danger: true,
      checkboxes: capabilities.hasTimeMachine ? [{ label: t('maintenance.checkboxSnapshot') }] : [],
    })
    if (!ok) return
    if (checked[0]) {
      try {
        await api.createSnapshot()
        notify('success', t('maintenance.localSnapshotCreated'))
      } catch (e) {
        notify('error', String(e))
      }
    }
    cleanupRunningReal.value = true
    await runAction(() => api.bundleCleanup(path))
    cleanupRunningReal.value = false
    cleanupPreview.value = null
  }

  async function runDoctor() {
    doctorRunning.value = true
    doctorOutput.value = null
    doctorError.value = null
    try {
      doctorOutput.value = await api.doctorWarnings()
    } catch (e) {
      doctorError.value = String(e)
    } finally {
      doctorRunning.value = false
    }
  }

  async function fixDoctor(w: DoctorWarning) {
    if (!w.fix) return
    const { ok } = await confirm({
      title: t('doctor.fixConfirmTitle'),
      body: t(w.fix.kind === 'link' ? 'doctor.fixLink' : 'doctor.fixCleanup', { names: w.fix.names?.join(', ') }),
      confirmLabel: t('doctor.fixConfirmLabel'),
    })
    if (!ok) return
    await runAction(() => api.applyDoctorFix(w.fix!.kind, w.fix!.names ?? []))
    bump()
    await runDoctor()
  }

  async function runCleanup(dryRun: boolean) {
    cleanupRunning.value = dryRun ? 'preview' : 'real'
    cleanupOutput.value = null
    orphans.value = []
    const job = await runAction(() => api.cleanup(dryRun))
    cleanupOutput.value = job.lines.map((l) => l.text)
    cleanupRunning.value = null
    api
      .cacheInfo()
      .then((v) => (cache.value = v))
      .catch(() => {})
  }

  async function runClearCache() {
    clearingCache.value = true
    cleanupOutput.value = null
    orphans.value = []
    const job = await runAction(() => api.clearCache())
    cleanupOutput.value = job.lines.map((l) => l.text)
    clearingCache.value = false
    api
      .cacheInfo()
      .then((v) => (cache.value = v))
      .catch(() => {})
  }

  async function loadConfig() {
    configLoading.value = true
    try {
      const c = await api.config()
      config.value = c
    } finally {
      configLoading.value = false
    }
  }

  async function scanLeftovers() {
    leftoversLoading.value = true
    selectedLeftovers.value = new Set()
    try {
      leftovers.value = await api.scanLeftovers()
    } catch (e) {
      notify('error', String(e))
    } finally {
      leftoversLoading.value = false
    }
  }

  function toggleLeftover(path: string) {
    const next = new Set(selectedLeftovers.value)
    if (next.has(path)) {
      next.delete(path)
    } else {
      next.add(path)
    }
    selectedLeftovers.value = next
  }

  function toggleAllLeftovers() {
    if (!leftovers.value) return
    selectedLeftovers.value =
      selectedLeftovers.value.size === leftovers.value.length ? new Set() : new Set(leftovers.value.map((l) => l.path))
  }

  async function deleteSelectedLeftovers() {
    if (!leftovers.value || selectedLeftovers.value.size === 0) return
    const selected = leftovers.value.filter((l) => selectedLeftovers.value.has(l.path))
    const { ok } = await confirm({
      title: t('maintenance.confirmDeleteLeftoversTitle', { count: selected.length }),
      body: t('maintenance.confirmDeleteLeftoversBody', { names: selected.map((l) => l.name).join(', ') }),
      confirmLabel: t('maintenance.confirmDeleteLeftoversLabel'),
      danger: true,
    })
    if (!ok) return

    deletingLeftovers.value = true
    try {
      await api.deleteLeftovers(selected.map((l) => l.path))
      notify('success', t('maintenance.leftoversDeleted', { count: selected.length }))
      await scanLeftovers()
    } catch (e) {
      notify('error', String(e))
    } finally {
      deletingLeftovers.value = false
    }
  }

  return (
    <div className="p-6">
      <PageTitle>{t('maintenance.title')}</PageTitle>
      <p className="text-(--text-muted) text-sm mb-4">{t('maintenance.subtitle')}</p>

      <Tabs
        idBase="maintenance"
        guide="maintenance-tabs"
        value={tab.value}
        onChange={(id) => {
          tab.value = id
          if (id === 'config' && config.value === null) void loadConfig()
        }}
        items={[
          {
            id: 'doctor',
            label: (
              <>
                <WrenchIcon className="size-3.5 mr-1" /> {t('maintenance.tabDoctor')}
              </>
            ),
          },
          {
            id: 'repair',
            label: (
              <>
                <GearIcon className="size-3.5 mr-1" /> {t('maintenance.tabRepair')}
              </>
            ),
          },
          {
            id: 'duplicates',
            label: (
              <>
                <CopyIcon className="size-3.5 mr-1" /> {t('maintenance.tabDuplicates')}
              </>
            ),
          },
          {
            id: 'cleanup',
            label: (
              <>
                <TrashIcon className="size-5 -mx-0.5 mr-0.5" /> {t('maintenance.tabCleanup')}
              </>
            ),
          },
          ...(capabilities.hasAppBundles
            ? [
                {
                  id: 'leftovers' as const,
                  label: (
                    <>
                      <AppWindowIcon className="size-3.5 mr-1" /> {t('maintenance.tabLeftovers')}
                    </>
                  ),
                },
              ]
            : []),
          {
            id: 'brewfile',
            label: (
              <>
                <ImportIcon className="size-3.5 mr-1" /> {t('maintenance.tabBrewfile')}
              </>
            ),
          },
          {
            id: 'snapshots',
            label: (
              <>
                <ClockIcon className="size-3.5 mr-1" /> {t('maintenance.tabSnapshots')}
              </>
            ),
          },
          {
            id: 'move',
            label: (
              <>
                <DownloadIcon className="size-3.5 mr-1" /> {t('moveMac.tabLabel')}
              </>
            ),
          },
          {
            id: 'config',
            label: (
              <>
                <BeakerIcon className="size-3.5 mr-1" /> {t('maintenance.tabConfig')}
              </>
            ),
          },
        ]}
        className="tabs tabs-box tabs-sm w-fit mb-4"
      />

      <TabPanel idBase="maintenance" value={tab.value}>
        {tab.value === 'doctor' && (
          <div className="space-y-4">
            <MacOutlookCard />
            <ArmMoveCard />
            <StatusBanner
              tone={doctorOutput.value === null ? 'idle' : doctorOutput.value.length === 0 ? 'ok' : 'warn'}
              title={
                doctorOutput.value === null
                  ? t('maintenance.doctorIdleTitle')
                  : doctorOutput.value.length === 0
                    ? t('maintenance.doctorAllGood')
                    : t('doctor.warnings', { count: doctorOutput.value.length })
              }
              actions={
                <>
                  <button
                    data-guide="maintenance-doctor"
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={doctorRunning.value}
                    onClick={runDoctor}
                  >
                    {doctorRunning.value ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <WrenchIcon className="size-4" />
                    )}
                    {t('dashboard.runDoctor')}
                  </button>
                  <CopyDiagnosticsButton />
                </>
              }
            >
              {t('maintenance.doctorDescription')}
            </StatusBanner>
            {doctorError.value && (
              <ErrorAlert title={t('doctor.error')} message={doctorError.value} className="text-sm" />
            )}
            {doctorOutput.value && doctorOutput.value.length > 0 && (
              <DoctorWarnings
                warnings={doctorOutput.value}
                busy={doctorRunning.value}
                onFix={(w) => void fixDoctor(w)}
                showCount={false}
              />
            )}
            <SetupChecks />
            <VersionManagersCard />
          </div>
        )}

        {tab.value === 'repair' && <RepairTab />}

        {tab.value === 'duplicates' && <DuplicatesTab />}

        {tab.value === 'cleanup' && (
          <div className="space-y-3">
            <CleanupSuggestions />
            <div className="divider my-1" />
            {cache.value && (
              <div className="stats border border-base-300 bg-base-200 shadow-card">
                <div className="stat py-3">
                  <div className="stat-title text-(--text-muted) opacity-100 text-[11px] font-semibold uppercase tracking-[0.09em]">
                    {t('maintenance.downloadCache')}
                  </div>
                  <div className="stat-value text-3xl">{cache.value.sizeHuman}</div>
                  <div className="stat-desc text-(--text-muted) opacity-100 font-mono truncate max-w-xs">
                    {cache.value.path}
                  </div>
                  <div className="stat-actions">
                    <button
                      data-guide="maintenance-clear-cache"
                      type="button"
                      className="btn btn-xs"
                      disabled={clearingCache.value || cleanupRunning.value !== null}
                      onClick={runClearCache}
                    >
                      {clearingCache.value ? (
                        <span className="loading loading-spinner loading-xs" />
                      ) : (
                        <TrashIcon className="size-3.5" />
                      )}
                      {t('maintenance.clearCacheButton')}
                    </button>
                  </div>
                </div>
              </div>
            )}
            {cache.value && <p className="text-xs text-base-content/50">{t('maintenance.clearCacheDescription')}</p>}

            <p className="text-sm text-base-content/70">{t('maintenance.cleanupDescription')}</p>
            <div className="flex gap-2">
              <button
                data-guide="maintenance-cleanup-preview"
                type="button"
                className="btn btn-sm"
                disabled={cleanupRunning.value !== null || clearingCache.value || keeping.value !== null}
                onClick={() => runCleanup(true)}
              >
                {cleanupRunning.value === 'preview' ? <span className="loading loading-spinner loading-xs" /> : null}
                {t('maintenance.previewDryRun')}
              </button>
              <button
                data-guide="maintenance-cleanup"
                type="button"
                className="btn btn-sm btn-error"
                disabled={cleanupRunning.value !== null || clearingCache.value || keeping.value !== null}
                onClick={() => runCleanup(false)}
              >
                {cleanupRunning.value === 'real' ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <TrashIcon className="size-4" />
                )}
                {t('maintenance.cleanUpNow')}
              </button>
            </div>

            <div className="divider my-1" />

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm text-base-content/70">{t('maintenance.largestDescription')}</p>
                <button type="button" className="btn btn-xs" disabled={largestLoading.value} onClick={loadLargest}>
                  {largestLoading.value ? (
                    <span className="loading loading-spinner loading-xs" />
                  ) : (
                    <RefreshIcon className="size-3.5" />
                  )}
                  {t('common.refresh')}
                </button>
              </div>
              {largest.value && largest.value.length > 0 && (
                <TableShell colgroup={[<col />, <col className="w-24" />, <col className="w-28" />]}>
                  <thead>
                    <tr>
                      <th>{t('maintenance.colName')}</th>
                      <th>{t('maintenance.colType')}</th>
                      <th className="text-right">{t('maintenance.colSize')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {largest.value.map((p) => (
                      <tr key={`${p.isCask ? 'c' : 'f'}:${p.name}`}>
                        <td className="font-medium wrap-anywhere">{p.name}</td>
                        <td>
                          <TypeBadge isCask={p.isCask} />
                        </td>
                        <td className="text-right font-mono text-xs">{p.sizeHuman}</td>
                      </tr>
                    ))}
                  </tbody>
                </TableShell>
              )}
              {largest.value && largest.value.length === 0 && (
                <div className="text-xs text-base-content/50">{t('maintenance.noInstalledPackages')}</div>
              )}
            </div>

            <div className="divider my-1" />

            <p className="text-sm text-base-content/70">{t('maintenance.autoremoveDescription')}</p>
            <div className="flex gap-2">
              <button
                data-guide="maintenance-orphans-preview"
                type="button"
                className="btn btn-sm"
                disabled={cleanupRunning.value !== null || clearingCache.value || keeping.value !== null}
                onClick={() => runAutoremove(true)}
              >
                {cleanupRunning.value === 'autoremove-preview' ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : null}
                {t('maintenance.previewOrphans')}
              </button>
              <button
                data-guide="maintenance-orphans-remove"
                type="button"
                className="btn btn-sm btn-error"
                disabled={cleanupRunning.value !== null || clearingCache.value || keeping.value !== null}
                onClick={() => runAutoremove(false)}
              >
                {cleanupRunning.value === 'autoremove' ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <TrashIcon className="size-4" />
                )}
                {t('maintenance.removeOrphanedDeps')}
              </button>
            </div>
            {orphans.value.length > 0 && (
              <div className="rounded-box border border-base-300 bg-base-200 shadow-card text-sm">
                <div className="px-3 py-2 text-base-content/60">{t('maintenance.orphansTitle')}</div>
                <ul className="max-h-96 overflow-y-auto">
                  {orphans.value.map((name) => (
                    <li key={name} className="flex items-center gap-2 border-t border-base-300 px-3 py-1.5">
                      <span className="flex-1 truncate font-medium">{name}</span>
                      <button
                        type="button"
                        className="btn btn-xs"
                        disabled={keeping.value !== null || cleanupRunning.value !== null}
                        aria-label={t('maintenance.keepNamed', { name })}
                        onClick={() => keepOrphan(name)}
                      >
                        {keeping.value === name && <span className="loading loading-spinner loading-xs" />}
                        {t('maintenance.keep')}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {cleanupOutput.value && orphans.value.length === 0 && (
              <CodeBox label={t('codeBox.cleanupOutput')} className="max-h-96">
                {cleanupOutput.value.join('\n') || t('maintenance.nothingToCleanUp')}
              </CodeBox>
            )}
          </div>
        )}

        {tab.value === 'leftovers' && (
          <div className="space-y-3">
            <p className="text-sm text-base-content/70">{t('maintenance.leftoversDescription')}</p>
            <div className="flex items-center gap-2">
              <button
                data-guide="maintenance-leftovers-scan"
                type="button"
                className="btn btn-sm btn-primary"
                disabled={leftoversLoading.value}
                onClick={scanLeftovers}
              >
                {leftoversLoading.value ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <AppWindowIcon className="size-4" />
                )}
                {t('maintenance.scanLeftovers')}
              </button>
              {leftovers.value && leftovers.value.length > 0 && (
                <button type="button" className="btn btn-xs" onClick={toggleAllLeftovers}>
                  {selectedLeftovers.value.size === leftovers.value.length
                    ? t('maintenance.selectNone')
                    : t('maintenance.selectAll')}
                </button>
              )}
            </div>

            {leftovers.value && leftovers.value.length === 0 && (
              <div role="status" className="alert alert-success alert-soft text-sm">
                {t('maintenance.noLeftoversFound')}
              </div>
            )}

            {leftovers.value && leftovers.value.length > 0 && (
              <div className="space-y-2">
                <TableShell
                  colgroup={[
                    <col className="w-8" />,
                    <col />,
                    <col className="hidden @xl:table-column w-40" />,
                    <col className="w-24" />,
                  ]}
                >
                  <thead>
                    <tr>
                      <th />
                      <th>{t('maintenance.colName')}</th>
                      <th className="hidden @xl:table-cell">{t('maintenance.colLocation')}</th>
                      <th className="text-right">{t('maintenance.colSize')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leftovers.value.map((item) => (
                      <tr key={item.path}>
                        <td>
                          <input
                            type="checkbox"
                            className="checkbox checkbox-sm"
                            checked={selectedLeftovers.value.has(item.path)}
                            onChange={() => toggleLeftover(item.path)}
                          />
                        </td>
                        <td className="min-w-0">
                          <div className="font-medium wrap-anywhere">{item.name}</div>
                          <div className="font-mono text-xs text-base-content/50 truncate" title={item.path}>
                            {item.path}
                          </div>
                        </td>
                        <td className="hidden @xl:table-cell">
                          <span className="badge badge-sm badge-outline">
                            {t(leftoverKindLabelKeys[item.kind as LeftoverKind] ?? item.kind)}
                          </span>
                        </td>
                        <td className="text-right font-mono text-xs">{item.sizeHuman}</td>
                      </tr>
                    ))}
                  </tbody>
                </TableShell>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-base-content/50">
                    {selectedLeftovers.value.size > 0
                      ? t('maintenance.selectedSummary', { count: selectedLeftovers.value.size })
                      : ''}
                  </span>
                  <button
                    data-guide="maintenance-leftovers-delete"
                    type="button"
                    className="btn btn-sm btn-error"
                    disabled={selectedLeftovers.value.size === 0 || deletingLeftovers.value}
                    onClick={deleteSelectedLeftovers}
                  >
                    {deletingLeftovers.value ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <TrashIcon className="size-4" />
                    )}
                    {t('maintenance.removeSelectedButton', { count: selectedLeftovers.value.size })}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {tab.value === 'snapshots' && <Snapshots />}
        {tab.value === 'move' && <MoveToNewMac />}

        {tab.value === 'brewfile' && (
          <div className="space-y-4">
            <KeptBrewfile />
            <div className="divider my-1" />
            <div>
              <p className="text-sm text-base-content/70 mb-2">{t('maintenance.exportDescription')}</p>
              <div className="flex flex-wrap gap-x-5 gap-y-2 mb-3">
                {EXPORT_GROUPS.map((g) => (
                  <label key={g.key} className="label cursor-pointer gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm"
                      checked={!exportSkippedSignal.value.includes(g.key)}
                      disabled={exporting.value}
                      onChange={(e) => toggleExportGroup(g.key, e.currentTarget.checked)}
                    />
                    {t(g.labelKey)}
                  </label>
                ))}
              </div>
              <button
                data-guide="maintenance-brewfile-export"
                type="button"
                className="btn btn-sm btn-primary"
                disabled={exporting.value || exportSkippedSignal.value.length === EXPORT_GROUPS.length}
                onClick={doExport}
              >
                {exporting.value ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <DownloadIcon className="size-4" />
                )}
                {t('maintenance.exportButton')}
              </button>
              {exportedPath.value && (
                <p className="text-xs text-success mt-2">{t('maintenance.savedTo', { path: exportedPath.value })}</p>
              )}
            </div>
            <div className="divider my-1" />
            <div>
              <p className="text-sm text-base-content/70 mb-2">{t('maintenance.importDescription')}</p>
              <label className="label cursor-pointer gap-2 text-sm mb-3 whitespace-normal">
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={importUpgrades.value}
                  disabled={importing.value}
                  onChange={(e) => (importUpgrades.value = e.currentTarget.checked)}
                />
                {t('maintenance.importUpgrades')}
              </label>
              <button
                data-guide="maintenance-brewfile-import"
                type="button"
                className="btn btn-sm flex"
                disabled={importing.value}
                onClick={doImport}
              >
                {importing.value ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <ImportIcon className="size-4" />
                )}
                {t('maintenance.importButton')}
              </button>
            </div>

            <div className="divider my-1" />

            <div>
              <p className="text-sm text-base-content/70 mb-2">{t('maintenance.checkDescription')}</p>
              <div className="flex items-center gap-2 mb-3">
                <button type="button" className="btn btn-sm" onClick={pickBundlePath}>
                  {bundlePath.value ? t('maintenance.changeBrewfile') : t('maintenance.selectBrewfile')}
                </button>
                {bundlePath.value && (
                  <span className="font-mono text-xs text-base-content/60 truncate">{bundlePath.value}</span>
                )}
              </div>

              {bundlePath.value && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn btn-xs"
                      disabled={bundleCheckLoading.value}
                      onClick={doBundleCheck}
                    >
                      {bundleCheckLoading.value && <span className="loading loading-spinner loading-xs" />}{' '}
                      {t('maintenance.check')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs"
                      disabled={bundleListLoading.value}
                      onClick={doBundleList}
                    >
                      {bundleListLoading.value && <span className="loading loading-spinner loading-xs" />}{' '}
                      {t('maintenance.listContents')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs"
                      disabled={cleanupPreviewLoading.value}
                      onClick={doCleanupPreview}
                    >
                      {cleanupPreviewLoading.value && <span className="loading loading-spinner loading-xs" />}{' '}
                      {t('maintenance.previewCleanup')}
                    </button>
                  </div>

                  {bundleCheckResult.value && (
                    <div
                      role="status"
                      className={`alert alert-soft text-xs ${bundleCheckResult.value.includes('satisfied') ? 'alert-success' : 'alert-warning'}`}
                    >
                      {bundleCheckResult.value.includes('satisfied') && <CheckIcon className="size-4" />}
                      <span className="whitespace-pre-wrap">{bundleCheckResult.value}</span>
                    </div>
                  )}

                  {bundleListResult.value && (
                    <CodeBox label={t('codeBox.bundleList')} className="max-h-64">
                      {bundleListResult.value}
                    </CodeBox>
                  )}

                  {cleanupPreview.value && (
                    <div>
                      {cleanupPreview.value.length === 0 ? (
                        <div role="status" className="alert alert-success alert-soft text-xs">
                          {t('maintenance.cleanupNothingToRemove')}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="text-xs text-base-content/60">{t('maintenance.notInBrewfile')}</div>
                          <div className="flex flex-wrap gap-1.5">
                            {cleanupPreview.value.map((item) => (
                              <span key={`${item.type}:${item.name}`} className="inline-flex items-center gap-1">
                                <BundleEntryBadge type={item.type as BundleEntryType} size="xs" />
                                <span className="text-xs font-mono">{item.name}</span>
                              </span>
                            ))}
                          </div>
                          <button
                            data-guide="maintenance-brewfile-cleanup-remove"
                            type="button"
                            className="btn btn-xs btn-error"
                            disabled={cleanupRunningReal.value}
                            onClick={doCleanupReal}
                          >
                            {cleanupRunningReal.value ? (
                              <span className="loading loading-spinner loading-xs" />
                            ) : (
                              <TrashIcon className="size-3.5" />
                            )}
                            {t('maintenance.removePackagesButton', { count: cleanupPreview.value.length })}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {tab.value === 'config' && (
          <div className="space-y-3">
            {configLoading.value && <LoadingRow>{t('common.loading')}</LoadingRow>}
            {config.value && (
              <CodeBox label={t('codeBox.config')} className="max-h-128">
                {config.value}
              </CodeBox>
            )}
          </div>
        )}
      </TabPanel>
    </div>
  )
}
