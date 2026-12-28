// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { fakeCaskPreview, fakeInstallPreview, previewItem } from '../test/installPreviewFixtures'
import { fakeInstallCommandLine, fakeInstallOptionChoices } from '../demo/installOptions'

vi.mock('react-i18next', () => ({
  Trans: ({ i18nKey, values }: { i18nKey: string; values?: Record<string, unknown> }) =>
    `${i18nKey}:${Object.values(values ?? {}).join('|')}`,
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts && Object.keys(opts).length ? `${key}:${Object.values(opts).join('|')}` : key,
  }),
}))
const { api } = vi.hoisted(() => ({
  api: {
    previewInstall: vi.fn(),
    previewInstallVulns: vi.fn(),
    cancelInstallPreview: vi.fn(),
    installOptionChoices: vi.fn(),
    installCommandLine: vi.fn(),
    savedInstallOptions: vi.fn(),
    forgetInstallOptions: vi.fn(),
  },
}))
vi.mock('../lib/api', () => ({ api }))

import { InstallPreviewDialog, InstallPreviewHost, InstallSizeLine } from './InstallPreview'
import { confirmInstall, forgetInstallPreviews, pendingInstall } from '../context/InstallPreviewSignal'

const onCancel = vi.fn()
const onInstall = vi.fn()
const show = (name = 'zbar', isCask = false, command: 'install' | 'reinstall' = 'install') =>
  render(
    <InstallPreviewDialog name={name} isCask={isCask} command={command} onCancel={onCancel} onInstall={onInstall} />
  )
const installButton = () => screen.getByText('common.install') as HTMLButtonElement

beforeEach(() => {
  cleanup()
  vi.resetAllMocks()
  api.installOptionChoices.mockImplementation(async (c: 'install', cask: boolean) => fakeInstallOptionChoices(c, cask))
  api.installCommandLine.mockImplementation(async (c: 'install', n: string, cask: boolean, o: string[]) =>
    fakeInstallCommandLine(c, n, cask, o)
  )
  api.savedInstallOptions.mockResolvedValue([])
  api.forgetInstallOptions.mockResolvedValue(undefined)
  forgetInstallPreviews()
  pendingInstall.value = null
})
afterEach(() => {
  vi.useRealTimers()
})

describe('InstallPreviewDialog', () => {
  it('shows the totals, the package and what comes along, then installs', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    const { container, unmount } = show()
    await screen.findByText('liblqr')
    expect(api.previewInstall).toHaveBeenCalledWith('zbar', false)
    screen.getByText('installPreview.title:zbar')
    screen.getByText('installPreview.dependencies:1')
    expect(container.textContent).toContain('391.3 KB')
    expect(container.textContent).toContain('1.2 MB')
    expect(container.textContent).toContain('324.7 KB')
    expect(container.textContent).toContain('66.6 KB')
    expect(installButton().disabled).toBe(false)
    fireEvent.click(installButton())
    expect(onInstall).toHaveBeenCalledOnce()
    expect(onInstall).toHaveBeenCalledWith([])
    unmount()
    expect(api.cancelInstallPreview).not.toHaveBeenCalled()
  })

  it('waits behind a skeleton, with Install off, and can be cancelled', async () => {
    api.previewInstall.mockReturnValue(new Promise(() => {}))
    const { container, unmount } = show()
    screen.getByText('installPreview.loading')
    expect(container.querySelectorAll('.skeleton').length).toBeGreaterThan(0)
    expect(installButton().disabled).toBe(true)
    fireEvent.click(screen.getByText('common.cancel'))
    expect(onCancel).toHaveBeenCalledOnce()
    unmount()
    await waitFor(() => expect(api.cancelInstallPreview).toHaveBeenCalledOnce())
  })

  it('lets Install through after a few seconds of waiting', async () => {
    vi.useFakeTimers()
    api.previewInstall.mockReturnValue(new Promise(() => {}))
    show()
    expect(installButton().disabled).toBe(true)
    expect(screen.queryByText('installPreview.slow')).toBeNull()
    await act(async () => void (await vi.advanceTimersByTimeAsync(4100)))
    expect(installButton().disabled).toBe(false)
    screen.getByText('installPreview.slow')
  })

  it('says it could not be worked out and still allows installing', async () => {
    api.previewInstall.mockRejectedValue('brew is missing')
    show()
    await screen.findByText('installPreview.error')
    screen.getByText(/brew is missing/)
    expect(installButton().disabled).toBe(false)
  })

  it('fills in vulnerabilities when their check comes back', async () => {
    api.previewInstall.mockResolvedValue(
      fakeInstallPreview({ items: [previewItem('zbar', { vulns: { state: 'pending', open: 0, patched: 0 } })] })
    )
    let answer: (v: unknown) => void = () => {}
    api.previewInstallVulns.mockReturnValue(new Promise((r) => (answer = r)))
    show()
    await screen.findByText('installPreview.badgeVulnsChecking')
    expect(installButton().disabled).toBe(false)
    expect(api.previewInstallVulns).toHaveBeenCalledWith(['zbar'])
    await act(async () => answer({ zbar: { state: 'checked', open: 2, patched: 0, ids: ['CVE-1'] } }))
    await screen.findByText('installPreview.badgeVulns:2')
    expect(screen.queryByText('installPreview.badgeVulnsChecking')).toBeNull()
  })

  it('says the vulnerability check could not run, when it fails', async () => {
    api.previewInstall.mockResolvedValue(
      fakeInstallPreview({ items: [previewItem('zbar', { vulns: { state: 'pending', open: 0, patched: 0 } })] })
    )
    api.previewInstallVulns.mockRejectedValue('offline')
    show()
    await screen.findByText('installPreview.badgeVulnsUnknown')
  })

  it('does not ask about vulnerabilities for a cask', async () => {
    api.previewInstall.mockResolvedValue(fakeCaskPreview())
    show('zoom', true)
    await screen.findByText('installPreview.badgeAdmin')
    expect(api.previewInstallVulns).not.toHaveBeenCalled()
  })

  it('says unknown, with the reason for screen readers, and shows partial totals as at least', async () => {
    api.previewInstall.mockResolvedValue(fakeCaskPreview())
    const { container } = show('zoom', true)
    await screen.findByText('installPreview.badgeAdmin')
    expect(container.textContent).toContain("Homebrew doesn't publish how much space a cask takes")
    expect(container.querySelector('.sr-only')?.textContent).toContain(':')
    cleanup()
    api.previewInstall.mockResolvedValue(
      fakeInstallPreview({ download: { bytes: 5, human: '5 B', known: 1, unknown: 1 } })
    )
    show('partial')
    await screen.findByText('installPreview.atLeast:5 B')
  })

  it('notes lookups being off and a plan that could not be made', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview({ lookupsOff: true, planReason: 'old brew' }))
    show()
    await screen.findByText('installPreview.lookupsOff')
    screen.getByText('installPreview.planReason:zbar|old brew')
    expect(screen.queryByText('installPreview.noDependencies')).toBeNull()
  })

  it('says when nothing else is needed, or when it is installed already', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview({ items: [previewItem('zbar')] }))
    show()
    await screen.findByText('installPreview.noDependencies')
    cleanup()
    api.previewInstall.mockResolvedValue(
      fakeInstallPreview({ items: [previewItem('wget', { alreadyInstalled: true })] })
    )
    show('wget')
    await screen.findByText('installPreview.alreadyInstalled')
    expect(screen.queryByText('installPreview.noDependencies')).toBeNull()
  })

  it('names the tap of a package that is not from Homebrew, and shows an error from one it could not read', async () => {
    api.previewInstall.mockResolvedValue(
      fakeInstallPreview({
        items: [
          previewItem('tool', { tap: 'a/b' }),
          previewItem('gone', { requested: false, error: 'no such formula' }),
        ],
      })
    )
    show('tool')
    await screen.findByText('installPreview.tapLabel:a/b')
    screen.getByText('no such formula')
  })
})

const command = () => screen.getByTestId('install-command').textContent ?? ''
const option = (id: string, kind = 'install') =>
  document.getElementById(`install-option-${kind}-${id}`) as HTMLInputElement

describe('install options in the confirm', () => {
  it('start closed, show the plain command, and offer the options brew has for a formula', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    show()
    await screen.findByText('liblqr')
    await waitFor(() => expect(command()).toContain('brew install zbar'))
    expect(command()).toContain('installOptions.willRun')
    expect(document.querySelector('details')?.open).toBe(false)
    expect(option('build-from-source')).not.toBeNull()
    expect(option('verbose')).not.toBeNull()
    // The preview says nothing about a HEAD version, so HEAD is not offered.
    expect(option('head')).toBeNull()
    // Nor an option that is only for casks.
    expect(option('adopt')).toBeNull()
  })

  it('passes what was ticked to onInstall and shows the command that will run', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    show()
    await screen.findByText('liblqr')
    await screen.findByTestId('install-command')
    fireEvent.click(option('verbose'))
    fireEvent.click(option('keep-tmp'))
    await waitFor(() => expect(command()).toContain('brew install --keep-tmp --verbose zbar'))
    fireEvent.click(installButton())
    expect(onInstall).toHaveBeenCalledWith(['keep-tmp', 'verbose'])
    expect(api.installCommandLine).toHaveBeenLastCalledWith('install', 'zbar', false, ['keep-tmp', 'verbose'])
  })

  it('says the build has no bottle size, and warns about compiling', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    const { container } = show()
    await screen.findByText('liblqr')
    expect(container.textContent).toContain('391.3 KB')
    expect(screen.queryByText('installOptions.noBottleSize:zbar')).toBeNull()
    fireEvent.click(option('build-from-source'))
    await screen.findByText('installOptions.noBottleSize:zbar')
    screen.getByText('installOptions.buildWarning')
    screen.getByText('installPreview.badgeSource')
    // Only the dependency is sized now, so the total is at least that.
    expect(container.textContent).toContain('installPreview.atLeast:66.6 KB')
    await waitFor(() => expect(command()).toContain('brew install --build-from-source zbar'))
  })

  it('turns off what brew refuses with a new choice, and says why it is off', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    show()
    await screen.findByText('liblqr')
    fireEvent.click(option('force-bottle'))
    await waitFor(() => expect(option('build-from-source').disabled).toBe(true))
    screen.getByText(/installOptions.conflict:--force-bottle/)
    fireEvent.click(option('force-bottle'))
    await waitFor(() => expect(option('build-from-source').disabled).toBe(false))
  })

  it('offers HEAD only for a formula that has one, from a tap Homebrew trusts', async () => {
    api.previewInstall.mockResolvedValue(
      fakeInstallPreview({
        items: [previewItem('zbar', { hasHead: true })],
        download: { bytes: 1, known: 1, unknown: 0 },
      })
    )
    show()
    await waitFor(() => expect(option('head')).not.toBeNull())
    fireEvent.click(option('head'))
    await waitFor(() => expect(command()).toContain('brew install --HEAD zbar'))
    screen.getByText('installOptions.buildWarning')
    cleanup()
    forgetInstallPreviews()
    api.previewInstall.mockResolvedValue(
      fakeInstallPreview({
        items: [previewItem('tool', { hasHead: true, tap: 'a/b', trust: { state: 'untrusted' } })],
      })
    )
    show('tool')
    await screen.findByText('installPreview.badgeUntrustedTap')
    expect(option('head')).toBeNull()
    screen.getByText('installOptions.headWithheld')
  })

  it('asks twice for ignore-dependencies and keeps Install off until it is confirmed', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    show()
    await screen.findByText('liblqr')
    fireEvent.click(option('ignore-dependencies'))
    screen.getByText('installOptions.ignoreWarning')
    expect(installButton().disabled).toBe(true)
    fireEvent.click(screen.getByLabelText('installOptions.ignoreAcknowledge'))
    expect(installButton().disabled).toBe(false)
    fireEvent.click(installButton())
    expect(onInstall).toHaveBeenCalledWith(['ignore-dependencies'])
  })

  it('opens with what was used last time, and Reset clears it and forgets it', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    api.savedInstallOptions.mockResolvedValue(['build-from-source', 'verbose'])
    show()
    await screen.findByText('liblqr')
    await waitFor(() => expect(document.querySelector('details')?.open).toBe(true))
    expect(option('build-from-source').checked).toBe(true)
    screen.getByText('installOptions.remembered')
    await waitFor(() => expect(command()).toContain('brew install --build-from-source --verbose zbar'))
    expect(api.savedInstallOptions).toHaveBeenCalledWith('install', 'zbar', false)
    fireEvent.click(screen.getByText('installOptions.reset'))
    await waitFor(() => expect(command()).not.toContain('--build-from-source'))
    expect(api.forgetInstallOptions).toHaveBeenCalledWith('install', 'zbar', false)
    expect(option('build-from-source').checked).toBe(false)
    expect(document.querySelector('details')?.open).toBe(true)
    fireEvent.click(installButton())
    expect(onInstall).toHaveBeenCalledWith([])
  })

  it('drops a remembered HEAD when the formula has none', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    api.savedInstallOptions.mockResolvedValue(['head', 'verbose'])
    show()
    await screen.findByText('liblqr')
    await waitFor(() => expect(command()).toContain('brew install --verbose zbar'))
    fireEvent.click(installButton())
    expect(onInstall).toHaveBeenCalledWith(['verbose'])
  })

  it('shows a cask its own options', async () => {
    api.previewInstall.mockResolvedValue(fakeCaskPreview())
    show('zoom', true)
    await screen.findByText('installPreview.badgeAdmin')
    expect(option('adopt')).not.toBeNull()
    expect(option('skip-cask-deps')).not.toBeNull()
    expect(option('build-from-source')).toBeNull()
    fireEvent.click(option('adopt'))
    await waitFor(() => expect(command()).toContain('brew install --cask --adopt zoom'))
    expect(option('force').disabled).toBe(true)
  })

  it('shows the error if the command cannot be made, and holds Install', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    api.installCommandLine.mockRejectedValue('invalid package name')
    show()
    await screen.findByText('liblqr')
    await screen.findByText('invalid package name')
    expect(installButton().disabled).toBe(true)
  })
})

describe('the reinstall confirm', () => {
  it('has no preview, names the action and passes the options on', async () => {
    show('wget', false, 'reinstall')
    screen.getByText('installOptions.reinstallTitle:wget')
    screen.getByText('installOptions.reinstallBody:wget')
    expect(api.previewInstall).not.toHaveBeenCalled()
    await screen.findByTestId('install-command')
    expect(command()).toContain('brew reinstall wget')
    // Options for a reinstall: no HEAD, no skip-link.
    expect(option('build-from-source', 'reinstall')).not.toBeNull()
    expect(option('head', 'reinstall')).toBeNull()
    expect(option('skip-link', 'reinstall')).toBeNull()
    fireEvent.click(option('build-from-source', 'reinstall'))
    await waitFor(() => expect(command()).toContain('brew reinstall --build-from-source wget'))
    fireEvent.click(screen.getByText('common.reinstall'))
    expect(onInstall).toHaveBeenCalledWith(['build-from-source'])
    expect(api.cancelInstallPreview).not.toHaveBeenCalled()
  })

  it('opens from the host as a reinstall', async () => {
    render(<InstallPreviewHost />)
    let asked: Promise<unknown> = Promise.resolve(undefined)
    act(() => {
      asked = confirmInstall('wget', false, 'reinstall')
    })
    await screen.findByText('installOptions.reinstallTitle:wget')
    await screen.findByTestId('install-command')
    fireEvent.click(screen.getByText('common.reinstall'))
    await expect(asked).resolves.toEqual({ options: [] })
  })
})

describe('InstallPreviewHost', () => {
  it('draws nothing until an install waits, then answers it', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    const { container } = render(<InstallPreviewHost />)
    expect(container.querySelector('dialog')).toBeNull()
    let asked: Promise<unknown> = Promise.resolve(null)
    act(() => {
      asked = confirmInstall('zbar', false)
    })
    await screen.findByText('liblqr')
    fireEvent.click(installButton())
    await expect(asked).resolves.toEqual({ options: [] })
    await waitFor(() => expect(container.querySelector('dialog')).toBeNull())
  })

  it('answers no on cancel', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    render(<InstallPreviewHost />)
    let asked: Promise<unknown> = Promise.resolve(undefined)
    act(() => {
      asked = confirmInstall('zbar', false)
    })
    await screen.findByText('liblqr')
    fireEvent.click(screen.getByText('common.cancel'))
    await expect(asked).resolves.toBeNull()
  })
})

describe('InstallSizeLine', () => {
  it('shows the sizes and what comes along', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    render(<InstallSizeLine name="zbar" isCask={false} />)
    screen.getByText('installPreview.sizeLineLoading')
    await screen.findByText(/installPreview.sizeLine:391.3 KB\|1.2 MB/)
    screen.getByText(/installPreview.sizeLineDependencies:1/)
  })

  it('says unknown for a size it does not have, and at least for a partial one', async () => {
    api.previewInstall.mockResolvedValue(fakeCaskPreview())
    render(<InstallSizeLine name="zoom" isCask />)
    await screen.findByText(/installPreview.sizeLine:169.4 MB\|installPreview.unknown/)
    cleanup()
    api.previewInstall.mockResolvedValue(
      fakeInstallPreview({ onDisk: { bytes: 9, human: '9 B', known: 1, unknown: 1 } })
    )
    render(<InstallSizeLine name="partial" isCask={false} />)
    await screen.findByText(/installPreview.atLeast:9 B/)
  })

  it('shows nothing when it fails or the package is installed already', async () => {
    api.previewInstall.mockRejectedValue('offline')
    const { container } = render(<InstallSizeLine name="a" isCask={false} />)
    await waitFor(() => expect(container.textContent).toBe(''))
    cleanup()
    api.previewInstall.mockResolvedValue(fakeInstallPreview({ items: [previewItem('b', { alreadyInstalled: true })] }))
    const second = render(<InstallSizeLine name="b" isCask={false} />)
    await waitFor(() => expect(second.container.querySelector('.skeleton')).toBeNull())
    expect(second.container.textContent).toBe('')
  })
})
