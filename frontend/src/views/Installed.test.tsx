// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import type { BrewPackage } from '../lib/api'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts && 'count' in opts ? `${key}:${opts.count}` : opts && 'names' in opts ? `${key}:${opts.names}` : key,
    i18n: { resolvedLanguage: 'en' },
  }),
}))

type Job = { status: string; lines: { text: string }[] }

const m = vi.hoisted(() => ({
  notify: vi.fn(),
  confirm: vi.fn(),
  refresh: vi.fn(),
  bump: vi.fn(),
  // What useInstalledPackages() returns.
  state: { packages: [] as unknown[] | null, loading: false, error: null as string | null },
  favorites: new Set<string>(),
  // The job runAction() resolves to is keyed by the package the last api call named.
  current: '',
  jobs: {} as Record<string, unknown>,
  runAction: vi.fn(),
  showContextMenu: vi.fn(),
  api: {
    leaves: vi.fn(),
    uninstall: vi.fn(),
    uninstallElevated: vi.fn(),
    upgrade: vi.fn(),
    pin: vi.fn(),
    unpin: vi.fn(),
    runningApps: vi.fn(),
    quitApps: vi.fn(),
    openPackageWindow: vi.fn(),
    brewfileEntries: vi.fn(),
    addToBrewfile: vi.fn(),
    removeFromBrewfile: vi.fn(),
  },
}))

vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ runAction: m.runAction, notify: m.notify }) }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../context/UserDataContext', () => ({
  useUserData: () => ({ isFavorite: (name: string) => m.favorites.has(name) }),
}))
vi.mock('../context/RefreshSignal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../context/RefreshSignal')>()),
  bump: m.bump,
}))
vi.mock('../context/InstalledPackagesSignal', () => ({
  installedPackagesSignal: {
    get value() {
      return m.state
    },
  },
  useInstalledPackages: () => ({
    packages: m.state.packages,
    loading: m.state.loading,
    error: m.state.error,
    refresh: m.refresh,
  }),
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../lib/contextMenu', () => ({ showContextMenu: m.showContextMenu }))
vi.mock('../components/PackageIcon', () => ({ default: () => null }))
vi.mock('../components/PackageDetailModal', () => ({
  default: ({ target, onChanged }: { target: { name: string } | null; onClose: () => void; onChanged: () => void }) =>
    target ? (
      <div>
        <span>modal:{target.name}</span>
        <button onClick={onChanged}>modal-changed</button>
      </div>
    ) : null,
}))

import Installed from './Installed'
import { attachedSignal, chatDraftSignal, chatEnabledSignal, resetChatForTests } from '../context/AssistantChatSignal'

const ok: Job = { status: 'success', lines: [] }
const sudoFailure: Job = { status: 'error', lines: [{ text: 'sudo: a terminal is required to read the password' }] }

function pkg(name: string, over: Partial<BrewPackage> = {}): BrewPackage {
  return {
    name,
    fullName: name,
    tap: 'homebrew/core',
    isCask: false,
    desc: '',
    installedVersion: '1.0',
    version: '1.0',
    outdated: false,
    pinned: false,
    linked: true,
    deprecated: false,
    disabled: false,
    autoUpdates: false,
    ...over,
  } as BrewPackage
}

function show(...pkgs: BrewPackage[]) {
  m.state = { packages: pkgs, loading: false, error: null }
}

const renderInstalled = (props: Partial<Parameters<typeof Installed>[0]> = {}) => render(<Installed {...props} />)
const row = (name: string) => screen.getByText(name).closest('tr') as HTMLTableRowElement
const tab = (label: string) => fireEvent.click(screen.getByRole('tab', { name: new RegExp(`^installed\\.${label}`) }))
const names = () =>
  [...document.querySelectorAll('tbody tr td:nth-child(2) .font-medium button')].map((e) => e.textContent)
const check = (name: string) => fireEvent.click(within(row(name)).getAllByRole('checkbox')[0])

beforeEach(() => {
  vi.resetAllMocks()
  m.favorites = new Set()
  m.jobs = {}
  m.current = ''
  m.state = { packages: [], loading: false, error: null }
  m.runAction.mockImplementation(async (fn: () => Promise<string>) => {
    await fn()
    return m.jobs[m.current] ?? ok
  })
  m.confirm.mockResolvedValue({ ok: true, checked: [false] })
  m.api.leaves.mockResolvedValue([])
  m.api.brewfileEntries.mockResolvedValue([])
  m.api.addToBrewfile.mockResolvedValue(undefined)
  m.api.removeFromBrewfile.mockResolvedValue(undefined)
  const named = (suffix = '') =>
    vi.fn(async (name: string) => {
      m.current = name + suffix
      return 'job'
    })
  m.api.runningApps.mockResolvedValue([])
  m.api.quitApps.mockResolvedValue({ asked: [], stillOpen: [] })
  m.api.uninstall.mockImplementation(named())
  m.api.uninstallElevated.mockImplementation(named(':elevated'))
  m.api.upgrade.mockImplementation(named())
  m.api.pin.mockImplementation(named())
  m.api.unpin.mockImplementation(named())
})

afterEach(cleanup)

describe('Installed list', () => {
  const sample = () =>
    show(
      pkg('wget', { desc: 'Internet file retriever' }),
      pkg('iterm2', { isCask: true, fullName: 'homebrew/cask/iterm2', desc: 'Terminal emulator' }),
      pkg('llvm', { outdated: true, installedVersion: '20.1', version: '21.0' }),
      pkg('jq', { pinned: true }),
      pkg('rar', { isCask: true, deprecated: true }),
      pkg('flash', { isCask: true, disabled: true, autoUpdates: true }),
      pkg('ffmpeg', { linked: false })
    )

  it('lists every package with counts in the tabs', () => {
    sample()
    renderInstalled()
    expect(names()).toEqual(['wget', 'iterm2', 'llvm', 'jq', 'rar', 'flash', 'ffmpeg'])
    expect(screen.getByText('installed.subtitleCount:7')).toBeTruthy()
    for (const label of [
      'tabAll:7',
      'tabFormulae:4',
      'tabCasks:3',
      'tabOutdated:1',
      'tabFavorites:0',
      'tabDeprecated:1',
      'tabDisabled:1',
      'tabPinned:1',
    ]) {
      expect(screen.getByRole('tab', { name: `installed.${label}` })).toBeTruthy()
    }
  })

  it('filters by each tab', () => {
    sample()
    m.favorites = new Set(['wget'])
    renderInstalled()
    tab('tabFormulae')
    expect(names()).toEqual(['wget', 'llvm', 'jq', 'ffmpeg'])
    tab('tabCasks')
    expect(names()).toEqual(['iterm2', 'rar', 'flash'])
    tab('tabOutdated')
    expect(names()).toEqual(['llvm'])
    tab('tabFavorites')
    expect(names()).toEqual(['wget'])
    tab('tabDeprecated')
    expect(names()).toEqual(['rar'])
    tab('tabDisabled')
    expect(names()).toEqual(['flash'])
    tab('tabPinned')
    expect(names()).toEqual(['jq'])
    tab('tabAll')
    expect(names()).toHaveLength(7)
  })

  it('puts a notice with the reason and replacement under a deprecated package', () => {
    show(
      pkg('wget'),
      pkg('rar', {
        isCask: true,
        deprecated: true,
        deprecation: {
          disabled: false,
          reason: 'discontinued',
          deprecatedOn: '2025-01-02',
          disableOn: '',
          replacement: 'keka',
          replacementIsCask: true,
        },
      })
    )
    renderInstalled()
    const notice = within(row('rar')).getByTestId('deprecation-notice')
    expect(notice.textContent).toBe('deprecation.noticeDeprecated deprecation.noticeUse')
    expect(within(row('wget')).queryByTestId('deprecation-notice')).toBeNull()
  })

  it('starts on the filter it is given', () => {
    sample()
    renderInstalled({ initialFilter: 'cask' })
    expect(names()).toEqual(['iterm2', 'rar', 'flash'])
  })

  it('searches the name, full name and description, ignoring case', () => {
    sample()
    renderInstalled()
    const box = screen.getByPlaceholderText('installed.filterPlaceholder')
    fireEvent.input(box, { target: { value: 'WGET' } })
    expect(names()).toEqual(['wget'])
    fireEvent.input(box, { target: { value: 'homebrew/cask' } })
    expect(names()).toEqual(['iterm2'])
    fireEvent.input(box, { target: { value: 'terminal' } })
    expect(names()).toEqual(['iterm2'])
    fireEvent.input(box, { target: { value: 'nothing matches this' } })
    expect(screen.getByText('installed.noMatches')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('puts an exact name match first, not buried among the others (the rar case)', () => {
    show(
      pkg('7-zip-rar', { isCask: true, desc: 'unpacks rar files' }),
      pkg('rarcrack'),
      pkg('rar', { isCask: true }),
      pkg('unrar'),
      pkg('zip', { desc: 'not related to r-a-r' })
    )
    renderInstalled()
    fireEvent.input(screen.getByPlaceholderText('installed.filterPlaceholder'), { target: { value: 'rar' } })
    expect(names()).toEqual(['rar', 'rarcrack', '7-zip-rar', 'unrar'])
  })

  it('goes back to the list order when the search is cleared', () => {
    show(pkg('b'), pkg('a'))
    renderInstalled()
    const box = screen.getByPlaceholderText('installed.filterPlaceholder')
    fireEvent.input(box, { target: { value: 'a' } })
    fireEvent.input(box, { target: { value: '' } })
    expect(names()).toEqual(['b', 'a'])
  })

  it('applies the search within the selected tab', () => {
    show(pkg('rar', { isCask: true }), pkg('rarcrack'), pkg('unrar', { isCask: true }))
    renderInstalled({ initialFilter: 'cask' })
    fireEvent.input(screen.getByPlaceholderText('installed.filterPlaceholder'), { target: { value: 'rar' } })
    expect(names()).toEqual(['rar', 'unrar'])
  })

  it('shows status badges (in the Status column and, when that is hidden, under the name) and marks favourites', () => {
    sample()
    m.favorites = new Set(['wget'])
    m.api.leaves.mockResolvedValue(['wget'])
    renderInstalled()
    expect(within(row('llvm')).getAllByText('common.badgeOutdated')[0]).toBeTruthy()
    expect(within(row('jq')).getAllByText('common.badgePinned')[0]).toBeTruthy()
    expect(within(row('ffmpeg')).getAllByText('common.badgeUnlinked')[0]).toBeTruthy()
    expect(within(row('flash')).getAllByText('common.badgeAutoUpdates')[0]).toBeTruthy()
    return waitFor(() => expect(within(row('wget')).getAllByText('installed.badgeLeaf')[0]).toBeTruthy())
  })

  it('shows the installed version, falling back to the current one', () => {
    show(pkg('a', { installedVersion: '1.2', version: '9' }), pkg('b', { installedVersion: '', version: '3.4' }))
    renderInstalled()
    expect(within(row('a')).getByText('1.2')).toBeTruthy()
    expect(within(row('b')).getByText('3.4')).toBeTruthy()
  })

  it('shows a loading row, an error with retry, and reloads on retry', () => {
    m.state = { packages: null, loading: true, error: null }
    const { unmount } = renderInstalled()
    expect(screen.getByText('common.loading')).toBeTruthy()
    unmount()

    m.state = { packages: [], loading: false, error: 'brew failed' }
    renderInstalled()
    expect(screen.getByText('brew failed')).toBeTruthy()
    expect(screen.getByText('installed.subtitleError')).toBeTruthy()
    const leavesBefore = m.api.leaves.mock.calls.length
    fireEvent.click(screen.getByText('common.tryAgain'))
    expect(m.refresh).toHaveBeenCalledTimes(1)
    expect(m.api.leaves).toHaveBeenCalledTimes(leavesBefore + 1)
  })

  it('opens the detail modal from a name and refreshes when it reports a change', async () => {
    sample()
    renderInstalled()
    fireEvent.click(screen.getByText('wget'))
    expect(screen.getByText('modal:wget')).toBeTruthy()
    fireEvent.click(screen.getByText('modal-changed'))
    expect(m.bump).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(m.api.leaves).toHaveBeenCalledTimes(2))
  })
})

describe('Installed row actions', () => {
  it('upgrades an outdated package', async () => {
    show(pkg('llvm', { outdated: true }))
    renderInstalled()
    fireEvent.click(within(row('llvm')).getByTitle('installed.upgradeTooltip'))
    await waitFor(() => expect(m.api.upgrade).toHaveBeenCalledWith('llvm', false))
    await waitFor(() => expect(m.bump).toHaveBeenCalled())
  })

  it('offers no upgrade button for an up-to-date package', () => {
    show(pkg('wget'))
    renderInstalled()
    expect(within(row('wget')).queryByTitle('installed.upgradeTooltip')).toBeNull()
  })

  it('pins and unpins formulae and casks', async () => {
    show(
      pkg('wget'),
      pkg('jq', { pinned: true }),
      pkg('iterm2', { isCask: true }),
      pkg('slack', { isCask: true, autoUpdates: true, pinned: true })
    )
    renderInstalled()
    fireEvent.click(within(row('wget')).getByTitle('installed.pinTooltip'))
    await waitFor(() => expect(m.api.pin).toHaveBeenCalledWith('wget', false))
    fireEvent.click(within(row('jq')).getByTitle('installed.unpinTooltip'))
    await waitFor(() => expect(m.api.unpin).toHaveBeenCalledWith('jq', false))
    fireEvent.click(within(row('iterm2')).getByTitle('installed.pinTooltip'))
    await waitFor(() => expect(m.api.pin).toHaveBeenCalledWith('iterm2', true))
    fireEvent.click(within(row('slack')).getByTitle('installed.unpinTooltip'))
    await waitFor(() => expect(m.api.unpin).toHaveBeenCalledWith('slack', true))
    await waitFor(() => expect(m.refresh).toHaveBeenCalledTimes(4))
  })

  it('warns that a pinned cask that updates itself may still update', () => {
    show(pkg('slack', { isCask: true, autoUpdates: true }))
    renderInstalled()
    expect(within(row('slack')).getByTitle('installed.pinCaskTooltip')).toBeTruthy()
  })

  it('does not uninstall when the confirmation is declined', async () => {
    show(pkg('wget'))
    m.confirm.mockResolvedValue({ ok: false, checked: [] })
    renderInstalled()
    fireEvent.click(within(row('wget')).getByTitle('installed.uninstallTooltip'))
    await waitFor(() => expect(m.confirm).toHaveBeenCalledTimes(1))
    expect(m.api.uninstall).not.toHaveBeenCalled()
  })

  it('offers app data removal for a cask, not for a formula', async () => {
    show(pkg('wget'), pkg('iterm2', { isCask: true }))
    renderInstalled()
    fireEvent.click(within(row('wget')).getByTitle('installed.uninstallTooltip'))
    await waitFor(() => expect(m.confirm).toHaveBeenCalledTimes(1))
    expect(m.confirm.mock.calls[0][0].checkboxes).toEqual([])
    fireEvent.click(within(row('iterm2')).getByTitle('installed.uninstallTooltip'))
    await waitFor(() => expect(m.confirm).toHaveBeenCalledTimes(2))
    expect(m.confirm.mock.calls[1][0].checkboxes).toHaveLength(1)
  })

  it('lists the open app of a cask in the uninstall confirm, and quits it first when asked', async () => {
    const open = { cask: 'iterm2', name: 'iTerm', path: '/Applications/iTerm.app', bundleId: '' }
    show(pkg('iterm2', { isCask: true }))
    m.api.runningApps.mockResolvedValue([open])
    m.confirm.mockResolvedValue({ ok: true, checked: [false], quit: true })
    renderInstalled()
    fireEvent.click(within(row('iterm2')).getByTitle('installed.uninstallTooltip'))
    await waitFor(() => expect(m.api.uninstall).toHaveBeenCalledWith('iterm2', true, false, undefined))
    expect(m.api.runningApps).toHaveBeenCalledWith(['iterm2'])
    expect(m.confirm.mock.calls[0][0].apps).toEqual([open])
    expect(m.api.quitApps).toHaveBeenCalledWith(['iterm2'])
  })

  it('does not quit or uninstall when the confirm with open apps is declined', async () => {
    const open = { cask: 'iterm2', name: 'iTerm', path: '/Applications/iTerm.app', bundleId: '' }
    show(pkg('iterm2', { isCask: true }))
    m.api.runningApps.mockResolvedValue([open])
    m.confirm.mockResolvedValue({ ok: false, checked: [false] })
    renderInstalled()
    fireEvent.click(within(row('iterm2')).getByTitle('installed.uninstallTooltip'))
    await waitFor(() => expect(m.confirm).toHaveBeenCalled())
    expect(m.api.quitApps).not.toHaveBeenCalled()
    expect(m.api.uninstall).not.toHaveBeenCalled()
  })

  it('uninstalls a cask with its app data when asked', async () => {
    show(pkg('iterm2', { isCask: true }))
    m.confirm.mockResolvedValue({ ok: true, checked: [true] })
    renderInstalled()
    fireEvent.click(within(row('iterm2')).getByTitle('installed.uninstallTooltip'))
    await waitFor(() => expect(m.api.uninstall).toHaveBeenCalledWith('iterm2', true, true, undefined))
    await waitFor(() => expect(m.bump).toHaveBeenCalled())
  })

  it('offers an administrator retry when the uninstall needs sudo, and retries on a yes', async () => {
    show(pkg('jdk', { isCask: true }))
    m.jobs = { jdk: sudoFailure }
    renderInstalled()
    fireEvent.click(within(row('jdk')).getByTitle('installed.uninstallTooltip'))
    await waitFor(() => expect(m.api.uninstallElevated).toHaveBeenCalledWith('jdk', true, false, undefined))
    expect(m.confirm).toHaveBeenCalledTimes(2)
    expect(m.confirm.mock.calls[1][0].title).toBe('installed.elevateUninstallTitle')
  })
})

describe('Installed selection and bulk actions', () => {
  it('selects rows and everything at once, and shows the bulk bar', () => {
    show(pkg('a'), pkg('b'))
    renderInstalled()
    expect(screen.queryByText('common.pin')).toBeNull()
    check('a')
    expect(screen.getByText('installed.selectedCount:1')).toBeTruthy()
    check('a')
    expect(screen.queryByText('installed.selectedCount:1')).toBeNull()
    fireEvent.click(document.querySelector('thead input[type=checkbox]') as HTMLInputElement)
    expect(screen.getByText('installed.selectedCount:2')).toBeTruthy()
    fireEvent.click(document.querySelector('thead input[type=checkbox]') as HTMLInputElement)
    expect(screen.queryByText('installed.selectedCount:2')).toBeNull()
  })

  it('upgrades only the outdated ones that are selected', async () => {
    show(pkg('a', { outdated: true }), pkg('b'), pkg('c', { outdated: true, isCask: true }))
    renderInstalled()
    check('a')
    check('b')
    check('c')
    fireEvent.click(screen.getByText('common.upgrade'))
    await waitFor(() => expect(m.api.upgrade).toHaveBeenCalledTimes(2))
    expect(m.api.upgrade).toHaveBeenCalledWith('a', false)
    expect(m.api.upgrade).toHaveBeenCalledWith('c', true)
    await waitFor(() => expect(screen.queryByText(/installed.selectedCount/)).toBeNull())
  })

  it('pins only the selected packages that are not already pinned', async () => {
    show(pkg('a'), pkg('b', { pinned: true }), pkg('c', { isCask: true }))
    renderInstalled()
    check('a')
    check('b')
    check('c')
    fireEvent.click(screen.getByText('common.pin'))
    await waitFor(() => expect(m.api.pin).toHaveBeenCalledTimes(2))
    expect(m.api.pin).toHaveBeenCalledWith('a', false)
    expect(m.api.pin).toHaveBeenCalledWith('c', true)
    await waitFor(() => expect(m.refresh).toHaveBeenCalled())
  })

  it('does not uninstall the selection when the confirmation is declined', async () => {
    show(pkg('a'), pkg('b'))
    m.confirm.mockResolvedValue({ ok: false, checked: [] })
    renderInstalled()
    check('a')
    fireEvent.click(screen.getByText('common.uninstall'))
    await waitFor(() => expect(m.confirm).toHaveBeenCalledTimes(1))
    expect(m.confirm.mock.calls[0][0]).toEqual(expect.objectContaining({ danger: true, body: 'a' }))
    expect(m.api.uninstall).not.toHaveBeenCalled()
  })

  it('uninstalls the whole selection, with app data when a cask is included and asked for', async () => {
    show(pkg('wget'), pkg('iterm2', { isCask: true }))
    m.confirm.mockResolvedValue({ ok: true, checked: [true] })
    renderInstalled()
    check('wget')
    check('iterm2')
    fireEvent.click(screen.getByText('common.uninstall'))
    await waitFor(() => expect(m.api.uninstall).toHaveBeenCalledTimes(2))
    expect(m.confirm.mock.calls[0][0].checkboxes).toHaveLength(1)
    expect(m.api.uninstall).toHaveBeenCalledWith('wget', false, true, undefined)
    expect(m.api.uninstall).toHaveBeenCalledWith('iterm2', true, true, undefined)
    await waitFor(() => expect(m.bump).toHaveBeenCalled())
    expect(screen.queryByText(/installed.selectedCount/)).toBeNull()
    expect(m.confirm).toHaveBeenCalledTimes(1)
  })

  it('offers no app data checkbox when only formulae are selected', async () => {
    show(pkg('wget'))
    renderInstalled()
    check('wget')
    fireEvent.click(screen.getByText('common.uninstall'))
    await waitFor(() => expect(m.confirm).toHaveBeenCalledTimes(1))
    expect(m.confirm.mock.calls[0][0].checkboxes).toEqual([])
  })

  it('asks once for every package that needs sudo, then retries just those', async () => {
    show(pkg('wget'), pkg('jdk-a', { isCask: true }), pkg('jdk-b', { isCask: true }))
    m.jobs = { 'jdk-a': sudoFailure, 'jdk-b': sudoFailure }
    renderInstalled()
    check('wget')
    check('jdk-a')
    check('jdk-b')
    fireEvent.click(screen.getByText('common.uninstall'))
    await waitFor(() => expect(m.api.uninstallElevated).toHaveBeenCalledTimes(2))
    // One confirmation for the bulk uninstall itself, one for the elevated retry of both.
    expect(m.confirm).toHaveBeenCalledTimes(2)
    expect(m.confirm.mock.calls[1][0]).toEqual({
      title: 'installed.elevateUninstallTitle',
      body: 'installed.elevateBulkUninstallBody:jdk-a, jdk-b',
      confirmLabel: 'installed.elevateUninstallConfirmLabel',
    })
    expect(m.api.uninstallElevated).toHaveBeenCalledWith('jdk-a', true, false, undefined)
    expect(m.api.uninstallElevated).toHaveBeenCalledWith('jdk-b', true, false, undefined)
    expect(m.api.uninstallElevated).not.toHaveBeenCalledWith('wget', false, false, undefined)
  })

  it('leaves the sudo failures alone when the retry is declined', async () => {
    show(pkg('jdk', { isCask: true }))
    m.jobs = { jdk: sudoFailure }
    m.confirm.mockResolvedValueOnce({ ok: true, checked: [false] }).mockResolvedValueOnce({ ok: false })
    renderInstalled()
    check('jdk')
    fireEvent.click(screen.getByText('common.uninstall'))
    await waitFor(() => expect(m.confirm).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(m.bump).toHaveBeenCalled())
    expect(m.api.uninstallElevated).not.toHaveBeenCalled()
  })
})

describe('Installed right-click menu', () => {
  type Action = { label: string; run: () => void; disabled: boolean }
  const rightClick = (name: string) => {
    fireEvent.contextMenu(row(name))
    return m.showContextMenu.mock.lastCall![1] as Action[]
  }
  const labels = (name: string) => rightClick(name).map((a) => a.label)

  it("offers what the row's buttons do", () => {
    show(pkg('wget', { outdated: true }), pkg('jq', { pinned: true }), pkg('iterm2', { isCask: true }))
    renderInstalled()
    expect(labels('wget')).toEqual([
      'menu.showDetails',
      'menu.openInNewWindow',
      'common.upgrade',
      'common.pin',
      'keptBrewfile.addToBrewfile',
      'common.uninstall',
    ])
    expect(labels('jq')).toEqual([
      'menu.showDetails',
      'menu.openInNewWindow',
      'common.unpin',
      'keptBrewfile.addToBrewfile',
      'common.uninstall',
    ])
    expect(labels('iterm2')).toEqual([
      'menu.showDetails',
      'menu.openInNewWindow',
      'common.pin',
      'keptBrewfile.addToBrewfile',
      'common.uninstall',
    ])
  })

  it('runs them', async () => {
    show(pkg('wget', { outdated: true }))
    renderInstalled()
    const [details, openWindow, upgrade, pin, brewfile, uninstall] = rightClick('wget')
    details.run()
    expect(await screen.findByText('modal:wget')).toBeTruthy()
    openWindow.run()
    expect(m.api.openPackageWindow).toHaveBeenCalledWith('wget', false)
    upgrade.run()
    await waitFor(() => expect(m.api.upgrade).toHaveBeenCalledWith('wget', false))
    pin.run()
    await waitFor(() => expect(m.api.pin).toHaveBeenCalledWith('wget', false))
    brewfile.run()
    await waitFor(() => expect(m.api.addToBrewfile).toHaveBeenCalledWith('wget', 'homebrew/core', false))
    uninstall.run()
    await waitFor(() => expect(m.api.uninstall).toHaveBeenCalled())
    expect(m.confirm).toHaveBeenCalledOnce()
  })

  it('is off while the package is busy', async () => {
    show(pkg('wget', { outdated: true }))
    m.runAction.mockReturnValue(new Promise(() => {}))
    renderInstalled()
    rightClick('wget')[2].run()
    await waitFor(() =>
      expect(rightClick('wget').map((a) => !!a.disabled)).toEqual([false, false, true, true, false, true])
    )
  })
})

describe('Installed Brewfile button', () => {
  it('adds a package to the Brewfile and says so', async () => {
    show(pkg('wget'))
    renderInstalled()
    fireEvent.click(within(row('wget')).getByLabelText('keptBrewfile.addToBrewfile'))
    await waitFor(() => expect(m.api.addToBrewfile).toHaveBeenCalledWith('wget', 'homebrew/core', false))
    expect(m.notify).toHaveBeenCalledWith('success', 'keptBrewfile.addedToast')
  })

  it('removes one that is already listed', async () => {
    m.api.brewfileEntries.mockResolvedValue([{ kind: 'brew', name: 'wget' }])
    show(pkg('wget'))
    renderInstalled()
    const remove = await within(row('wget')).findByLabelText('keptBrewfile.removeFromBrewfile')
    m.api.brewfileEntries.mockResolvedValue([])
    fireEvent.click(remove)
    await waitFor(() => expect(m.api.removeFromBrewfile).toHaveBeenCalledWith('wget', false))
    expect(m.notify).toHaveBeenCalledWith('success', 'keptBrewfile.removedToast')
  })

  it('reports a write that fails', async () => {
    m.api.addToBrewfile.mockRejectedValue('read-only')
    show(pkg('wget'))
    renderInstalled()
    fireEvent.click(within(row('wget')).getByLabelText('keptBrewfile.addToBrewfile'))
    await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'read-only'))
  })
})

describe('Ask Meadow', () => {
  it('is on outdated rows only, and only while Meadow is on', () => {
    resetChatForTests()
    show(pkg('wget', { outdated: true, installedVersion: '1.0' }), pkg('jq'))
    const off = renderInstalled()
    expect(screen.queryByRole('button', { name: /assistant.askAbout/ })).toBeNull()
    off.unmount()
    chatEnabledSignal.value = true
    renderInstalled()
    const buttons = screen.getAllByRole('button', { name: /assistant.askAbout/ })
    expect(buttons).toHaveLength(1)
    expect(row('wget').contains(buttons[0])).toBe(true)
    fireEvent.click(buttons[0])
    expect(attachedSignal.value?.detail).toBe('outdated formula: wget, installed 1.0')
    expect(chatDraftSignal.value).toBe('assistant.askOutdated')
    resetChatForTests()
  })
})
