import { useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { useJobs } from '../context/JobsContext'
import { bump } from '../context/RefreshSignal'
import { api, type BrokenPackage } from '../lib/api'
import ErrorAlert from './ErrorAlert'

/** Finds formulae that can't load a library, and reinstalls them. Part of Repair. */
export default function BrokenPackagesCard({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const broken = useSignal<BrokenPackage[] | null>(null)
  const busy = useSignal(false)
  const error = useSignal<string | null>(null)

  async function check(names: string[] = []) {
    busy.value = true
    error.value = null
    try {
      const found = await api.brokenPackages(names)
      // Checking only the reinstalled ones keeps any others on the list.
      const others = names.length ? (broken.value ?? []).filter((b) => !names.includes(b.name)) : []
      broken.value = [...others, ...found]
    } catch (e) {
      error.value = String(e)
    } finally {
      busy.value = false
    }
  }

  async function reinstall(names: string[]) {
    busy.value = true
    try {
      for (const name of names) await runAction(() => api.reinstall(name, false))
      bump()
    } finally {
      busy.value = false
    }
    await check(names)
  }

  const list = broken.value ?? []
  return (
    <section className="rounded-box border border-base-300 bg-base-200 shadow-card p-4 space-y-3">
      <div>
        <h2 className="font-semibold">{t('maintenance.brokenTitle')}</h2>
        <p className="text-sm text-base-content/70">{t('maintenance.brokenBody')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-sm" disabled={disabled || busy.value} onClick={() => void check()}>
          {busy.value && <span className="loading loading-spinner loading-xs" />} {t('maintenance.brokenCheck')}
        </button>
        {list.length > 1 && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={disabled || busy.value}
            onClick={() => void reinstall(list.map((b) => b.name))}
          >
            {t('maintenance.brokenReinstallAll')}
          </button>
        )}
      </div>
      {error.value && (
        <ErrorAlert title={t('maintenance.brokenError')} message={error.value} className="text-sm" bee={false} />
      )}
      {broken.value && list.length === 0 && (
        <div role="status" className="alert alert-success alert-soft text-sm">
          {t('maintenance.brokenNone')}
        </div>
      )}
      {list.length > 0 && (
        <ul className="divide-y divide-base-300 rounded-box border border-base-300">
          {list.map((b) => (
            <li key={b.name} className="flex items-start gap-3 p-3">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{b.name}</div>
                <div className="text-xs text-base-content/60">{t('maintenance.brokenMissing')}</div>
                {b.missing.map((m) => (
                  <div key={m} className="font-mono text-xs truncate" title={m}>
                    {m}
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-xs"
                disabled={disabled || busy.value}
                onClick={() => void reinstall([b.name])}
              >
                {t('common.reinstall')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
