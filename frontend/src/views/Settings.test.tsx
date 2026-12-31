// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { resolvedLanguage: 'en', language: 'en', changeLanguage: vi.fn() },
  }),
  Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey,
}))
const m = vi.hoisted(() => ({
  api: {
    localDataPath: vi.fn(),
    setCaskAppDir: vi.fn(),
    clearAllData: vi.fn(),
    exportUserDataToFile: vi.fn(),
    pickUserDataFile: vi.fn(),
    importUserDataFromFile: vi.fn(),
    revealLocalDataFile: vi.fn(),
  },
  confirm: vi.fn(),
  notify: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ notify: m.notify }) }))
vi.mock('../context/CapabilitiesSignal', () => ({ useCapabilities: () => ({ hasAppBundles: true, hasFinder: true }) }))
vi.mock('../context/UserDataContext', () => ({
  userDataSignal: { value: { settings: { caskAppDir: '/Apps' } } },
  useUserData: () => ({ refresh: m.refresh }),
}))
// The cards have their own tests.
const card = vi.hoisted(() => (guide: string) => ({
  default: () => (
    <div data-guide={guide}>
      <input />
    </div>
  ),
}))
vi.mock('../components/AnalyticsSetting', () => card('settings-analytics'))
vi.mock('../components/DiscoverSetting', () => card('settings-discover'))
vi.mock('../components/PreviewLookupsSetting', () => card('settings-preview-lookups'))
vi.mock('../components/MenuBarSetting', () => card('settings-menu-bar'))
vi.mock('../components/CoolOffSetting', () => card('settings-cooloff'))
vi.mock('../components/VulnWatchSetting', () => card('settings-vuln-watch'))
vi.mock('../components/AssistantsSetting', () => card('settings-assistants'))
vi.mock('../components/ChatSetting', () => card('settings-chat'))
vi.mock('../components/HouseRules', () => card('settings-house-rules'))
vi.mock('../components/HomebrewSettings', () => card('settings-homebrew'))
vi.mock('../components/MirrorSettings', () => card('settings-mirrors'))
vi.mock('../components/GitHubTokenSetting', () => card('settings-github-token'))

import Settings from './Settings'
import { resetSettingsForTests, settingsTabSignal, settingsTargetSignal, showSetting } from '../context/SettingsSignal'
import { screenFiltersSignal } from '../context/ScreenContextSignal'
import { textSizeSignal } from '../context/TextSizeSignal'

beforeEach(() => {
  vi.resetAllMocks()
  resetSettingsForTests()
  m.api.localDataPath.mockResolvedValue('/data/store.json')
  m.api.setCaskAppDir.mockResolvedValue(undefined)
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(cleanup)

const hiddenTab = (r: ReturnType<typeof render>, tab: string) =>
  (r.container.querySelector(`[data-settings-tab="${tab}"]`) as HTMLElement).hidden

it('shows one tab at a time, and keeps what was typed on the others', async () => {
  const r = render(<Settings />)
  expect(hiddenTab(r, 'general')).toBe(false)
  expect(hiddenTab(r, 'data')).toBe(true)
  const dir = r.getByLabelText('settings.casksTitle') as HTMLInputElement
  expect(dir.value).toBe('/Apps')
  fireEvent.input(dir, { target: { value: '/Elsewhere' } })
  fireEvent.click(r.getByRole('tab', { name: 'settings.tabs.data' }))
  await waitFor(() => expect(hiddenTab(r, 'data')).toBe(false))
  expect(hiddenTab(r, 'general')).toBe(true)
  expect(dir.value).toBe('/Elsewhere')
  expect(screenFiltersSignal.value.settings).toEqual(['tab: data'])
})

it('shows the tab of a setting something asked for, and focuses it', async () => {
  const r = render(<Settings />)
  showSetting('settings-mirrors')
  await waitFor(() => expect(settingsTargetSignal.value).toBeNull())
  expect(settingsTabSignal.value).toBe('advanced')
  expect(document.activeElement).toBe(r.container.querySelector('[data-guide="settings-mirrors"] input'))
})

it('does what was asked before it was shown', async () => {
  showSetting('settings-github-token')
  const r = render(<Settings />)
  await waitFor(() => expect(settingsTargetSignal.value).toBeNull())
  expect(document.activeElement).toBe(r.container.querySelector('[data-guide="settings-github-token"] input'))
})

it('goes where search says', async () => {
  const r = render(<Settings />)
  const box = r.getByRole('combobox', { name: 'settings.searchLabel' })
  fireEvent.input(box, { target: { value: 'clearAllData' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  await waitFor(() => expect(document.activeElement).toBe(r.getByText('settings.clearAllData')))
  expect(settingsTabSignal.value).toBe('data')
})

it('changes the text size and saves the app folder', async () => {
  const r = render(<Settings />)
  fireEvent.click(r.getByText('settings.sizeLarge'))
  expect(textSizeSignal.value).toBe('lg')
  fireEvent.input(r.getByLabelText('settings.casksTitle'), { target: { value: ' /Apps2 ' } })
  fireEvent.click(r.getByText('common.save'))
  await waitFor(() => expect(m.api.setCaskAppDir).toHaveBeenCalledWith('/Apps2'))
  expect(await r.findByText('common.saved')).toBeTruthy()
})

it('exports, and imports and clears only when confirmed', async () => {
  m.api.exportUserDataToFile.mockResolvedValue('/out.json')
  m.api.pickUserDataFile.mockResolvedValue('/in.json')
  m.confirm.mockResolvedValue({ ok: false })
  const r = render(<Settings />)
  fireEvent.click(r.getByText('settings.exportData'))
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('success', 'settings.dataExportedToast'))
  fireEvent.click(r.getByText('settings.importData'))
  fireEvent.click(r.getByText('settings.clearAllData'))
  await waitFor(() => expect(m.confirm).toHaveBeenCalledTimes(2))
  expect(m.api.importUserDataFromFile).not.toHaveBeenCalled()
  expect(m.api.clearAllData).not.toHaveBeenCalled()
  m.confirm.mockResolvedValue({ ok: true })
  fireEvent.click(r.getByText('settings.importData'))
  await waitFor(() => expect(m.api.importUserDataFromFile).toHaveBeenCalledWith('/in.json'))
  fireEvent.click(r.getByText('settings.clearAllData'))
  await waitFor(() => expect(m.api.clearAllData).toHaveBeenCalled())
  fireEvent.click(r.getByText('settings.revealInFinder'))
  expect(m.api.revealLocalDataFile).toHaveBeenCalled()
})

it('reports a failed export or import', async () => {
  m.api.exportUserDataToFile.mockRejectedValue('disk full')
  m.api.pickUserDataFile.mockResolvedValue('/in.json')
  m.api.importUserDataFromFile.mockRejectedValue('bad file')
  m.confirm.mockResolvedValue({ ok: true })
  const r = render(<Settings />)
  fireEvent.click(r.getByText('settings.exportData'))
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'disk full'))
  fireEvent.click(r.getByText('settings.importData'))
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'bad file'))
})
