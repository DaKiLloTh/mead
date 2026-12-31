import { signal } from '@preact/signals'
import { Events, Window } from '@wailsio/runtime'
import { thisWindow } from '../lib/thisWindow'
import { requestView } from './NavigationSignal'

// Where Settings is: which tab is showing, and which control something else asked it to show. The ids are
// the guide ids in internal/uimap/uimap.json, which also say what tab each one is on.

export const SETTINGS_TABS = ['general', 'updates', 'privacy', 'meadow', 'data', 'advanced'] as const
export type SettingsTab = (typeof SETTINGS_TABS)[number]

export const isSettingsTab = (s: unknown): s is SettingsTab => (SETTINGS_TABS as readonly unknown[]).includes(s)

const STORAGE_KEY = 'mead.settingsTab'

/** The menu:command another window sends to have the main one show a setting. */
export const SHOW_SETTING_COMMAND = 'setting:'

function readStored(): SettingsTab {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return isSettingsTab(stored) ? stored : 'general'
  } catch {
    return 'general'
  }
}

/** The tab showing, which is also the one Settings opens on next time. */
export const settingsTabSignal = signal<SettingsTab>(readStored())

export function setSettingsTab(tab: SettingsTab) {
  settingsTabSignal.value = tab
  try {
    localStorage.setItem(STORAGE_KEY, tab)
  } catch {
    // The choice still holds until the window closes.
  }
}

/** The control Settings is to show and focus, until it has. `n` makes asking again a new request. */
export const settingsTargetSignal = signal<{ id: string; n: number } | null>(null)

let counter = 0

/** Opens Settings at the control with this guide id, on its tab, with the focus on it. */
export function showSetting(id: string) {
  if (thisWindow.kind !== 'main') {
    // Settings is in the main window.
    void Events.Emit('menu:command', SHOW_SETTING_COMMAND + id)
    void Window.Get('main').Focus()
    return
  }
  settingsTargetSignal.value = { id, n: ++counter }
  requestView('settings')
}

export function resetSettingsForTests() {
  settingsTabSignal.value = 'general'
  settingsTargetSignal.value = null
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // no storage
  }
}
