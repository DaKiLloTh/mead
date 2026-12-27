import type { ComponentChildren } from 'preact'
import { useComputed, useSignal, useSignalEffect, untracked } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, type MoveExportSummary, type MovePlan } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { bump } from '../context/RefreshSignal'
import { CheckIcon, DownloadIcon, ImportIcon } from './Icons'
import ErrorAlert from './ErrorAlert'

const SETTING_KEYS: Record<string, string> = {
  includeAutoUpdatingCasks: 'moveMac.settingAutoUpdatingCasks',
  includeLatestCasks: 'moveMac.settingLatestCasks',
  coolOffDays: 'moveMac.settingCoolOff',
  discover: 'moveMac.settingDiscover',
}

const SKIP_KEYS: Record<string, string> = {
  intelOnly: 'moveMac.skipIntelOnly',
  armOnly: 'moveMac.skipArmOnly',
  disabled: 'moveMac.skipDisabled',
  unavailable: 'moveMac.skipUnavailable',
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <li className="flex items-baseline justify-between gap-4 text-sm">
      <span>{label}</span>
      <span className="font-mono text-xs tabular-nums">{value}</span>
    </li>
  )
}

/** One folded list of the preview: a heading with a count, and the names under it. */
function Group({ title, note, children }: { title: string; note?: string; children: ComponentChildren }) {
  return (
    <details className="rounded-box border border-base-300 bg-base-200/40 px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium">{title}</summary>
      {note && <p className="text-xs text-base-content/70 mt-2">{note}</p>}
      <ul className="mt-2 space-y-1 max-h-56 overflow-y-auto pr-1">{children}</ul>
    </details>
  )
}

/**
 * Move to a new Mac: export a bundle (the Brewfile plus mead's own data) on
 * this Mac, and import one on another with a preview and a single approval.
 */
export default function MoveToNewMac() {
  const { t } = useTranslation()
  const { runAction, notify } = useJobs()

  const summary = useSignal<MoveExportSummary | null>(null)
  const includeData = useSignal(true)
  const exporting = useSignal(false)
  const savedPath = useSignal<string | null>(null)
  const exportError = useSignal<string | null>(null)

  const file = useSignal<string | null>(null)
  const plan = useSignal<MovePlan | null>(null)
  const previewing = useSignal(false)
  const importError = useSignal<string | null>(null)
  const mergeData = useSignal(true)
  const applyPins = useSignal(true)
  const startServices = useSignal(true)
  const working = useSignal(false)
  const done = useSignal<string | null>(null)
  const failed = useSignal(false)

  useSignalEffect(() =>
    untracked(() => {
      api
        .moveExportSummary()
        .then((s) => (summary.value = s))
        .catch(() => {})
    })
  )

  async function doExport() {
    exporting.value = true
    savedPath.value = null
    exportError.value = null
    try {
      const path = await api.exportMoveBundle([], includeData.value)
      savedPath.value = path || null
    } catch (e) {
      exportError.value = String(e)
    } finally {
      exporting.value = false
    }
  }

  async function openBundle() {
    importError.value = null
    done.value = null
    let path: string
    try {
      path = await api.pickMoveBundle()
    } catch (e) {
      importError.value = String(e)
      return
    }
    if (!path) return
    file.value = path
    plan.value = null
    previewing.value = true
    try {
      plan.value = await api.previewMoveBundle(path)
    } catch (e) {
      file.value = null
      importError.value = String(e)
    } finally {
      previewing.value = false
    }
  }

  const toInstall = useComputed(() => (plan.value?.install.length ?? 0) + (plan.value?.other.length ?? 0))
  const willMerge = useComputed(() => !!plan.value?.hasData && mergeData.value)
  const hasWork = useComputed(() => toInstall.value > 0 || willMerge.value)

  async function approve() {
    const p = plan.value
    const path = file.value
    if (!p || !path) return
    working.value = true
    done.value = null
    failed.value = false
    try {
      if (willMerge.value) {
        await api.mergeMoveData(path)
        notify('success', t('moveMac.mergedToast'))
      }
      if (toInstall.value > 0) {
        const job = await runAction(() => api.importMoveBundle(path, false))
        if (job.status !== 'success') {
          done.value = t('moveMac.installFailed')
          failed.value = true
          return
        }
        if (p.hasData && (applyPins.value || startServices.value)) {
          await Promise.all(
            (await api.finishMoveBundle(path, applyPins.value, startServices.value)).map((id) =>
              runAction(() => Promise.resolve(id))
            )
          )
        }
      }
      done.value = t('moveMac.done')
      bump()
    } catch (e) {
      importError.value = String(e)
    } finally {
      working.value = false
    }
  }

  const s = summary.value
  const p = plan.value

  return (
    <section className="space-y-6" aria-label={t('moveMac.title')}>
      <div>
        <h2 className="font-semibold">{t('moveMac.title')}</h2>
        <p className="text-sm text-base-content/70">{t('moveMac.intro')}</p>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold">{t('moveMac.exportHeading')}</h3>
        <p className="text-xs text-base-content/60">{t('moveMac.includesHeading')}</p>
        <ul className="space-y-1 max-w-md" aria-label={t('moveMac.includesHeading')}>
          <li className="text-sm">
            <span className="font-medium">{t('moveMac.inBrewfile')}</span>
            <span className="block text-xs text-base-content/70">{t('moveMac.inBrewfileDetail')}</span>
          </li>
          {s && includeData.value && (
            <>
              <Row label={t('moveMac.inFavorites')} value={s.favorites} />
              <Row label={t('moveMac.inTags')} value={s.tagged} />
              <Row label={t('moveMac.inNotes')} value={s.notes} />
              <Row label={t('moveMac.inHeld')} value={s.held} />
              <Row label={t('moveMac.inPins')} value={s.pins} />
              <Row label={t('moveMac.inServices')} value={s.services} />
              <li className="text-sm">
                <span className="font-medium">{t('moveMac.inSettings')}</span>
                <span className="block text-xs text-base-content/70">{t('moveMac.inSettingsDetail')}</span>
              </li>
            </>
          )}
        </ul>
        <p className="text-xs text-base-content/60 max-w-md">{t('moveMac.notIncluded')}</p>
        <label className="label cursor-pointer gap-2 text-sm whitespace-normal flex items-start max-w-md">
          <input
            type="checkbox"
            className="checkbox checkbox-sm mt-0.5"
            checked={includeData.value}
            disabled={exporting.value}
            onChange={(e) => (includeData.value = e.currentTarget.checked)}
          />
          {t('moveMac.includeData')}
        </label>
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={exporting.value}
          onClick={() => void doExport()}
        >
          {exporting.value ? (
            <span className="loading loading-spinner loading-xs" />
          ) : (
            <DownloadIcon className="size-4" />
          )}
          {t('moveMac.exportButton')}
        </button>
        {savedPath.value && (
          <p role="status" className="text-xs text-success">
            {t('moveMac.savedTo', { path: savedPath.value })}
          </p>
        )}
        {exportError.value && <ErrorAlert title={t('moveMac.exportFailed')} message={exportError.value} bee={false} />}
      </div>

      <div className="divider my-1" />

      <div className="space-y-3">
        <h3 className="text-sm font-semibold">{t('moveMac.importHeading')}</h3>
        <p className="text-sm text-base-content/70">{t('moveMac.importIntro')}</p>
        <button
          type="button"
          className="btn btn-sm"
          disabled={previewing.value || working.value}
          onClick={() => void openBundle()}
        >
          {previewing.value ? (
            <span className="loading loading-spinner loading-xs" />
          ) : (
            <ImportIcon className="size-4" />
          )}
          {p ? t('moveMac.openAnother') : t('moveMac.openButton')}
        </button>
        {importError.value && <ErrorAlert title={t('moveMac.importFailed')} message={importError.value} bee={false} />}

        {p && file.value && (
          <div className="space-y-3" role="region" aria-label={t('moveMac.previewLabel')}>
            <p className="text-xs text-base-content/70 font-mono break-all">{file.value}</p>
            <p className="text-sm">
              {t('moveMac.fromLine', {
                arch: p.manifest.arch === 'x86_64' ? t('moveMac.archIntel') : t('moveMac.archArm'),
                date: new Date(p.manifest.createdAt).toLocaleDateString(),
                version: p.manifest.appVersion,
              })}
            </p>
            {p.differentCpu && (
              <div role="note" className="alert alert-info alert-soft text-xs">
                {t('moveMac.differentCpu')}
              </div>
            )}

            <div className="space-y-2">
              <Group title={t('moveMac.sectionInstall', { count: p.install.length })}>
                {p.install.map((i) => (
                  <li key={`${i.cask}:${i.name}`} className="flex items-center gap-2 text-xs">
                    <span className="badge badge-sm badge-ghost">{i.cask ? 'cask' : 'brew'}</span>
                    <span className="font-mono break-all">{i.name}</span>
                  </li>
                ))}
              </Group>
              <Group title={t('moveMac.sectionPresent', { count: p.present.length })}>
                {p.present.map((i) => (
                  <li key={`${i.cask}:${i.name}`} className="flex items-center gap-2 text-xs">
                    <span className="badge badge-sm badge-ghost">{i.cask ? 'cask' : 'brew'}</span>
                    <span className="font-mono break-all">{i.name}</span>
                  </li>
                ))}
              </Group>
              {p.skipped.length > 0 && (
                <Group title={t('moveMac.sectionSkipped', { count: p.skipped.length })}>
                  {p.skipped.map((i) => (
                    <li key={`${i.cask}:${i.name}`} className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="badge badge-sm badge-ghost">{i.cask ? 'cask' : 'brew'}</span>
                      <span className="font-mono break-all">{i.name}</span>
                      <span className="text-base-content/70">
                        {t(SKIP_KEYS[i.reason] ?? 'moveMac.skipUnavailable')}
                      </span>
                    </li>
                  ))}
                </Group>
              )}
              {p.tapsToAdd.length > 0 && (
                <Group title={t('moveMac.sectionTaps', { count: p.tapsToAdd.length })} note={t('moveMac.tapNote')}>
                  {p.tapsToAdd.map((tap) => (
                    <li key={tap} className="font-mono text-xs break-all">
                      {tap}
                    </li>
                  ))}
                </Group>
              )}
              {p.other.length > 0 && (
                <Group title={t('moveMac.sectionOther', { count: p.other.length })} note={t('moveMac.otherNote')}>
                  {p.other.map((line) => (
                    <li key={line} className="font-mono text-xs break-all">
                      {line}
                    </li>
                  ))}
                </Group>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold">{t('moveMac.dataHeading')}</h3>
              {!p.hasData ? (
                <p className="text-xs text-base-content/70">{t('moveMac.noData')}</p>
              ) : (
                <>
                  <ul className="space-y-1 max-w-md" aria-label={t('moveMac.dataHeading')}>
                    <Row label={t('moveMac.mergeFavorites')} value={p.merge.favorites} />
                    <Row label={t('moveMac.mergeTags')} value={p.merge.tags} />
                    <Row label={t('moveMac.mergeNotes')} value={p.merge.notes} />
                    <Row label={t('moveMac.mergeNotesKept')} value={p.merge.notesKept} />
                    <Row label={t('moveMac.mergeHeld')} value={p.merge.held} />
                    <Row label={t('moveMac.mergeSettings')} value={p.merge.settings.length} />
                  </ul>
                  {p.merge.settings.length > 0 && (
                    <p className="text-xs text-base-content/70">
                      {p.merge.settings.map((k) => t(SETTING_KEYS[k] ?? k)).join(', ')}
                    </p>
                  )}
                  <label className="label cursor-pointer gap-2 text-sm whitespace-normal flex items-start max-w-md">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm mt-0.5"
                      checked={mergeData.value}
                      disabled={working.value}
                      onChange={(e) => (mergeData.value = e.currentTarget.checked)}
                    />
                    {t('moveMac.mergeData')}
                  </label>
                  {p.pins.length > 0 && (
                    <label className="label cursor-pointer gap-2 text-sm whitespace-normal flex items-start max-w-md">
                      <input
                        type="checkbox"
                        className="checkbox checkbox-sm"
                        checked={applyPins.value}
                        disabled={working.value}
                        onChange={(e) => (applyPins.value = e.currentTarget.checked)}
                      />
                      <span>
                        {t('moveMac.applyPins', { count: p.pins.length })}
                        <span className="block text-xs text-base-content/70 font-mono">
                          {p.pins.map((x) => x.name).join(', ')}
                        </span>
                      </span>
                    </label>
                  )}
                  {p.services.length > 0 && (
                    <label className="label cursor-pointer gap-2 text-sm whitespace-normal flex items-start max-w-md">
                      <input
                        type="checkbox"
                        className="checkbox checkbox-sm"
                        checked={startServices.value}
                        disabled={working.value}
                        onChange={(e) => (startServices.value = e.currentTarget.checked)}
                      />
                      <span>
                        {t('moveMac.startServices', { count: p.services.length })}
                        <span className="block text-xs text-base-content/70 font-mono">{p.services.join(', ')}</span>
                      </span>
                    </label>
                  )}
                </>
              )}
            </div>

            {!hasWork.value ? (
              <p className="text-sm text-base-content/70">{t('moveMac.nothingToDo')}</p>
            ) : (
              <div className="space-y-1">
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={working.value}
                  onClick={() => void approve()}
                >
                  {working.value ? (
                    <span className="loading loading-spinner loading-xs" />
                  ) : (
                    <CheckIcon className="size-4" />
                  )}
                  {toInstall.value > 0 && willMerge.value
                    ? t('moveMac.approveBoth')
                    : toInstall.value > 0
                      ? t('moveMac.approveInstall')
                      : t('moveMac.approveMerge')}
                </button>
                <p className="text-xs text-base-content/60">{t('moveMac.approveNote')}</p>
              </div>
            )}
            {done.value && (
              <p
                role={failed.value ? 'alert' : 'status'}
                className={`text-sm ${failed.value ? 'text-error' : 'text-success'}`}
              >
                {done.value}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
