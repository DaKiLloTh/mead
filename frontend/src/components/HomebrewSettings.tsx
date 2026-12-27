import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { Trans, useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { useCapabilities } from '../context/CapabilitiesSignal'
import ErrorAlert from './ErrorAlert'

type Settings = Awaited<ReturnType<typeof api.brewSettings>>
type Setting = Settings['settings'][number]

const KEEP_OLD_VERSIONS = 'HOMEBREW_NO_INSTALL_CLEANUP'
const CACHE_DAYS = 'HOMEBREW_CLEANUP_MAX_AGE_DAYS'
const DONT_QUIT_APPS = 'HOMEBREW_NO_UPGRADE_QUIT_CASKS'
const DEFAULT_CACHE_DAYS = '120'

// Settings card for Homebrew's own options, saved in the user's brew.env (see
// internal/brew/envfile.go).
export default function HomebrewSettings() {
  const { t } = useTranslation()
  const capabilities = useCapabilities()
  const settings = useSignal<Settings | null>(null)
  const daysDraft = useSignal<string | null>(null)
  const daysInvalid = useSignal(false)
  const busy = useSignal(false)
  const error = useSignal<string | null>(null)

  async function load() {
    try {
      settings.value = await api.brewSettings()
    } catch (e) {
      error.value = String(e)
    }
  }

  useSignalEffect(() => untracked(() => void load()))

  // Reloads whether or not saving worked, so the card shows what's in the file.
  async function change(action: () => Promise<void>) {
    busy.value = true
    error.value = null
    daysInvalid.value = false
    try {
      await action()
    } catch (e) {
      error.value = String(e)
    }
    await load()
    daysDraft.value = null
    busy.value = false
  }

  function saveDays() {
    const days = (daysDraft.value ?? '').trim()
    if (!/^\d+$/.test(days) || Number(days) < 1) {
      daysInvalid.value = true
      return
    }
    void change(() => api.setBrewSetting(CACHE_DAYS, String(Number(days))))
  }

  const find = (name: string) => settings.value?.settings.find((s) => s.name === name)

  // Where a setting comes from: locked by the system, or the user's own.
  const note = (s: Setting) =>
    s.lockedBy ? (
      <p className="text-xs text-base-content/60">{t('settings.homebrewLocked', { path: s.lockedBy })}</p>
    ) : s.inUserFile ? (
      <button
        type="button"
        className="link text-xs text-base-content/60"
        disabled={busy.value}
        onClick={() => change(() => api.resetBrewSetting(s.name))}
      >
        {t('settings.homebrewReset')}
      </button>
    ) : null

  const toggle = (name: string, label: string) => {
    const s = find(name)
    if (!s) return null
    return (
      <div className="flex flex-wrap items-center gap-x-4">
        <label className="label cursor-pointer w-fit gap-3 whitespace-normal">
          <input
            type="checkbox"
            className="toggle toggle-primary toggle-sm"
            checked={s.enabled}
            disabled={busy.value || s.lockedBy !== ''}
            onChange={(e) => {
              const on = e.currentTarget.checked
              void change(() => api.setBrewSetting(name, on ? '1' : ''))
            }}
          />
          <span className="text-sm">{label}</span>
        </label>
        {note(s)}
      </div>
    )
  }

  const days = find(CACHE_DAYS)

  return (
    <div className="card card-border bg-base-200 shadow-card">
      <div data-guide="settings-homebrew" className="card-body">
        <h3 className="card-title text-[15px] font-semibold">Homebrew</h3>
        <p className="text-sm text-base-content/70">
          <Trans
            i18nKey="settings.homebrewDescription"
            values={{ path: settings.value?.path ?? 'brew.env' }}
            components={{ path: <span className="font-mono" /> } as any}
          />
        </p>
        {toggle(KEEP_OLD_VERSIONS, t('settings.homebrewKeepOldVersions'))}
        {capabilities.hasAppBundles && toggle(DONT_QUIT_APPS, t('settings.homebrewDontQuitApps'))}
        {days && (
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="text-sm" htmlFor="homebrew-cache-days">
                {t('settings.homebrewCacheDays')}
              </label>
              <input
                id="homebrew-cache-days"
                type="text"
                inputMode="numeric"
                className={`input input-sm w-20 ${daysInvalid.value ? 'input-error' : ''}`}
                value={daysDraft.value ?? (days.value || DEFAULT_CACHE_DAYS)}
                disabled={busy.value || days.lockedBy !== ''}
                onInput={(e) => (daysDraft.value = e.currentTarget.value)}
                onKeyDown={(e) => e.key === 'Enter' && daysDraft.value !== null && saveDays()}
              />
              {daysDraft.value !== null && (
                <button type="button" className="btn btn-sm btn-primary" disabled={busy.value} onClick={saveDays}>
                  {t('common.save')}
                </button>
              )}
              {note(days)}
            </div>
            {daysInvalid.value && <p className="text-xs text-error">{t('settings.homebrewDaysInvalid')}</p>}
          </div>
        )}
        {error.value && (
          <ErrorAlert title={t('settings.homebrewFailedTitle')} message={error.value} className="text-sm" bee={false} />
        )}
      </div>
    </div>
  )
}
