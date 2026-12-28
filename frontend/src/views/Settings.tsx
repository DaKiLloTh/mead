import { useComputed, useSignal, useSignalEffect } from '@preact/signals'
import type { ComponentChildren } from 'preact'
import { useId } from 'preact/hooks'
import { Trans, useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { SIZES, textSizeSignal } from '../context/TextSizeSignal'
import { useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import { useCapabilities } from '../context/CapabilitiesSignal'
import { userDataSignal, useUserData } from '../context/UserDataContext'
import { nativeLanguageName, supportedLngs } from '../i18n'
import { DownloadIcon, ImportIcon } from '../components/Icons'
import AnalyticsSetting from '../components/AnalyticsSetting'
import DiscoverSetting from '../components/DiscoverSetting'
import PreviewLookupsSetting from '../components/PreviewLookupsSetting'
import MenuBarSetting from '../components/MenuBarSetting'
import CoolOffSetting from '../components/CoolOffSetting'
import VulnWatchSetting from '../components/VulnWatchSetting'
import AssistantsSetting from '../components/AssistantsSetting'
import ChatSetting from '../components/ChatSetting'
import HomebrewSettings from '../components/HomebrewSettings'
import MirrorSettings from '../components/MirrorSettings'
import GitHubTokenSetting from '../components/GitHubTokenSetting'
import PageTitle from '../components/PageTitle'

// Language names in a language picker are conventionally shown in their own
// endonym (a French speaker sees "Français" whether the UI is currently in
// English or French) rather than translated -- so this map is intentionally
// separate from the i18n resource files. Extend it alongside `resources` in
// i18n/index.ts as new locales are added.
/** A titled group of setting cards. */
function Group({ title, children }: { title: string; children: ComponentChildren }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2
        id={id}
        className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.09em] text-(--text-primary)"
      >
        {title}
        <span aria-hidden="true" className="h-px flex-1 bg-base-300" />
      </h2>
      <div className="grid gap-4">{children}</div>
    </section>
  )
}

export default function Settings() {
  const { t, i18n } = useTranslation()
  const { notify } = useJobs()
  const confirm = useConfirm()
  const userData = useUserData()
  const capabilities = useCapabilities()

  // What the user has typed, if anything; until then the field shows the
  // saved value from user data.
  const appDirDraft = useSignal<string | null>(null)
  const appDir = useComputed(() => appDirDraft.value ?? userDataSignal.value?.settings?.caskAppDir ?? '')
  const appDirSaved = useSignal(false)

  const dataPath = useSignal('')
  const exportingData = useSignal(false)
  const importingData = useSignal(false)

  useSignalEffect(() => {
    api
      .localDataPath()
      .then((p) => (dataPath.value = p))
      .catch(() => {})
  })

  async function saveAppDir() {
    await api.setCaskAppDir(appDir.value.trim())
    userData.refresh()
    appDirSaved.value = true
    setTimeout(() => (appDirSaved.value = false), 2000)
  }

  async function clearAllData() {
    const { ok } = await confirm({
      title: t('settings.confirmClearAllTitle'),
      body: t('settings.confirmClearAllBody'),
      confirmLabel: t('settings.confirmClearAllLabel'),
      danger: true,
    })
    if (!ok) return
    await api.clearAllData()
    userData.refresh()
  }

  async function exportData() {
    exportingData.value = true
    try {
      const path = await api.exportUserDataToFile()
      if (path) notify('success', t('settings.dataExportedToast', { path }))
    } catch (e) {
      notify('error', String(e))
    } finally {
      exportingData.value = false
    }
  }

  async function importData() {
    const path = await api.pickUserDataFile()
    if (!path) return

    const { ok } = await confirm({
      title: t('settings.confirmImportTitle'),
      body: t('settings.confirmImportBody'),
      confirmLabel: t('settings.confirmImportLabel'),
      danger: true,
    })
    if (!ok) return

    importingData.value = true
    try {
      await api.importUserDataFromFile(path)
      userData.refresh()
      notify('success', t('settings.dataImportedToast'))
    } catch (e) {
      notify('error', String(e))
    } finally {
      importingData.value = false
    }
  }

  return (
    <div className="p-6 space-y-8">
      <div>
        <PageTitle>{t('settings.title')}</PageTitle>
        <p className="text-(--text-muted) text-sm">{t('settings.subtitle')}</p>
      </div>

      <Group title={t('settings.groupGeneral')}>
        <div className="card card-border bg-base-200 shadow-card">
          <div data-guide="settings-language" className="card-body">
            <h3 className="card-title text-[15px] font-semibold">{t('settings.languageTitle')}</h3>
            <p className="text-sm text-base-content/70">{t('settings.languageDescription')}</p>
            <select
              aria-label={t('settings.languageTitle')}
              className="select select-sm w-fit"
              value={i18n.resolvedLanguage ?? i18n.language}
              disabled={supportedLngs.length <= 1}
              onChange={(e) => void i18n.changeLanguage(e.currentTarget.value)}
            >
              {supportedLngs.map((lng) => (
                <option key={lng} value={lng}>
                  {nativeLanguageName(lng)}
                </option>
              ))}
            </select>
            {supportedLngs.length <= 1 && (
              <p className="text-xs text-base-content/50 mt-1">{t('settings.languageAutoHint')}</p>
            )}
          </div>
        </div>

        <div className="card card-border bg-base-200 shadow-card">
          <div data-guide="settings-text-size" className="card-body">
            <h3 className="card-title text-[15px] font-semibold">{t('settings.appearanceTitle')}</h3>
            <p className="text-sm text-base-content/70">{t('settings.appearanceDescription')}</p>
            <div className="join w-fit">
              {SIZES.map((s) => (
                <button
                  type="button"
                  key={s.key}
                  className={`btn btn-sm join-item ${textSizeSignal.value === s.key ? 'btn-primary' : ''}`}
                  onClick={() => (textSizeSignal.value = s.key)}
                >
                  {t(s.labelKey)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <MenuBarSetting />
      </Group>

      <Group title={t('settings.groupHomebrew')}>
        {capabilities.hasAppBundles && (
          <div className="card card-border bg-base-200 shadow-card">
            <div data-guide="settings-casks-dir" className="card-body">
              <h3 className="card-title text-[15px] font-semibold">{t('settings.casksTitle')}</h3>
              <p className="text-sm text-base-content/70">
                <Trans
                  i18nKey="settings.casksDescription"
                  components={{ path: <span className="font-mono" /> } as any}
                />
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  className="input input-sm flex-1"
                  placeholder={t('settings.appDirPlaceholder')}
                  value={appDir.value}
                  onInput={(e) => (appDirDraft.value = e.currentTarget.value)}
                />
                <button
                  data-guide="settings-casks-save"
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={saveAppDir}
                >
                  {appDirSaved.value ? t('common.saved') : t('common.save')}
                </button>
              </div>
            </div>
          </div>
        )}

        <HomebrewSettings />
        <MirrorSettings />
        <CoolOffSetting />
      </Group>

      <Group title={t('settings.groupPrivacy')}>
        <AnalyticsSetting />
        <DiscoverSetting />
        <VulnWatchSetting />
        <PreviewLookupsSetting />
        <GitHubTokenSetting />
        <AssistantsSetting />
        <ChatSetting />
      </Group>

      <Group title={t('settings.groupData')}>
        <div className="card card-border bg-base-200 shadow-card">
          <div data-guide="settings-data" className="card-body">
            <h3 className="card-title text-[15px] font-semibold">{t('settings.dataTitle')}</h3>
            <p className="text-sm text-base-content/70">
              <Trans
                i18nKey="settings.dataDescription"
                values={{ path: dataPath.value }}
                components={{ path: <span className="font-mono" /> } as any}
              />
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-sm" onClick={() => api.revealLocalDataFile()}>
                {capabilities.hasFinder ? t('settings.revealInFinder') : t('common.openFolder')}
              </button>
              <button type="button" className="btn btn-sm" disabled={exportingData.value} onClick={exportData}>
                {exportingData.value ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <DownloadIcon className="size-4" />
                )}
                {t('settings.exportData')}
              </button>
              <button type="button" className="btn btn-sm" disabled={importingData.value} onClick={importData}>
                {importingData.value ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <ImportIcon className="size-4" />
                )}
                {t('settings.importData')}
              </button>
              <button
                data-guide="settings-data-clear"
                type="button"
                className="btn btn-sm btn-error"
                onClick={clearAllData}
              >
                {t('settings.clearAllData')}
              </button>
            </div>
          </div>
        </div>
      </Group>
    </div>
  )
}
