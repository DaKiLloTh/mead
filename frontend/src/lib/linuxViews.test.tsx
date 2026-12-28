// @vitest-environment happy-dom
// The parts of otherwise cross-platform views that only make sense on macOS
// must disappear when the backend reports Linux's capabilities.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import type { Capabilities } from './api'
import { fakePackage } from '../../.storybook/mocks/wailsApi'

const m = vi.hoisted(() => ({
  confirm: vi.fn(),
  runAction: vi.fn(),
  getInfo: vi.fn(),
  createSnapshot: vi.fn(),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en-GB', resolvedLanguage: 'en', changeLanguage: vi.fn() },
  }),
  Trans: ({ i18nKey, values }: { i18nKey: string; values?: { path?: string } }) => (
    <span>
      {i18nKey}
      {values?.path ? `:${values.path}` : ''}
    </span>
  ),
}))
vi.mock('../i18n', () => ({ nativeLanguageName: (l: string) => l, supportedLngs: ['en', 'de'] }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ runAction: m.runAction, notify: vi.fn() }) }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../context/UserDataContext', async () => {
  const { signal } = await import('@preact/signals')
  return {
    userDataSignal: signal(null),
    useUserData: () => ({
      isFavorite: () => false,
      tagsFor: () => [],
      noteFor: () => '',
      allTags: [],
      refresh: vi.fn(),
    }),
  }
})
vi.mock('../components/DependencyGraph', () => ({ default: () => null }))
vi.mock('../components/PackageIcon', () => ({ default: () => null }))
vi.mock('../components/MenuBarSetting', () => ({ default: () => null }))
vi.mock('../components/MirrorSettings', () => ({ default: () => null }))
vi.mock('../components/CoolOffSetting', () => ({ default: () => null }))
vi.mock('../components/ChatSetting', () => ({ default: () => null }))
vi.mock('./api', () => ({
  api: {
    getInfo: m.getInfo,
    uses: async () => [],
    formulaCommands: async () => ({ installed: true, commands: [], kegOnly: false, isService: false }),
    createSnapshot: m.createSnapshot,
    uninstall: async () => 'job-1',
    analyticsEnabled: async () => false,
    discoverEnabled: async () => true,
    vulnWatch: async () => ({ on: false, hours: 24, choices: [6, 12, 24, 168] }),
    previewLookupsEnabled: async () => true,
    githubTokenStatus: async () => ({ saved: false, last4: '' }),
    localDataPath: async () => '~/.config/mead/store.json',
    assistantSetup: async () => ({
      path: '/usr/bin/mead',
      command: '/usr/bin/mead --mcp',
      permissions: { enabled: true, tools: {}, shareNotes: true, otherTaps: false },
      readTools: ['search'],
      changeTools: ['install'],
      homebrewServer: [],
    }),
    cacheInfo: async () => null,
    macOutlook: async () => null,
    setupCheck: async () => ({ checks: [], attention: 0, brew: '', prefix: '', user: '', shell: '' }),
    largestInstalledPackages: async () => [],
  },
}))

import { capabilitiesSignal } from '../context/CapabilitiesSignal'
import { defaultCapabilities, initialCapabilitiesState } from '../context/capabilitiesCache'
import PackageDetailModal from '../components/PackageDetailModal'
import Maintenance from '../views/Maintenance'
import Settings from '../views/Settings'

const linux = Object.fromEntries(Object.keys(defaultCapabilities).map((k) => [k, false])) as unknown as Capabilities
const platforms = [
  { os: 'macOS', caps: defaultCapabilities, mac: true },
  { os: 'Linux', caps: linux, mac: false },
]

beforeEach(() => {
  m.confirm.mockReset().mockResolvedValue({ ok: true, checked: [true, true] })
  m.runAction.mockReset().mockResolvedValue({ status: 'success', success: true, lines: [] })
  m.createSnapshot.mockReset().mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  capabilitiesSignal.value = initialCapabilitiesState
})

describe('Settings language picker', () => {
  it('shows the language in use for a regional locale like en-GB', () => {
    const { container } = render(<Settings />)
    expect(container.querySelector('select')?.value).toBe('en')
  })
})

describe.each(platforms)('on $os', ({ caps, mac }) => {
  beforeEach(() => {
    capabilitiesSignal.value = { caps, loading: false, error: null }
  })

  it('Settings shows the real data path, and the install folder only with .app bundles', async () => {
    render(<Settings />)
    await waitFor(() => expect(screen.getByText('settings.dataDescription:~/.config/mead/store.json')).toBeTruthy())
    expect(screen.queryByText('settings.casksTitle') !== null).toBe(mac)
    expect(screen.queryByText(mac ? 'settings.revealInFinder' : 'common.openFolder')).toBeTruthy()
  })

  it('Maintenance shows the leftovers tab only with .app bundles', () => {
    render(<Maintenance />)
    expect(screen.queryByText('maintenance.tabLeftovers') !== null).toBe(mac)
    expect(screen.getByText('maintenance.tabDoctor')).toBeTruthy()
  })

  it('a cask shows the security tab only with Gatekeeper', async () => {
    m.getInfo.mockResolvedValue(fakePackage('thing', true, { installed: true }))
    render(<PackageDetailModal target={{ name: 'thing', isCask: true }} onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('packageDetail.tabDependencyGraph')).toBeTruthy())
    expect(screen.queryByText('packageDetail.tabSecurity') !== null).toBe(mac)
    expect(screen.getByText(mac ? 'packageDetail.revealInFinder' : 'common.openFolder')).toBeTruthy()
  })

  it('uninstalling offers and takes a snapshot only with Time Machine', async () => {
    m.getInfo.mockResolvedValue(fakePackage('jq', false, { installed: true }))
    render(<PackageDetailModal target={{ name: 'jq', isCask: false }} onClose={vi.fn()} />)
    fireEvent.click(await screen.findByText('common.uninstall'))
    await waitFor(() => expect(m.confirm).toHaveBeenCalled())
    const labels = m.confirm.mock.calls[0][0].checkboxes.map((c: { label: string }) => c.label)
    expect(labels.includes('packageDetail.checkboxSnapshot')).toBe(mac)
    await waitFor(() => expect(m.runAction).toHaveBeenCalled())
    expect(m.createSnapshot).toHaveBeenCalledTimes(mac ? 1 : 0)
  })
})
