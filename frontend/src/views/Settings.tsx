import { untracked, useComputed, useSignal, useSignalEffect } from '@preact/signals'
import { useSignalRef } from '@preact/signals/utils'
import type { ComponentChildren } from 'preact'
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
import HouseRules from '../components/HouseRules'
import PageTitle from '../components/PageTitle'
import SettingCard from '../components/SettingCard'
import SettingsSearch from '../components/SettingsSearch'
import Tabs, { TabPanel } from '../components/Tabs'
import { useScreenReport } from '../context/ScreenContextSignal'
import {
  SETTINGS_TABS,
  setSettingsTab,
  settingsTabSignal,
  settingsTargetSignal,
  type SettingsTab,
} from '../context/SettingsSignal'
import { guideEntry } from '../lib/guide'
import { focusSetting } from '../lib/settingsFocus'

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

  const rootEl = useSignalRef<HTMLDivElement | null>(null)

  useScreenReport('settings', () => [`tab: ${settingsTabSignal.value}`])

  // Search and deep links name a setting: show its tab, then focus its control.
  useSignalEffect(() => {
    const target = settingsTargetSignal.value
    const root = rootEl.value
    if (!target || !root) return
    return untracked(() => {
      const tab = guideEntry(target.id)?.tab as SettingsTab | undefined
      if (!tab) return
      setSettingsTab(tab)
      return focusSetting(root, target.id, () => {
        if (settingsTargetSignal.peek() === target) settingsTargetSignal.value = null
      })
    })
  })

  const present = (id: string) => !!rootEl.peek()?.querySelector(`[data-guide="${id}"]`)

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

  const tab = settingsTabSignal.value
  // Every tab's cards stay mounted, so what is typed survives a change of tab and search knows what there is.
  const panel = (id: SettingsTab, children: ComponentChildren) => (
    <div key={id} data-settings-tab={id} hidden={tab !== id} className="grid gap-4">
      {children}
    </div>
  )

  return (
    <div ref={rootEl} className="p-6 space-y-4">
      <div>
        <PageTitle>{t('settings.title')}</PageTitle>
      </div>
      <SettingsSearch
        present={present}
        onChoose={(id) => (settingsTargetSignal.value = { id, n: (settingsTargetSignal.peek()?.n ?? 0) + 1 })}
      />
      <Tabs
        idBase="settings"
        label={t('settings.title')}
        guide="settings-tabs"
        className="tabs tabs-box tabs-sm w-fit max-w-full"
        value={tab}
        onChange={setSettingsTab}
        items={SETTINGS_TABS.map((id) => ({ id, label: t(`settings.tabs.${id}`), guide: `settings-tab-${id}` }))}
      />
      <TabPanel idBase="settings" value={tab}>
        {panel(
          'general',
          <>
            <SettingCard
              guide="settings-language"
              title={t('settings.languageTitle')}
              help={t('settings.languageHelp')}
            >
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
            </SettingCard>
            <SettingCard
              guide="settings-text-size"
              title={t('settings.appearanceTitle')}
              help={t('settings.appearanceHelp')}
            >
              <div className="join w-fit">
                {SIZES.map((s) => (
                  <button
                    type="button"
                    key={s.key}
                    aria-pressed={textSizeSignal.value === s.key}
                    className={`btn btn-sm join-item ${textSizeSignal.value === s.key ? 'btn-primary' : ''}`}
                    onClick={() => (textSizeSignal.value = s.key)}
                  >
                    {t(s.labelKey)}
                  </button>
                ))}
              </div>
            </SettingCard>
            <MenuBarSetting />
          </>
        )}
        {panel(
          'updates',
          <>
            <CoolOffSetting />
            <VulnWatchSetting />
            <GitHubTokenSetting />
          </>
        )}
        {panel(
          'privacy',
          <>
            <AnalyticsSetting />
            <DiscoverSetting />
            <PreviewLookupsSetting />
            <AssistantsSetting />
          </>
        )}
        {panel(
          'meadow',
          <>
            <ChatSetting />
            <HouseRules />
          </>
        )}
        {panel(
          'data',
          <SettingCard
            guide="settings-data"
            title={t('settings.dataTitle')}
            help={t('settings.dataHelp')}
            info={
              <p className="break-words">
                <Trans
                  i18nKey="settings.dataDescription"
                  values={{ path: dataPath.value }}
                  components={{ path: <span className="font-mono" /> } as any}
                />
              </p>
            }
          >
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
          </SettingCard>
        )}
        {panel(
          'advanced',
          <>
            <HomebrewSettings />
            {capabilities.hasAppBundles && (
              <SettingCard
                guide="settings-casks-dir"
                title={t('settings.casksTitle')}
                help={
                  <Trans
                    i18nKey="settings.casksDescription"
                    components={{ path: <span className="font-mono" /> } as any}
                  />
                }
              >
                <div className="flex gap-2">
                  <input
                    type="text"
                    aria-label={t('settings.casksTitle')}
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
              </SettingCard>
            )}
            <MirrorSettings />
          </>
        )}
      </TabPanel>
    </div>
  )
}
