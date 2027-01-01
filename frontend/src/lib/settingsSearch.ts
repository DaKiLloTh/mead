import type { TFunction } from 'i18next'
import { guideEntry } from './guide'
import { isSettingsTab, type SettingsTab } from '../context/SettingsSignal'
import { ASSISTANT_NAME } from './assistantName'

/** What search looks through: each setting's guide id and the translation keys of its words. Title first. */
export const SETTINGS_INDEX: readonly (readonly [id: string, ...keys: string[]])[] = [
  ['settings-language', 'languageTitle', 'languageHelp'],
  ['settings-text-size', 'appearanceTitle', 'appearanceHelp', 'sizeLarge', 'sizeSmall'],
  ['settings-menu-bar', 'menuBarTitle', 'menuBarToggle', 'menuBarDescription'],
  ['settings-cooloff', 'coolOffTitle', 'coolOffHelp', 'coolOffDescription'],
  ['settings-vuln-watch', 'vulnWatchTitle', 'vulnWatchToggle', 'vulnWatchHelp'],
  ['settings-github-token', 'githubTokenTitle', 'githubTokenLabel', 'githubTokenShort'],
  ['settings-analytics', 'privacyTitle', 'analyticsToggle'],
  ['settings-discover', 'discoverTitle', 'discoverToggle', 'discoverDescription'],
  ['settings-preview-lookups', 'previewLookupsTitle', 'previewLookupsToggle', 'previewLookupsHelp'],
  ['settings-assistants', 'assistantsTitle', 'assistantsEnabled', 'assistantsHelp'],
  ['settings-chat', 'chatTitle', 'chatEnabled', 'chatAdd', 'chatAgent'],
  ['settings-screen-context', 'screenContextTitle', 'screenContextHelp'],
  ['settings-house-rules', 'houseRulesTitle', 'houseRulesEnabled', 'houseRulesHelp'],
  ['settings-data', 'dataTitle', 'dataHelp', 'exportData', 'importData'],
  ['settings-data-clear', 'clearAllData'],
  [
    'settings-homebrew',
    'homebrewTitle',
    'homebrewKeepOldVersions',
    'homebrewDontQuitApps',
    'homebrewDontQuitNote',
    'homebrewCacheDays',
  ],
  ['settings-casks-dir', 'casksTitle', 'casksDescription'],
  ['settings-mirrors', 'mirrorTitle', 'mirrorPreset', 'mirrorHelp', 'proxyHttps', 'proxyAll'],
]

export interface SettingsMatch {
  id: string
  tab: SettingsTab
  title: string
}

/** Lower case without accents, so "reglages" finds "Réglages". */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()

/**
 * The settings that have every word of the query, those matching by their title first. `present` says whether
 * a setting is on screen at all: some depend on the computer or on another setting.
 */
export function searchSettings(query: string, t: TFunction, present: (id: string) => boolean): SettingsMatch[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const has = (text: string) => words.every((w) => text.includes(w))
  const byTitle: SettingsMatch[] = []
  const byText: SettingsMatch[] = []
  for (const [id, ...keys] of SETTINGS_INDEX) {
    const tab = guideEntry(id)?.tab
    if (!isSettingsTab(tab) || !present(id)) continue
    const texts = keys.map((k) => t(`settings.${k}`, { name: ASSISTANT_NAME }).replace(/<\/?path>/g, ''))
    const tabName = t(`settings.tabs.${tab}`)
    const match = { id, tab, title: texts[0] }
    if (has(fold(texts[0]))) byTitle.push(match)
    else if (has(fold([...texts, tabName].join(' ')))) byText.push(match)
  }
  return [...byTitle, ...byText]
}
