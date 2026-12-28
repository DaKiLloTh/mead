import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { bump } from '../context/RefreshSignal'
import ErrorAlert from './ErrorAlert'

/** The waits on offer, in days. 0 is off. Matches cooloff.Choices in Go. */
export const COOL_OFF_CHOICES = [0, 1, 3, 7, 14]

// Settings card for holding new versions back for a few days (see
// internal/cooloff). It only changes what mead suggests: nothing is upgraded
// for you.
export default function CoolOffSetting() {
  const { t } = useTranslation()
  const days = useSignal<number | null>(null)
  const error = useSignal<string | null>(null)

  useSignalEffect(() =>
    untracked(() => {
      api
        .coolOffDays()
        .then((d) => (days.value = d))
        .catch((e) => (error.value = String(e)))
    })
  )

  async function choose(value: number) {
    error.value = null
    try {
      await api.setCoolOffDays(value)
      days.value = value
      bump() // what counts as ready has changed
    } catch (e) {
      error.value = String(e)
    }
  }

  return (
    <div className="card card-border bg-base-200 shadow-card">
      <div data-guide="settings-cooloff" className="card-body">
        <h3 className="card-title text-[15px] font-semibold">{t('settings.coolOffTitle')}</h3>
        <p className="text-sm text-base-content/70">{t('settings.coolOffDescription')}</p>
        <label className="flex items-center gap-3 w-fit">
          <span className="text-sm">{t('settings.coolOffLabel')}</span>
          <select
            className="select select-sm w-fit"
            value={days.value ?? 0}
            disabled={days.value === null}
            onChange={(e) => void choose(Number(e.currentTarget.value))}
          >
            {COOL_OFF_CHOICES.map((n) => (
              <option key={n} value={n} selected={n === (days.value ?? 0)}>
                {n === 0 ? t('settings.coolOffOff') : t('settings.coolOffDays', { count: n })}
              </option>
            ))}
          </select>
        </label>
        {error.value && (
          <ErrorAlert title={t('settings.coolOffFailedTitle')} message={error.value} className="text-sm" bee={false} />
        )}
      </div>
    </div>
  )
}
