// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts && 'count' in opts ? `${key}:${opts.count}` : opts && 'path' in opts ? `${key}:${opts.path}` : key,
  }),
}))

const m = vi.hoisted(() => ({
  runAction: vi.fn(),
  notify: vi.fn(),
  confirm: vi.fn(),
  // What the next runAction() resolves to.
  job: { lines: [] as { text: string }[] } as { lines: { text: string }[]; status?: string },
  api: {
    cacheInfo: vi.fn(),
    macOutlook: vi.fn(),
    setupCheck: vi.fn(),
    copyText: vi.fn(),
    largestInstalledPackages: vi.fn(),
    scanLeftovers: vi.fn(),
    deleteLeftovers: vi.fn(),
    doctor: vi.fn(),
    doctorWarnings: vi.fn(),
    diagnostics: vi.fn(),
    applyDoctorFix: vi.fn(),
    cleanup: vi.fn(),
    autoremove: vi.fn(),
    setKeep: vi.fn(),
    clearCache: vi.fn(),
    config: vi.fn(),
    exportBrewfileToFile: vi.fn(),
    importBrewfile: vi.fn(),
    pickBrewfile: vi.fn(),
    bundleCheck: vi.fn(),
    bundleList: vi.fn(),
    bundleCleanupPreview: vi.fn(),
    bundleCleanup: vi.fn(),
    createSnapshot: vi.fn(),
  },
}))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ runAction: m.runAction, notify: m.notify }) }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
const bump = vi.hoisted(() => vi.fn())
vi.mock('../context/RefreshSignal', () => ({ bump }))
vi.mock('../lib/api', () => ({ api: m.api }))

vi.mock('../components/RepairTab', () => ({ default: () => <div>repairs</div> }))
vi.mock('../components/MoveToNewMac', () => ({ default: () => <div>move to a new mac</div> }))
vi.mock('../components/CleanupSuggestions', () => ({ default: () => <div>cleanup suggestions</div> }))
vi.mock('../components/Snapshots', () => ({ default: () => <div>snapshots tab</div> }))
vi.mock('../components/KeptBrewfile', () => ({ default: () => <div>kept brewfile</div> }))

import { setupErrorSignal, setupReportSignal } from '../context/SetupSignal'
import { setupFine, setupTroubled } from '../test/setupFixtures'
import Maintenance from './Maintenance'
import { openMoveTabSignal } from '../context/MoveSignal'
import { openRepairTabSignal } from '../context/RepairSignal'

// A promise the test resolves by hand, so the view stays in its loading state.
function pending<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

const lines = (...texts: string[]) => texts.map((text) => ({ text }))
const button = (text: string) => screen.getByText(text).closest('button') as HTMLButtonElement
const click = (text: string) => fireEvent.click(button(text))
const openTab = (name: string) => fireEvent.click(screen.getByText(`maintenance.tab${name}`, { exact: false }))
const spinners = (root: Element) => root.querySelectorAll('.loading-spinner').length

const leftoverItems = [
  { name: 'Foo', path: '/L/Foo', kind: 'caches', sizeHuman: '2 MB' },
  { name: 'Bar', path: '/L/Bar', kind: 'somethingNew', sizeHuman: '1 MB' },
]

beforeEach(() => {
  vi.resetAllMocks()
  m.job = { lines: [] }
  m.runAction.mockImplementation(async (fn: () => Promise<string>) => {
    await fn()
    return m.job
  })
  m.confirm.mockResolvedValue({ ok: true, checked: [] })
  m.api.cacheInfo.mockResolvedValue({ path: '/cache', sizeHuman: '1 GB' })
  m.api.macOutlook.mockResolvedValue({ relevant: false })
  m.api.setupCheck.mockResolvedValue(setupFine)
  setupReportSignal.value = null
  setupErrorSignal.value = null
  m.api.largestInstalledPackages.mockResolvedValue([])
  m.api.scanLeftovers.mockResolvedValue(leftoverItems)
  m.api.deleteLeftovers.mockResolvedValue(undefined)
  m.api.config.mockResolvedValue('HOMEBREW_PREFIX: /opt/homebrew')
  m.api.createSnapshot.mockResolvedValue('snap')
})

afterEach(cleanup)

it('has a Repair tab', async () => {
  render(<Maintenance />)
  openTab('Repair')
  expect(await screen.findByText('repairs')).toBeTruthy()
})

it('shows the cleanup suggestions at the top of the Cleanup tab', async () => {
  render(<Maintenance />)
  openTab('Cleanup')
  expect(await screen.findByText('cleanup suggestions')).toBeTruthy()
})

describe('Maintenance loading state', () => {
  it('shows a single spinner while the largest packages load', async () => {
    const largest = pending<never[]>()
    m.api.largestInstalledPackages.mockReturnValue(largest.promise)
    const { container } = render(<Maintenance />)
    openTab('Cleanup')
    await waitFor(() => expect(screen.getByText('common.refresh')).toBeTruthy())
    // The Refresh button already shows the loading state and is disabled.
    expect(button('common.refresh').disabled).toBe(true)
    expect(spinners(container)).toBe(1)
    largest.resolve([])
    await waitFor(() => expect(spinners(container)).toBe(0))
  })

  it('shows a single spinner while leftovers are scanned', async () => {
    const scan = pending<never[]>()
    m.api.scanLeftovers.mockReturnValue(scan.promise)
    const { container } = render(<Maintenance />)
    openTab('Leftovers')
    const scanButton = button('maintenance.scanLeftovers')
    fireEvent.click(scanButton)
    await waitFor(() => expect(scanButton.disabled).toBe(true))
    expect(spinners(container)).toBe(1)
    scan.resolve([])
    await waitFor(() => expect(scanButton.disabled).toBe(false))
    expect(spinners(container)).toBe(0)
  })
})

describe('Maintenance doctor tab', () => {
  const link = {
    text: 'Some kegs in your Cellar are not linked.\n\nRun `brew link` on these:\n  jq',
    check: 'check_for_unlinked_but_not_keg_only',
    fix: { kind: 'link', names: ['jq'] },
  }
  const path = { text: 'Homebrew\'s "bin" was not found in your PATH.', check: 'check_user_path_2' }

  it('runs brew doctor and shows each warning as a card', async () => {
    m.api.doctorWarnings.mockResolvedValue([link, path])
    render(<Maintenance />)
    click('dashboard.runDoctor')
    await waitFor(() => expect(screen.getByText(/Some kegs in your Cellar/)).toBeTruthy())
    expect(screen.getByText(/was not found in your PATH/)).toBeTruthy()
    expect(screen.getAllByText('doctor.fix')).toHaveLength(1)
  })

  it('has a Copy diagnostics button next to Run Doctor, which asks for no job', async () => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    }
    m.api.diagnostics.mockResolvedValue({ text: 'the report', issueUrl: 'u' })
    render(<Maintenance />)
    click('diagnostics.button')
    expect((await screen.findByTestId('diagnostics-text')).textContent).toBe('the report')
    expect(m.api.diagnostics).toHaveBeenCalledExactlyOnceWith('')
  })

  it('says all is well when doctor has no warnings', async () => {
    m.api.doctorWarnings.mockResolvedValue([])
    render(<Maintenance />)
    click('dashboard.runDoctor')
    await waitFor(() => expect(screen.getByText('maintenance.doctorAllGood')).toBeTruthy())
  })

  it('shows an error when doctor cannot run', async () => {
    m.api.doctorWarnings.mockRejectedValue('no brew')
    render(<Maintenance />)
    click('dashboard.runDoctor')
    await waitFor(() => expect(screen.getByText('doctor.error')).toBeTruthy())
  })

  it('runs the fix after confirming, then checks again', async () => {
    m.api.doctorWarnings.mockResolvedValueOnce([link]).mockResolvedValueOnce([])
    render(<Maintenance />)
    click('dashboard.runDoctor')
    await waitFor(() => click('doctor.fix'))
    await waitFor(() => expect(m.api.applyDoctorFix).toHaveBeenCalledWith('link', ['jq']))
    expect(m.confirm).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.getByText('maintenance.doctorAllGood')).toBeTruthy())
  })

  it('does nothing when the fix is not confirmed', async () => {
    m.confirm.mockResolvedValue({ ok: false, checked: [] })
    m.api.doctorWarnings.mockResolvedValue([link])
    render(<Maintenance />)
    click('dashboard.runDoctor')
    await waitFor(() => click('doctor.fix'))
    await waitFor(() => expect(m.confirm).toHaveBeenCalled())
    expect(m.api.applyDoctorFix).not.toHaveBeenCalled()
  })
})

describe('Maintenance doctor tab setup checks', () => {
  it('shows the setup checks below the doctor, all fine', async () => {
    render(<Maintenance />)
    expect(await screen.findByText('setup.allFine')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'setup.title' })).toBeTruthy()
    expect(m.api.setupCheck).toHaveBeenCalledTimes(1)
  })

  it('shows what needs a look as cards with a command to copy', async () => {
    m.api.setupCheck.mockResolvedValue(setupTroubled)
    render(<Maintenance />)
    expect(await screen.findByText('setup.checks.shell.title')).toBeTruthy()
    expect(screen.getByText('setup.checks.shadow.title')).toBeTruthy()
    expect(screen.getByText('eval "$(/Users/sam/homebrew/bin/brew shellenv)"')).toBeTruthy()
  })

  it('checks again on request', async () => {
    render(<Maintenance />)
    await screen.findByText('setup.allFine')
    m.api.setupCheck.mockResolvedValue(setupTroubled)
    click('setup.checkAgain')
    expect(await screen.findByText('setup.checks.shell.title')).toBeTruthy()
    expect(m.api.setupCheck).toHaveBeenCalledTimes(2)
  })
})

describe('Maintenance cleanup tab', () => {
  it('shows the download cache size and location', async () => {
    render(<Maintenance />)
    openTab('Cleanup')
    await waitFor(() => expect(screen.getByText('1 GB')).toBeTruthy())
    expect(screen.getByText('/cache')).toBeTruthy()
  })

  it('previews a cleanup as a dry run and refreshes the cache size', async () => {
    m.job = { lines: lines('Would remove: /x') }
    render(<Maintenance />)
    openTab('Cleanup')
    await waitFor(() => expect(m.api.cacheInfo).toHaveBeenCalledTimes(1))
    click('maintenance.previewDryRun')
    await waitFor(() => expect(screen.getByText(/Would remove: \/x/)).toBeTruthy())
    expect(m.api.cleanup).toHaveBeenCalledWith(true)
    expect(m.api.cacheInfo).toHaveBeenCalledTimes(2)
  })

  it('runs the real cleanup', async () => {
    render(<Maintenance />)
    openTab('Cleanup')
    click('maintenance.cleanUpNow')
    await waitFor(() => expect(screen.getByText('maintenance.nothingToCleanUp')).toBeTruthy())
    expect(m.api.cleanup).toHaveBeenCalledWith(false)
  })

  it('clears the download cache and refreshes its size', async () => {
    render(<Maintenance />)
    openTab('Cleanup')
    await waitFor(() => expect(screen.getByText('maintenance.clearCacheButton')).toBeTruthy())
    click('maintenance.clearCacheButton')
    await waitFor(() => expect(m.api.clearCache).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(m.api.cacheInfo).toHaveBeenCalledTimes(2))
  })

  it('previews and runs autoremove', async () => {
    m.job = { lines: lines('Would autoremove libfoo') }
    render(<Maintenance />)
    openTab('Cleanup')
    click('maintenance.previewOrphans')
    await waitFor(() => expect(screen.getByText(/Would autoremove libfoo/)).toBeTruthy())
    expect(m.api.autoremove).toHaveBeenLastCalledWith(true)
    click('maintenance.removeOrphanedDeps')
    await waitFor(() => expect(m.api.autoremove).toHaveBeenLastCalledWith(false))
  })

  it('keeps an orphan and looks again', async () => {
    m.job = { lines: lines('==> Would autoremove 2 unneeded formulae:', 'jq', 'oniguruma'), status: 'success' }
    render(<Maintenance />)
    openTab('Cleanup')
    click('maintenance.previewOrphans')
    await waitFor(() => expect(screen.getByText('oniguruma')).toBeTruthy())
    m.api.autoremove.mockImplementation(() => void (m.job = { lines: [], status: 'success' }))
    fireEvent.click(screen.getAllByText('maintenance.keep')[0])
    await waitFor(() => expect(screen.getByText('maintenance.nothingToCleanUp')).toBeTruthy())
    expect(m.api.setKeep).toHaveBeenCalledWith('jq', true)
    expect(m.api.autoremove).toHaveBeenLastCalledWith(true)
    expect(bump).toHaveBeenCalledTimes(1)
  })

  it('leaves the orphan list alone when keeping fails', async () => {
    m.job = { lines: lines('==> Would autoremove 1 unneeded formula:', 'jq'), status: 'success' }
    render(<Maintenance />)
    openTab('Cleanup')
    click('maintenance.previewOrphans')
    await waitFor(() => expect(screen.getByText('jq')).toBeTruthy())
    m.job = { lines: lines('Error: nope'), status: 'failed' }
    click('maintenance.keep')
    await waitFor(() => expect(m.api.setKeep).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(button('maintenance.keep').disabled).toBe(false))
    expect(screen.getByText('jq')).toBeTruthy()
    expect(m.api.autoremove).toHaveBeenCalledTimes(1)
  })

  it('lists the largest packages', async () => {
    m.api.largestInstalledPackages.mockResolvedValue([
      { name: 'llvm', isCask: false, sizeHuman: '2 GB' },
      { name: 'docker', isCask: true, sizeHuman: '1 GB' },
    ])
    render(<Maintenance />)
    openTab('Cleanup')
    await waitFor(() => expect(screen.getByText('llvm')).toBeTruthy())
    expect(screen.getByText('docker')).toBeTruthy()
    expect(screen.getByText('2 GB')).toBeTruthy()
  })

  it('says so when nothing is installed', async () => {
    render(<Maintenance />)
    openTab('Cleanup')
    await waitFor(() => expect(screen.getByText('maintenance.noInstalledPackages')).toBeTruthy())
  })

  it('keeps the previous largest list when a refresh fails', async () => {
    m.api.largestInstalledPackages.mockResolvedValueOnce([{ name: 'llvm', isCask: false, sizeHuman: '2 GB' }])
    render(<Maintenance />)
    openTab('Cleanup')
    await waitFor(() => expect(screen.getByText('llvm')).toBeTruthy())
    m.api.largestInstalledPackages.mockRejectedValueOnce(new Error('boom'))
    click('common.refresh')
    await waitFor(() => expect(m.api.largestInstalledPackages).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(button('common.refresh').disabled).toBe(false))
    expect(screen.getByText('llvm')).toBeTruthy()
  })

  it('shows no cache panel when cache info is unavailable', async () => {
    m.api.cacheInfo.mockRejectedValue(new Error('no cache'))
    render(<Maintenance />)
    openTab('Cleanup')
    await waitFor(() => expect(m.api.largestInstalledPackages).toHaveBeenCalled())
    expect(screen.queryByText('maintenance.clearCacheButton')).toBeNull()
  })
})

describe('Maintenance leftovers tab', () => {
  async function scanned() {
    render(<Maintenance />)
    openTab('Leftovers')
    click('maintenance.scanLeftovers')
    await waitFor(() => expect(screen.getByText('Foo')).toBeTruthy())
  }

  it('lists what the scan found, with a label per kind and the raw kind for an unknown one', async () => {
    await scanned()
    expect(screen.getByText('/L/Foo')).toBeTruthy()
    expect(screen.getByText('maintenance.kindCaches')).toBeTruthy()
    expect(screen.getByText('somethingNew')).toBeTruthy()
  })

  it('says so when there are no leftovers', async () => {
    m.api.scanLeftovers.mockResolvedValue([])
    render(<Maintenance />)
    openTab('Leftovers')
    click('maintenance.scanLeftovers')
    await waitFor(() => expect(screen.getByText('maintenance.noLeftoversFound')).toBeTruthy())
  })

  it('reports a failed scan as a toast', async () => {
    m.api.scanLeftovers.mockRejectedValue(new Error('scan failed'))
    render(<Maintenance />)
    openTab('Leftovers')
    click('maintenance.scanLeftovers')
    await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'Error: scan failed'))
  })

  it('selects and deselects rows and everything at once', async () => {
    const { container } = render(<Maintenance />)
    openTab('Leftovers')
    click('maintenance.scanLeftovers')
    await waitFor(() => expect(screen.getByText('Foo')).toBeTruthy())
    const boxes = () => [...container.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[]
    expect(button('maintenance.removeSelectedButton:0').disabled).toBe(true)

    fireEvent.click(boxes()[0])
    expect(boxes()[0].checked).toBe(true)
    expect(screen.getByText('maintenance.selectedSummary:1')).toBeTruthy()
    fireEvent.click(boxes()[0])
    expect(boxes()[0].checked).toBe(false)

    click('maintenance.selectAll')
    expect(boxes().every((b) => b.checked)).toBe(true)
    click('maintenance.selectNone')
    expect(boxes().every((b) => !b.checked)).toBe(true)
  })

  it('does nothing when the delete confirmation is declined', async () => {
    const { container } = render(<Maintenance />)
    openTab('Leftovers')
    click('maintenance.scanLeftovers')
    await waitFor(() => expect(screen.getByText('Foo')).toBeTruthy())
    fireEvent.click(container.querySelector('input[type=checkbox]') as HTMLInputElement)
    m.confirm.mockResolvedValue({ ok: false, checked: [] })
    click('maintenance.removeSelectedButton:1')
    await waitFor(() => expect(m.confirm).toHaveBeenCalledTimes(1))
    expect(m.api.deleteLeftovers).not.toHaveBeenCalled()
  })

  it('deletes the selected paths after confirming, then scans again', async () => {
    const { container } = render(<Maintenance />)
    openTab('Leftovers')
    click('maintenance.scanLeftovers')
    await waitFor(() => expect(screen.getByText('Foo')).toBeTruthy())
    fireEvent.click(container.querySelector('input[type=checkbox]') as HTMLInputElement)
    click('maintenance.removeSelectedButton:1')
    await waitFor(() => expect(m.api.deleteLeftovers).toHaveBeenCalledWith(['/L/Foo']))
    expect(m.confirm).toHaveBeenCalledWith(expect.objectContaining({ danger: true }))
    expect(m.notify).toHaveBeenCalledWith('success', 'maintenance.leftoversDeleted:1')
    await waitFor(() => expect(m.api.scanLeftovers).toHaveBeenCalledTimes(2))
  })

  it('reports a failed delete as a toast and does not rescan', async () => {
    m.api.deleteLeftovers.mockRejectedValue(new Error('denied'))
    const { container } = render(<Maintenance />)
    openTab('Leftovers')
    click('maintenance.scanLeftovers')
    await waitFor(() => expect(screen.getByText('Foo')).toBeTruthy())
    fireEvent.click(container.querySelector('input[type=checkbox]') as HTMLInputElement)
    click('maintenance.removeSelectedButton:1')
    await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'Error: denied'))
    expect(m.api.scanLeftovers).toHaveBeenCalledTimes(1)
  })
})

describe('Maintenance Brewfile tab', () => {
  it('exports a Brewfile and shows where it was saved', async () => {
    m.api.exportBrewfileToFile.mockResolvedValue('/Users/me/Brewfile')
    render(<Maintenance />)
    openTab('Brewfile')
    click('maintenance.exportButton')
    await waitFor(() => expect(screen.getByText('maintenance.savedTo:/Users/me/Brewfile')).toBeTruthy())
  })

  it('shows nothing when the export dialog is cancelled', async () => {
    m.api.exportBrewfileToFile.mockResolvedValue('')
    render(<Maintenance />)
    openTab('Brewfile')
    click('maintenance.exportButton')
    await waitFor(() => expect(m.api.exportBrewfileToFile).toHaveBeenCalled())
    await waitFor(() => expect(button('maintenance.exportButton').disabled).toBe(false))
    expect(screen.queryByText(/maintenance.savedTo/)).toBeNull()
  })

  it('leaves out what is unticked, and needs something ticked', async () => {
    m.api.exportBrewfileToFile.mockResolvedValue('')
    render(<Maintenance />)
    openTab('Brewfile')
    const box = (name: string) => screen.getByLabelText(`maintenance.export${name}`) as HTMLInputElement
    const names = ['Formulae', 'Casks', 'Taps', 'AppStore', 'Editors', 'Other']
    expect(names.every((n) => box(n).checked)).toBe(true)
    fireEvent.click(box('AppStore'))
    click('maintenance.exportButton')
    await waitFor(() => expect(m.api.exportBrewfileToFile).toHaveBeenCalledWith(['mas']))
    await waitFor(() => expect(box('Casks').disabled).toBe(false))
    for (const n of names) if (box(n).checked) fireEvent.click(box(n))
    await waitFor(() => expect(button('maintenance.exportButton').disabled).toBe(true))
    for (const n of names) fireEvent.click(box(n))
    await waitFor(() => expect(button('maintenance.exportButton').disabled).toBe(false))
  })

  it('shows an error when the export fails', async () => {
    m.api.exportBrewfileToFile.mockRejectedValue('disk full')
    render(<Maintenance />)
    openTab('Brewfile')
    click('maintenance.exportButton')
    await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'disk full'))
  })

  it('can import without upgrading', async () => {
    render(<Maintenance />)
    openTab('Brewfile')
    fireEvent.click(screen.getByLabelText('maintenance.importUpgrades'))
    click('maintenance.importButton')
    await waitFor(() => expect(m.api.importBrewfile).toHaveBeenCalledWith(false))
  })

  it('imports a Brewfile as a job', async () => {
    render(<Maintenance />)
    openTab('Brewfile')
    click('maintenance.importButton')
    await waitFor(() => expect(m.api.importBrewfile).toHaveBeenCalledWith(true))
  })

  it('offers the Brewfile checks only once a file is chosen', async () => {
    render(<Maintenance />)
    openTab('Brewfile')
    expect(screen.queryByText('maintenance.check')).toBeNull()
    m.api.pickBrewfile.mockResolvedValueOnce('')
    click('maintenance.selectBrewfile')
    await waitFor(() => expect(m.api.pickBrewfile).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('maintenance.check')).toBeNull()

    m.api.pickBrewfile.mockResolvedValueOnce('/tmp/Brewfile')
    click('maintenance.selectBrewfile')
    await waitFor(() => expect(screen.getByText('/tmp/Brewfile')).toBeTruthy())
    expect(screen.getByText('maintenance.changeBrewfile')).toBeTruthy()
    expect(screen.getByText('maintenance.check')).toBeTruthy()
  })

  async function withBrewfile() {
    m.api.pickBrewfile.mockResolvedValue('/tmp/Brewfile')
    const view = render(<Maintenance />)
    openTab('Brewfile')
    click('maintenance.selectBrewfile')
    await waitFor(() => expect(screen.getByText('maintenance.check')).toBeTruthy())
    return view
  }

  it('shows a satisfied check as a success and an unsatisfied one as a warning', async () => {
    const { container } = await withBrewfile()
    m.api.bundleCheck.mockResolvedValueOnce("The Brewfile's dependencies are satisfied.")
    click('maintenance.check')
    await waitFor(() => expect(screen.getByText(/are satisfied/)).toBeTruthy())
    expect(m.api.bundleCheck).toHaveBeenCalledWith('/tmp/Brewfile')
    expect(container.querySelector('.alert-success')).not.toBeNull()

    m.api.bundleCheck.mockResolvedValueOnce('jq needs to be installed')
    click('maintenance.check')
    await waitFor(() => expect(screen.getByText('jq needs to be installed')).toBeTruthy())
    expect(container.querySelector('.alert-warning')).not.toBeNull()
  })

  it('shows a failed check as its error text', async () => {
    await withBrewfile()
    m.api.bundleCheck.mockRejectedValueOnce(new Error('bad file'))
    click('maintenance.check')
    await waitFor(() => expect(screen.getByText('Error: bad file')).toBeTruthy())
  })

  it('lists the Brewfile contents, or its error', async () => {
    await withBrewfile()
    m.api.bundleList.mockResolvedValueOnce('brew "jq"')
    click('maintenance.listContents')
    await waitFor(() => expect(screen.getByText('brew "jq"')).toBeTruthy())
    expect(m.api.bundleList).toHaveBeenCalledWith('/tmp/Brewfile')

    m.api.bundleList.mockRejectedValueOnce(new Error('unreadable'))
    click('maintenance.listContents')
    await waitFor(() => expect(screen.getByText('Error: unreadable')).toBeTruthy())
  })

  it('says so when a cleanup preview would remove nothing', async () => {
    await withBrewfile()
    m.api.bundleCleanupPreview.mockResolvedValue([])
    click('maintenance.previewCleanup')
    await waitFor(() => expect(screen.getByText('maintenance.cleanupNothingToRemove')).toBeTruthy())
    expect(screen.queryByText(/maintenance.removePackagesButton/)).toBeNull()
  })

  const previewItems = [
    { name: 'jq', isCask: false, type: 'formula' },
    { name: 'iterm2', isCask: true, type: 'cask' },
  ]

  async function withPreview() {
    await withBrewfile()
    m.api.bundleCleanupPreview.mockResolvedValue(previewItems)
    click('maintenance.previewCleanup')
    await waitFor(() => expect(screen.getByText('jq')).toBeTruthy())
    expect(screen.getByText('iterm2')).toBeTruthy()
  }

  it('badges each previewed entry by its own type, not just formula/cask', async () => {
    await withBrewfile()
    m.api.bundleCleanupPreview.mockResolvedValue([
      { name: 'wget', isCask: false, type: 'formula' },
      { name: 'iterm2', isCask: true, type: 'cask' },
      { name: 'ms-python.python', isCask: false, type: 'vscode' },
      { name: 'org.gimp.GIMP', isCask: false, type: 'flatpak' },
    ])
    click('maintenance.previewCleanup')
    await waitFor(() => expect(screen.getByText('org.gimp.GIMP')).toBeTruthy())
    expect(screen.getByText('common.formula')).toBeTruthy()
    expect(screen.getByText('common.cask')).toBeTruthy()
    expect(screen.getByText('common.entryTypeVscode')).toBeTruthy()
    expect(screen.getByText('common.entryTypeFlatpak')).toBeTruthy()
  })

  it('does not remove anything when the confirmation is declined', async () => {
    await withPreview()
    m.confirm.mockResolvedValue({ ok: false, checked: [false] })
    click('maintenance.removePackagesButton:2')
    await waitFor(() => expect(m.confirm).toHaveBeenCalledTimes(1))
    expect(m.api.bundleCleanup).not.toHaveBeenCalled()
    expect(m.api.createSnapshot).not.toHaveBeenCalled()
  })

  it('removes the previewed packages after confirming, with no snapshot unless asked', async () => {
    await withPreview()
    m.confirm.mockResolvedValue({ ok: true, checked: [false] })
    click('maintenance.removePackagesButton:2')
    await waitFor(() => expect(m.api.bundleCleanup).toHaveBeenCalledWith('/tmp/Brewfile'))
    expect(m.api.createSnapshot).not.toHaveBeenCalled()
    // The preview is cleared once the cleanup has run.
    await waitFor(() => expect(screen.queryByText('jq')).toBeNull())
  })

  it('takes a snapshot first when asked, and says so', async () => {
    await withPreview()
    m.confirm.mockResolvedValue({ ok: true, checked: [true] })
    click('maintenance.removePackagesButton:2')
    await waitFor(() => expect(m.api.bundleCleanup).toHaveBeenCalled())
    expect(m.api.createSnapshot).toHaveBeenCalledTimes(1)
    expect(m.notify).toHaveBeenCalledWith('success', 'maintenance.localSnapshotCreated')
  })

  it('still cleans up when the snapshot fails, and reports the failure', async () => {
    await withPreview()
    m.api.createSnapshot.mockRejectedValue(new Error('no snapshot'))
    m.confirm.mockResolvedValue({ ok: true, checked: [true] })
    click('maintenance.removePackagesButton:2')
    await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'Error: no snapshot'))
    await waitFor(() => expect(m.api.bundleCleanup).toHaveBeenCalled())
  })

  it('forgets the previous results when a different Brewfile is chosen', async () => {
    await withPreview()
    m.api.pickBrewfile.mockResolvedValue('/tmp/Other')
    click('maintenance.changeBrewfile')
    await waitFor(() => expect(screen.getByText('/tmp/Other')).toBeTruthy())
    expect(screen.queryByText('jq')).toBeNull()
  })
})

describe('Maintenance config tab', () => {
  it('loads the Homebrew config the first time the tab opens, and only then', async () => {
    render(<Maintenance />)
    openTab('Config')
    await waitFor(() => expect(screen.getByText('HOMEBREW_PREFIX: /opt/homebrew')).toBeTruthy())
    openTab('Doctor')
    openTab('Config')
    expect(screen.getByText('HOMEBREW_PREFIX: /opt/homebrew')).toBeTruthy()
    expect(m.api.config).toHaveBeenCalledTimes(1)
  })
})

describe('Maintenance snapshots tab', () => {
  it('opens from its tab', () => {
    render(<Maintenance />)
    expect(screen.queryByText('snapshots tab')).toBeNull()
    fireEvent.click(screen.getByText('maintenance.tabSnapshots'))
    expect(screen.getByText('snapshots tab')).toBeTruthy()
  })
})

describe('Maintenance move to a new Mac tab', () => {
  it('opens from its tab', () => {
    render(<Maintenance />)
    expect(screen.queryByText('move to a new mac')).toBeNull()
    fireEvent.click(screen.getByText('moveMac.tabLabel'))
    expect(screen.getByText('move to a new mac')).toBeTruthy()
  })

  it('opens when the command palette asks for it, once', async () => {
    openMoveTabSignal.value = true
    render(<Maintenance />)
    await waitFor(() => expect(screen.getByText('move to a new mac')).toBeTruthy())
    expect(openMoveTabSignal.value).toBe(false)
  })

  it('opens Repair when the Dashboard asks for it, once', async () => {
    openRepairTabSignal.value = true
    render(<Maintenance />)
    await waitFor(() => expect(screen.getByText('repairs')).toBeTruthy())
    expect(openRepairTabSignal.value).toBe(false)
  })
})
