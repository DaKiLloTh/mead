import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { Trans, useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import ErrorAlert from './ErrorAlert'

// Settings card for Homebrew's own analytics, which only matter when the user
// runs brew in a terminal. mead turns them off for its own commands.
export default function AnalyticsSetting() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const enabled = useSignal<boolean | null>(null)
  const busy = useSignal(false)
  const blocked = useSignal(false)
  const error = useSignal<string | null>(null)

  async function load() {
    try {
      enabled.value = await api.analyticsEnabled()
      error.value = null
    } catch (e) {
      error.value = String(e)
    }
  }

  useSignalEffect(() => untracked(() => void load()))

  async function toggle(on: boolean) {
    busy.value = true
    blocked.value = false
    const job = await runAction(() => api.analyticsSetEnabled(on))
    await load()
    // HOMEBREW_NO_ANALYTICS in the user's environment wins over the setting.
    blocked.value = job.status === 'success' && on && enabled.value === false
    busy.value = false
  }

  return (
    <div className="card card-border bg-base-200 shadow-card">
      <div data-guide="settings-analytics" className="card-body">
        <h3 className="card-title text-[15px] font-semibold">{t('settings.privacyTitle')}</h3>
        <p className="text-sm text-base-content/70">
          <Trans i18nKey="settings.privacyDescription" components={{ path: <span className="font-mono" /> } as any} />
        </p>
        {enabled.value === null ? (
          !error.value && (
            <div className="flex items-center gap-2 text-base-content/60 text-sm py-1">
              <span className="loading loading-spinner loading-xs" /> {t('settings.checking')}
            </div>
          )
        ) : (
          <label className="label cursor-pointer w-fit gap-3 whitespace-normal">
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              checked={enabled.value}
              disabled={busy.value}
              onChange={(e) => void toggle(e.currentTarget.checked)}
            />
            <span className="text-sm">{t('settings.analyticsToggle')}</span>
          </label>
        )}
        {blocked.value && <p className="text-xs text-base-content/60">{t('settings.analyticsBlocked')}</p>}
        {error.value && (
          <ErrorAlert title={t('settings.homebrewFailedTitle')} message={error.value} className="text-sm" bee={false} />
        )}
      </div>
    </div>
  )
}
