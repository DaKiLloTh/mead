import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, type BrewfileDiff, type BrewfileInfo } from '../lib/api'
import { useConfirm } from '../context/ConfirmContext'
import { useJobs } from '../context/JobsContext'
import { bump, refreshSignal } from '../context/RefreshSignal'
import { loadBrewfileEntries } from '../context/BrewfileSignal'
import { BrewfileIcon, CheckIcon, DownloadIcon } from './Icons'
import ErrorAlert from './ErrorAlert'

/** The Brewfile mead keeps: where it is, how it differs from this Mac, and what to do about it. */
export default function KeptBrewfile() {
  const { t } = useTranslation()
  const { runAction, notify } = useJobs()
  const confirm = useConfirm()
  const info = useSignal<BrewfileInfo | null>(null)
  const diff = useSignal<BrewfileDiff | null>(null)
  const loading = useSignal(true)
  const error = useSignal<string | null>(null)
  const busy = useSignal(false)

  async function load() {
    loading.value = true
    error.value = null
    try {
      info.value = await api.brewfileInfo()
      diff.value = await api.brewfileDiff()
      await loadBrewfileEntries()
    } catch (e) {
      error.value = String(e)
    } finally {
      loading.value = false
    }
  }

  useSignalEffect(() => {
    void refreshSignal.value
    untracked(() => void load())
  })

  async function change() {
    const path = await api.pickBrewfile()
    if (!path) return
    await api.setBrewfilePath(path)
    await load()
  }

  async function resetToDefault() {
    await api.setBrewfilePath('')
    await load()
  }

  async function edit(action: () => Promise<void>, toast: string) {
    busy.value = true
    try {
      await action()
      notify('success', toast)
      await load()
    } catch (e) {
      notify('error', String(e))
    } finally {
      busy.value = false
    }
  }

  async function addAll() {
    const refs = diff.value?.notInFile ?? []
    busy.value = true
    try {
      for (const r of refs) await api.addToBrewfile(r.name, r.tap, r.isCask)
      await load()
    } catch (e) {
      notify('error', String(e))
    } finally {
      busy.value = false
    }
  }

  async function installMissing() {
    const missing = diff.value?.notInstalled ?? []
    const { ok } = await confirm({
      title: t('keptBrewfile.confirmInstallTitle', { count: missing.length }),
      body: t('keptBrewfile.confirmInstallBody', {
        file: info.value?.path ?? '',
        names: missing.map((e) => e.name).join(', '),
      }),
      confirmLabel: t('keptBrewfile.confirmInstallLabel'),
    })
    if (!ok) return
    busy.value = true
    await runAction(() => api.bundleInstall(false))
    busy.value = false
    bump()
  }

  const d = diff.value
  const synced = d !== null && d.exists && d.notInstalled.length === 0 && d.notInFile.length === 0

  return (
    <section className="space-y-3" aria-label={t('keptBrewfile.title')}>
      <div>
        <h2 className="font-semibold flex items-center gap-2">
          <BrewfileIcon className="size-4" /> {t('keptBrewfile.title')}
        </h2>
        <p className="text-sm text-base-content/70">{t('keptBrewfile.intro')}</p>
      </div>

      {error.value && (
        <ErrorAlert title={t('keptBrewfile.title')} message={error.value} onRetry={() => void load()} bee={false} />
      )}

      {info.value && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-base-content/60">{t('keptBrewfile.file')}</span>
            <span className="font-mono text-xs break-all">{info.value.path}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-xs" onClick={() => void change()}>
              {t('keptBrewfile.change')}
            </button>
            {info.value.custom && (
              <button type="button" className="btn btn-xs btn-ghost" onClick={() => void resetToDefault()}>
                {t('keptBrewfile.useDefault')}
              </button>
            )}
            <button type="button" className="btn btn-xs" disabled={loading.value} onClick={() => void load()}>
              {loading.value && <span className="loading loading-spinner loading-xs" />} {t('keptBrewfile.compare')}
            </button>
            {info.value.vulnsSupported && info.value.exists && (
              <button
                type="button"
                className="btn btn-xs"
                disabled={busy.value}
                title={t('keptBrewfile.vulnsNote')}
                onClick={() => void runAction(() => api.brewfileVulns())}
              >
                {t('keptBrewfile.checkVulns')}
              </button>
            )}
          </div>
          {!info.value.exists && <p className="text-xs text-base-content/60">{t('keptBrewfile.missingNote')}</p>}
        </div>
      )}

      {synced && (
        <div role="status" className="alert alert-success alert-soft text-xs">
          <CheckIcon className="size-4" /> {t('keptBrewfile.matches')}
        </div>
      )}

      {d && d.notInstalled.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs text-base-content/60">{t('keptBrewfile.notInstalledTitle')}</div>
          <ul className="space-y-1 max-h-64 overflow-y-auto pr-1">
            {d.notInstalled.map((e) => (
              <li key={`${e.kind}:${e.name}`} className="flex items-center gap-2 text-sm">
                <span className="badge badge-sm badge-ghost">{e.kind}</span>
                <span className="font-mono text-xs flex-1 break-all">{e.name}</span>
                <button
                  type="button"
                  className="btn btn-xs btn-ghost"
                  disabled={busy.value}
                  onClick={() =>
                    void edit(
                      () => api.removeEntryFromBrewfile(e.kind, e.name),
                      t('keptBrewfile.removedToast', { name: e.name })
                    )
                  }
                >
                  {t('keptBrewfile.removeFromFile')}
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn btn-xs btn-primary"
            disabled={busy.value}
            onClick={() => void installMissing()}
          >
            <DownloadIcon className="size-3.5" /> {t('keptBrewfile.installMissing')}
          </button>
        </div>
      )}

      {d && d.notInFile.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs text-base-content/60">{t('keptBrewfile.notInFileTitle')}</div>
          <ul className="space-y-1 max-h-64 overflow-y-auto pr-1">
            {d.notInFile.map((r) => (
              <li key={`${r.isCask}:${r.name}`} className="flex items-center gap-2 text-sm">
                <span className="badge badge-sm badge-ghost">{r.isCask ? 'cask' : 'brew'}</span>
                <span className="font-mono text-xs flex-1 break-all">{r.name}</span>
                <button
                  type="button"
                  className="btn btn-xs btn-ghost"
                  disabled={busy.value}
                  onClick={() =>
                    void edit(
                      () => api.addToBrewfile(r.name, r.tap, r.isCask),
                      t('keptBrewfile.addedToast', { name: r.name })
                    )
                  }
                >
                  {t('keptBrewfile.addToFile')}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-xs" disabled={busy.value} onClick={() => void addAll()}>
            {t('keptBrewfile.addAll')}
          </button>
        </div>
      )}

      {d && d.other > 0 && (
        <p className="text-xs text-base-content/50">{t('keptBrewfile.otherEntries', { count: d.other })}</p>
      )}
    </section>
  )
}
