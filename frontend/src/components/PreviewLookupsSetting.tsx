import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import SettingCard from './SettingCard'

// Settings card for the size lookups behind the install preview (see internal/installpreview).
export default function PreviewLookupsSetting() {
  const { t } = useTranslation()
  const enabled = useSignal<boolean | null>(null)
  const busy = useSignal(false)

  useSignalEffect(() =>
    untracked(() => {
      api
        .previewLookupsEnabled()
        .then((on) => (enabled.value = on))
        .catch(() => (enabled.value = true))
    })
  )

  async function toggle(on: boolean) {
    busy.value = true
    const before = enabled.value
    enabled.value = on
    try {
      await api.setPreviewLookupsEnabled(on)
    } catch {
      enabled.value = before
    } finally {
      busy.value = false
    }
  }

  if (enabled.value === null) return null

  return (
    <SettingCard
      guide="settings-preview-lookups"
      title={t('settings.previewLookupsTitle')}
      help={t('settings.previewLookupsHelp')}
      info={t('settings.previewLookupsDescription')}
    >
      <label className="label cursor-pointer w-fit gap-3">
        <input
          type="checkbox"
          className="toggle toggle-primary toggle-sm"
          checked={enabled.value}
          disabled={busy.value}
          onChange={(e) => void toggle(e.currentTarget.checked)}
        />
        <span className="text-sm">{t('settings.previewLookupsToggle')}</span>
      </label>
    </SettingCard>
  )
}
