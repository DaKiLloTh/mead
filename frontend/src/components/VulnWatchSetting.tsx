import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useId } from 'preact/hooks'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import ErrorAlert from './ErrorAlert'
import SettingCard from './SettingCard'

interface Watch {
  on: boolean
  hours: number
  choices: number[]
}

/** How an interval in hours reads. */
function intervalLabel(t: TFunction, hours: number) {
  if (hours === 24) return t('settings.vulnWatchDaily')
  if (hours === 168) return t('settings.vulnWatchWeekly')
  if (hours === 6) return t('settings.vulnWatchSixHours')
  if (hours === 12) return t('settings.vulnWatchTwelveHours')
  return String(hours)
}

// Settings card for the background check for new vulnerabilities (see
// internal/vulnwatch). It only tells the user: nothing is upgraded.
export default function VulnWatchSetting() {
  const { t } = useTranslation()
  const id = useId()
  const watch = useSignal<Watch | null>(null)
  const error = useSignal<string | null>(null)

  useSignalEffect(() =>
    untracked(() => {
      api
        .vulnWatch()
        .then((w) => (watch.value = { on: w.on, hours: w.hours, choices: w.choices ?? [] }))
        .catch((e) => (error.value = String(e)))
    })
  )

  async function save(on: boolean, hours: number) {
    const before = watch.value
    if (!before) return
    error.value = null
    watch.value = { ...before, on, hours }
    try {
      await api.setVulnWatch(on, hours)
    } catch (e) {
      watch.value = before
      error.value = String(e)
    }
  }

  const w = watch.value
  return (
    <SettingCard
      guide="settings-vuln-watch"
      title={t('settings.vulnWatchTitle')}
      help={t('settings.vulnWatchHelp')}
      info={
        <>
          <p>{t('settings.vulnWatchDescription')}</p>
          <p data-testid="vuln-watch-privacy">{t('settings.vulnWatchPrivacy')}</p>
        </>
      }
    >
      <label className="label cursor-pointer w-fit gap-3">
        <input
          type="checkbox"
          className="toggle toggle-primary toggle-sm"
          checked={w?.on ?? false}
          disabled={w === null}
          onChange={(e) => w && void save(e.currentTarget.checked, w.hours)}
        />
        <span className="text-sm">{t('settings.vulnWatchToggle')}</span>
      </label>
      {w?.on && (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={id} className="text-sm">
            {t('settings.vulnWatchEvery')}
          </label>
          <select
            id={id}
            className="select select-sm w-fit"
            value={w.hours}
            onChange={(e) => void save(true, Number(e.currentTarget.value))}
          >
            {w.choices.map((n) => (
              <option key={n} value={n} selected={n === w.hours}>
                {intervalLabel(t, n)}
              </option>
            ))}
          </select>
        </div>
      )}
      {error.value && (
        <ErrorAlert title={t('settings.vulnWatchFailedTitle')} message={error.value} className="text-sm" bee={false} />
      )}
    </SettingCard>
  )
}
