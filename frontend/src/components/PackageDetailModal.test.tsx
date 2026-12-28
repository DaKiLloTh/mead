// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import type { BrewPackage, PreInstallSecurityInfo, SecurityInfo } from '../lib/api'
import { fakePackage } from '../../.storybook/mocks/wailsApi'
import { fakeInstallPreview } from '../test/installPreviewFixtures'
import { forgetInstallPreviews } from '../context/InstallPreviewSignal'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, string>) =>
      o?.name && key.startsWith('deprecation.') ? `${key}:${o.name}` : key,
    i18n: { resolvedLanguage: 'en' },
  }),
  Trans: ({ i18nKey }: { i18nKey: string }) => <span>{i18nKey}</span>,
}))

const { notify, linkPreview, link, setKeep, brewfileEntries, addToBrewfile, removeFromBrewfile } = vi.hoisted(() => ({
  brewfileEntries: vi.fn(),
  addToBrewfile: vi.fn(),
  removeFromBrewfile: vi.fn(),
  notify: vi.fn(),
  linkPreview: vi.fn(),
  link: vi.fn(),
  setKeep: vi.fn(),
}))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({
    runAction: async (action: () => Promise<string>) => {
      await action()
      return { status: 'success' }
    },
    notify,
  }),
}))

vi.mock('../context/RefreshSignal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../context/RefreshSignal')>()),
  bump: vi.fn(),
}))

const confirmInstallMock = vi.fn(async (..._a: unknown[]): Promise<{ options: string[] } | null> => ({ options: [] }))
vi.mock('../context/InstallPreviewSignal', async (importActual) => ({
  ...(await importActual<typeof import('../context/InstallPreviewSignal')>()),
  confirmInstall: (...a: unknown[]) => confirmInstallMock(...a),
}))

const confirmMock = vi.fn(async (_opts: { title: string; danger?: boolean }) => ({
  ok: true,
  checked: [] as boolean[],
}))
vi.mock('../context/ConfirmContext', () => ({
  useConfirm: () => confirmMock,
}))

vi.mock('../context/UserDataContext', () => ({
  useUserData: () => ({
    data: null,
    refresh: vi.fn(),
    isFavorite: () => false,
    toggleFavorite: vi.fn(async () => {}),
    tagsFor: () => [],
    setTags: vi.fn(async () => {}),
    noteFor: () => '',
    setNote: vi.fn(async () => {}),
    snoozedUntil: () => null,
    snooze: vi.fn(async () => {}),
    unsnooze: vi.fn(async () => {}),
    allTags: [],
  }),
}))

// Both pull in heavy machinery (cytoscape, backend icon extraction) that's
// tangential to what's under test here -- stubbed out the same way
// AppStore.test.tsx stubs PackageIcon.
vi.mock('./TryToolDialog', () => ({
  default: (p: { name: string; installed: boolean; command?: string; onClose: () => void }) => (
    <div data-testid="try-dialog" data-installed={String(p.installed)} data-command={p.command ?? ''}>
      {p.name}
      <button type="button" onClick={p.onClose}>
        close-try
      </button>
    </div>
  ),
}))
vi.mock('./FormulaCommandsPanel', () => ({
  default: (p: { name: string; onTry: (command: string) => void }) => (
    <div data-testid="commands-panel" data-name={p.name}>
      <button type="button" onClick={() => p.onTry('rg')}>
        try-rg
      </button>
    </div>
  ),
}))
vi.mock('./DependencyGraph', () => ({ default: () => null }))
vi.mock('./PackageIcon', () => ({ default: () => null }))

const getInfo = vi.fn()
const previewInstall = vi.fn()
const uses = vi.fn(async () => [] as string[])
const inspectCaskSecurity = vi.fn()
const inspectCaskBeforeInstall = vi.fn()
const removeQuarantine = vi.fn(async () => {})
vi.mock('../lib/api', () => ({
  api: {
    getInfo: (...a: unknown[]) => (getInfo as (...x: unknown[]) => Promise<BrewPackage>)(...a),
    uses: (...a: unknown[]) => (uses as (...x: unknown[]) => Promise<string[]>)(...a),
    deps: vi.fn(async () => ''),
    getUserData: vi.fn(async () => ({ history: [] })),
    revealPackage: vi.fn(async () => {}),
    inspectCaskSecurity: (...a: unknown[]) => (inspectCaskSecurity as (...x: unknown[]) => Promise<SecurityInfo>)(...a),
    inspectCaskBeforeInstall: (...a: unknown[]) =>
      (inspectCaskBeforeInstall as (...x: unknown[]) => Promise<PreInstallSecurityInfo>)(...a),
    removeQuarantine: (...a: unknown[]) => (removeQuarantine as (...x: unknown[]) => Promise<void>)(...a),
    install: vi.fn(async () => 'job-1'),
    installWith: vi.fn(async () => 'job-1'),
    reinstallWith: vi.fn(async () => 'job-1'),
    previewInstall: (...a: unknown[]) => previewInstall(...a),
    upgrade: vi.fn(async () => 'job-1'),
    reinstall: vi.fn(async () => 'job-1'),
    uninstall: vi.fn(async () => 'job-1'),
    uninstallElevated: vi.fn(async () => 'job-1'),
    pin: vi.fn(async () => 'job-1'),
    unpin: vi.fn(async () => 'job-1'),
    linkPreview,
    setKeep,
    link,
    unlink: vi.fn(async () => 'job-1'),
    createSnapshot: vi.fn(async () => {}),
    brewfileEntries,
    addToBrewfile,
    removeFromBrewfile,
    trustAdd: vi.fn(async () => 'job-1'),
    tapTrust: vi.fn(async () => 'job-1'),
    listTrust: vi.fn(async () => ({ supported: true, entries: [] })),
    taps: vi.fn(async () => []),
  },
}))

import PackageDetailModal from './PackageDetailModal'
import { api } from '../lib/api'

function preInstallInfo(overrides: Partial<PreInstallSecurityInfo> = {}): PreInstallSecurityInfo {
  return {
    caskToken: 'thing',
    container: 'dmg',
    downloadPath: '/tmp/thing.dmg',
    downloadSizeBytes: 35899246,
    downloadSizeHuman: '34.2 MiB',
    signed: true,
    authority: 'Developer ID Application: Some Vendor (ABCDE12345)',
    teamId: 'ABCDE12345',
    notarized: true,
    gatekeeperOk: true,
    assessment: 'accepted\nsource=Notarized Developer ID',
    unsupported: false,
    note: '',
    ...overrides,
  } as PreInstallSecurityInfo
}

beforeEach(() => {
  forgetInstallPreviews()
  previewInstall.mockReset()
  previewInstall.mockResolvedValue(fakeInstallPreview())
  confirmInstallMock.mockReset()
  confirmInstallMock.mockResolvedValue({ options: [] })
  getInfo.mockReset()
  uses.mockReset()
  uses.mockResolvedValue([])
  inspectCaskSecurity.mockReset()
  inspectCaskBeforeInstall.mockReset()
  removeQuarantine.mockReset()
  confirmMock.mockReset()
  notify.mockReset()
  brewfileEntries.mockReset()
  brewfileEntries.mockResolvedValue([])
  addToBrewfile.mockReset()
  addToBrewfile.mockResolvedValue(undefined)
  removeFromBrewfile.mockReset()
  removeFromBrewfile.mockResolvedValue(undefined)
  confirmMock.mockResolvedValue({ ok: true, checked: [] })
})
afterEach(cleanup)

describe('PackageDetailModal security tab', () => {
  it('offers a pre-install verify action for a cask that is not installed, and does not auto-fetch', async () => {
    getInfo.mockResolvedValue(fakePackage('thing', true, { installed: false }))
    render(<PackageDetailModal target={{ name: 'thing', isCask: true }} onClose={vi.fn()} />)

    await waitFor(() => expect(screen.getByText('packageDetail.tabSecurity')).toBeTruthy())
    fireEvent.click(screen.getByText('packageDetail.tabSecurity'))

    expect(await screen.findByText('packageDetail.verifyBeforeInstallButton')).toBeTruthy()
    expect(inspectCaskBeforeInstall).not.toHaveBeenCalled()
  })

  it('does not show a Security tab for a formula', async () => {
    getInfo.mockResolvedValue(fakePackage('wget', false, { installed: false }))
    render(<PackageDetailModal target={{ name: 'wget', isCask: false }} onClose={vi.fn()} />)

    await waitFor(() => expect(screen.getByText('packageDetail.tabOverview')).toBeTruthy())
    expect(screen.queryByText('packageDetail.tabSecurity')).toBeNull()
  })

  it('confirms before downloading, and does nothing if the user cancels', async () => {
    confirmMock.mockResolvedValue({ ok: false, checked: [] })
    getInfo.mockResolvedValue(fakePackage('thing', true, { installed: false }))
    render(<PackageDetailModal target={{ name: 'thing', isCask: true }} onClose={vi.fn()} />)

    fireEvent.click(await screen.findByText('packageDetail.tabSecurity'))
    fireEvent.click(await screen.findByText('packageDetail.verifyBeforeInstallButton'))

    await waitFor(() => expect(confirmMock).toHaveBeenCalled())
    expect(inspectCaskBeforeInstall).not.toHaveBeenCalled()
  })

  it('downloads and shows a signed, notarized result after confirming', async () => {
    getInfo.mockResolvedValue(fakePackage('thing', true, { installed: false }))
    inspectCaskBeforeInstall.mockResolvedValue(preInstallInfo())
    render(<PackageDetailModal target={{ name: 'thing', isCask: true }} onClose={vi.fn()} />)

    fireEvent.click(await screen.findByText('packageDetail.tabSecurity'))
    fireEvent.click(await screen.findByText('packageDetail.verifyBeforeInstallButton'))

    await waitFor(() => expect(inspectCaskBeforeInstall).toHaveBeenCalledWith('thing'))
    expect(await screen.findByText('packageDetail.gatekeeperPass')).toBeTruthy()
    expect(screen.getByText('packageDetail.downloadSize')).toBeTruthy()
    expect(screen.getByText('packageDetail.notarized')).toBeTruthy()
  })

  it('shows an unsupported note without signed/authority fields for a container mead cannot inspect', async () => {
    getInfo.mockResolvedValue(fakePackage('thing', true, { installed: false }))
    inspectCaskBeforeInstall.mockResolvedValue(
      preInstallInfo({
        unsupported: true,
        note: "mead doesn't know how to inspect this download's file type yet",
        signed: false,
        gatekeeperOk: false,
        authority: '',
        teamId: '',
        notarized: false,
        assessment: '',
      })
    )
    render(<PackageDetailModal target={{ name: 'thing', isCask: true }} onClose={vi.fn()} />)

    fireEvent.click(await screen.findByText('packageDetail.tabSecurity'))
    fireEvent.click(await screen.findByText('packageDetail.verifyBeforeInstallButton'))

    expect(await screen.findByText("mead doesn't know how to inspect this download's file type yet")).toBeTruthy()
    expect(screen.queryByText('packageDetail.gatekeeperPass')).toBeNull()
    expect(screen.queryByText('packageDetail.gatekeeperFail')).toBeNull()
  })

  it('shows an error if the inspection call fails', async () => {
    getInfo.mockResolvedValue(fakePackage('thing', true, { installed: false }))
    inspectCaskBeforeInstall.mockRejectedValue(new Error('brew fetch failed: no such cask'))
    render(<PackageDetailModal target={{ name: 'thing', isCask: true }} onClose={vi.fn()} />)

    fireEvent.click(await screen.findByText('packageDetail.tabSecurity'))
    fireEvent.click(await screen.findByText('packageDetail.verifyBeforeInstallButton'))

    expect(await screen.findByText('Error: brew fetch failed: no such cask')).toBeTruthy()
  })

  it('still auto-loads the installed-cask security check unaffected by the pre-install path', async () => {
    getInfo.mockResolvedValue(fakePackage('thing', true, { installed: true }))
    inspectCaskSecurity.mockResolvedValue({
      appPath: '/Applications/Thing.app',
      signed: true,
      authority: 'Developer ID Application: Some Vendor (ABCDE12345)',
      teamId: 'ABCDE12345',
      gatekeeperOk: true,
      assessment: 'accepted',
      quarantined: false,
    } as SecurityInfo)
    render(<PackageDetailModal target={{ name: 'thing', isCask: true }} onClose={vi.fn()} />)

    fireEvent.click(await screen.findByText('packageDetail.tabSecurity'))

    await waitFor(() => expect(inspectCaskSecurity).toHaveBeenCalledWith('thing'))
    expect(await screen.findByText('packageDetail.gatekeeperPass')).toBeTruthy()
    expect(inspectCaskBeforeInstall).not.toHaveBeenCalled()
  })
})

describe('PackageDetailModal loading', () => {
  it('shows loading, not the previous details, when reopened for the same package', async () => {
    getInfo.mockResolvedValue(fakePackage('thing', true, { installed: true, desc: 'Thing desc' }))
    const target = { name: 'thing', isCask: true }
    const { rerender } = render(<PackageDetailModal target={target} onClose={vi.fn()} />)
    expect(await screen.findByText('Thing desc')).toBeTruthy()

    rerender(<PackageDetailModal target={null} onClose={vi.fn()} />)
    getInfo.mockReturnValue(new Promise(() => {}))
    // rerender flushes effects before returning, so record every node added
    // or removed along the way to catch a frame that rendered the old
    // details. Removed nodes keep their text; added ones are read live.
    const observer = new MutationObserver(() => {})
    observer.observe(document.body, { childList: true, subtree: true })
    rerender(<PackageDetailModal target={{ ...target }} onClose={vi.fn()} />)
    const touched = observer.takeRecords().flatMap((r) => [...r.addedNodes, ...r.removedNodes])
    observer.disconnect()

    expect(touched.some((n) => n.textContent?.includes('Thing desc'))).toBe(false)
    expect(screen.getByText('packageDetail.loading')).toBeTruthy()
  })

  it('ignores a late response for a package the modal has moved away from', async () => {
    let resolveFirst: (p: BrewPackage) => void = () => {}
    getInfo.mockReturnValueOnce(new Promise<BrewPackage>((r) => (resolveFirst = r)))
    getInfo.mockReturnValueOnce(new Promise(() => {}))
    const { rerender } = render(<PackageDetailModal target={{ name: 'first', isCask: true }} onClose={vi.fn()} />)
    rerender(<PackageDetailModal target={{ name: 'second', isCask: true }} onClose={vi.fn()} />)

    resolveFirst(fakePackage('first', true, { desc: 'First desc' }))
    await waitFor(() => expect(getInfo).toHaveBeenCalledTimes(2))
    await Promise.resolve()

    expect(screen.getByText('packageDetail.loading')).toBeTruthy()
    expect(screen.queryByText('First desc')).toBeNull()
  })
})

describe('linking', () => {
  const clickLink = async (over = {}) => {
    getInfo.mockResolvedValue(fakePackage('node', false, { linked: false, ...over }))
    render(<PackageDetailModal target={{ name: 'node', isCask: false }} onClose={vi.fn()} />)
    fireEvent.click(await screen.findByText('common.link'))
  }
  beforeEach(() => {
    notify.mockReset()
    link.mockReset().mockResolvedValue('job-1')
    linkPreview.mockReset().mockResolvedValue([])
  })

  it('links without asking when nothing is in the way', async () => {
    await clickLink()
    await waitFor(() => expect(link).toHaveBeenCalledWith('node', false, false))
    expect(confirmMock).not.toHaveBeenCalled()
  })

  it('lists the files it would delete first', async () => {
    linkPreview.mockResolvedValue(['/opt/homebrew/bin/node', '/opt/homebrew/bin/npm'])
    await clickLink()
    await waitFor(() => expect(link).toHaveBeenCalledWith('node', true, false))
    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({
        danger: true,
        body: 'packageDetail.linkReplaces\n/opt/homebrew/bin/node\n/opt/homebrew/bin/npm',
      })
    )
  })

  it('does nothing when cancelled', async () => {
    linkPreview.mockResolvedValue(['/opt/homebrew/bin/node'])
    confirmMock.mockResolvedValue({ ok: false, checked: [] })
    await clickLink()
    await waitFor(() => expect((screen.getByText('common.link') as HTMLButtonElement).disabled).toBe(false))
    expect(confirmMock).toHaveBeenCalled()
    expect(link).not.toHaveBeenCalled()
  })

  it('explains keg-only formulae, and forces those only', async () => {
    await clickLink({ kegOnly: true })
    await waitFor(() => expect(link).toHaveBeenCalledWith('node', false, true))
    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({ danger: false, body: 'packageDetail.linkKegOnly' })
    )
  })

  it("says so when Homebrew won't link it at all", async () => {
    await clickLink({ kegOnly: true, kegOnlyByMacos: true })
    expect(notify).toHaveBeenCalledWith('error', 'packageDetail.linkRefused')
    expect(linkPreview).not.toHaveBeenCalled()
  })

  it('shows the error and links nothing when the preview fails', async () => {
    linkPreview.mockRejectedValue(new Error('no such keg'))
    await clickLink()
    await waitFor(() => expect(notify).toHaveBeenCalledWith('error', 'Error: no such keg'))
    expect(link).not.toHaveBeenCalled()
  })
})

describe('keeping a package', () => {
  const open = async (over = {}) => {
    getInfo.mockResolvedValue(fakePackage('jq', false, over))
    render(<PackageDetailModal target={{ name: 'jq', isCask: false }} onClose={vi.fn()} />)
    await screen.findByText('jq')
  }
  beforeEach(() => {
    notify.mockReset()
    setKeep.mockReset().mockResolvedValue('job-1')
  })

  it('keeps a dependency without asking', async () => {
    await open({ installedOnRequest: false })
    fireEvent.click(screen.getByText('packageDetail.keep'))
    await waitFor(() => expect(setKeep).toHaveBeenCalledWith('jq', true))
    expect(confirmMock).not.toHaveBeenCalled()
  })

  it('warns that an unused package will go', async () => {
    await open()
    fireEvent.click(screen.getByText('packageDetail.unkeep'))
    await waitFor(() => expect(setKeep).toHaveBeenCalledWith('jq', false))
    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({ body: 'packageDetail.unkeepUnused', danger: true })
    )
  })

  it('says a package others need will stay', async () => {
    uses.mockResolvedValue(['ffmpeg'])
    await open()
    fireEvent.click(screen.getByText('packageDetail.unkeep'))
    await waitFor(() => expect(setKeep).toHaveBeenCalledWith('jq', false))
    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({ body: 'packageDetail.unkeepUsed', danger: false })
    )
  })

  it('changes nothing on cancel', async () => {
    confirmMock.mockResolvedValue({ ok: false, checked: [] })
    await open()
    fireEvent.click(screen.getByText('packageDetail.unkeep'))
    await waitFor(() => expect(confirmMock).toHaveBeenCalled())
    await waitFor(() => expect((screen.getByText('packageDetail.unkeep') as HTMLButtonElement).disabled).toBe(false))
    expect(setKeep).not.toHaveBeenCalled()
  })

  it('is only offered for installed formulae', async () => {
    await open({ installed: false })
    expect(screen.queryByText('packageDetail.unkeep')).toBeNull()
  })
})

describe('other versions', () => {
  it('opens the details of another version', async () => {
    getInfo.mockImplementation(async (name: string) =>
      fakePackage(name, false, { otherVersions: name === 'node' ? ['node@24', 'node@22'] : [] })
    )
    render(<PackageDetailModal target={{ name: 'node', isCask: false }} onClose={() => {}} />)
    await screen.findByText('packageDetail.otherVersions')
    fireEvent.click(screen.getByText('node@22'))
    await waitFor(() => expect(getInfo).toHaveBeenLastCalledWith('node@22', false))
    await waitFor(() => expect(screen.queryByText('packageDetail.otherVersions')).toBeNull())
  })

  it('offers none for a cask', async () => {
    getInfo.mockResolvedValue(fakePackage('firefox', true))
    render(<PackageDetailModal target={{ name: 'firefox', isCask: true }} onClose={() => {}} />)
    await waitFor(() => expect(getInfo).toHaveBeenCalled())
    await screen.findAllByText('firefox')
    expect(screen.queryByText('packageDetail.otherVersions')).toBeNull()
  })
})

describe('pinning a cask', () => {
  const pin = (api as unknown as { pin: ReturnType<typeof vi.fn> }).pin
  const unpin = (api as unknown as { unpin: ReturnType<typeof vi.fn> }).unpin
  const open = async (over = {}) => {
    getInfo.mockResolvedValue(fakePackage('slack', true, { installed: true, ...over }))
    render(<PackageDetailModal target={{ name: 'slack', isCask: true }} onClose={vi.fn()} />)
    await screen.findByText('slack')
  }

  it('pins a cask, naming it as a cask', async () => {
    await open({ pinned: false })
    fireEvent.click(screen.getByText('common.pin'))
    await waitFor(() => expect(pin).toHaveBeenCalledWith('slack', true))
  })

  it('unpins a cask, and says an app that updates itself may still update', async () => {
    await open({ pinned: true, autoUpdates: true })
    expect(screen.getByText('common.unpin').closest('button')?.getAttribute('title')).toBe('packageDetail.pinCaskNote')
    fireEvent.click(screen.getByText('common.unpin'))
    await waitFor(() => expect(unpin).toHaveBeenCalledWith('slack', true))
  })
})

describe('PackageDetailModal Brewfile button', () => {
  it('adds an installed package to the Brewfile', async () => {
    getInfo.mockResolvedValue(fakePackage('wget', false, { installed: true, tap: 'homebrew/core' }))
    render(<PackageDetailModal target={{ name: 'wget', isCask: false }} onClose={vi.fn()} />)
    fireEvent.click(await screen.findByLabelText('keptBrewfile.addToBrewfile'))
    await waitFor(() => expect(addToBrewfile).toHaveBeenCalledWith('wget', 'homebrew/core', false))
    expect(notify).toHaveBeenCalledWith('success', 'keptBrewfile.addedToast')
  })

  it('removes it when it is already listed', async () => {
    brewfileEntries.mockResolvedValue([{ kind: 'cask', name: 'thing' }])
    getInfo.mockResolvedValue(fakePackage('thing', true, { installed: true }))
    render(<PackageDetailModal target={{ name: 'thing', isCask: true }} onClose={vi.fn()} />)
    const button = await screen.findByLabelText('keptBrewfile.removeFromBrewfile')
    brewfileEntries.mockResolvedValue([])
    fireEvent.click(button)
    await waitFor(() => expect(removeFromBrewfile).toHaveBeenCalledWith('thing', true))
    expect(notify).toHaveBeenCalledWith('success', 'keptBrewfile.removedToast')
  })

  it('is not offered for a package that is not installed', async () => {
    getInfo.mockResolvedValue(fakePackage('wget', false, { installed: false }))
    render(<PackageDetailModal target={{ name: 'wget', isCask: false }} onClose={vi.fn()} />)
    await screen.findByText('packageDetail.tabOverview')
    expect(screen.queryByLabelText('keptBrewfile.addToBrewfile')).toBeNull()
  })

  it('reports a write that fails', async () => {
    addToBrewfile.mockRejectedValue('read-only')
    getInfo.mockResolvedValue(fakePackage('wget', false, { installed: true }))
    render(<PackageDetailModal target={{ name: 'wget', isCask: false }} onClose={vi.fn()} />)
    fireEvent.click(await screen.findByLabelText('keptBrewfile.addToBrewfile'))
    await waitFor(() => expect(notify).toHaveBeenCalledWith('error', 'read-only'))
  })
})

describe('deprecation card', () => {
  const dep = {
    disabled: false,
    reason: 'repo_archived',
    deprecatedOn: '2026-06-05',
    disableOn: '2099-06-05',
    replacement: 'openimageio',
    replacementIsCask: false,
  }
  const open = async (over: Partial<BrewPackage> = {}) => {
    getInfo.mockImplementation(async (name: string) =>
      name === 'openimageio'
        ? fakePackage('openimageio', false, { installed: false })
        : fakePackage('oiio', false, { deprecated: true, deprecation: dep, ...over })
    )
    render(<PackageDetailModal target={{ name: 'oiio', isCask: false }} onClose={vi.fn()} />)
    return screen.findByRole('status', { name: 'deprecation.titleDeprecated' })
  }

  it('says why, since when, when it gets disabled and what replaces it', async () => {
    const card = await open()
    expect(card.textContent).toContain('deprecation.reasonLine')
    expect(card.textContent).toContain('deprecation.deprecatedOn')
    expect(card.textContent).toContain('deprecation.willDisableOn')
    expect(card.textContent).toContain('openimageio')
  })

  it('has no card for a package that is not deprecated', async () => {
    getInfo.mockResolvedValue(fakePackage('wget', false))
    render(<PackageDetailModal target={{ name: 'wget', isCask: false }} onClose={vi.fn()} />)
    await screen.findByText('wget')
    expect(screen.queryByText('deprecation.titleDeprecated')).toBeNull()
  })

  it('titles a disabled package as disabled', async () => {
    getInfo.mockResolvedValue(fakePackage('gone', true, { disabled: true, deprecation: { ...dep, disabled: true } }))
    render(<PackageDetailModal target={{ name: 'gone', isCask: true }} onClose={vi.fn()} />)
    expect(await screen.findByRole('status', { name: 'deprecation.titleDisabled' })).toBeTruthy()
  })

  it('opens the replacement in the same dialog', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'openimageio' }))
    await waitFor(() => expect(getInfo).toHaveBeenCalledWith('openimageio', false))
  })

  it('asks, installs the replacement, then offers to uninstall the old package', async () => {
    await open()
    fireEvent.click(screen.getByText('deprecation.switchTo:openimageio'))
    await waitFor(() => expect(api.install).toHaveBeenCalledWith('openimageio', false))
    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(2))
    expect(confirmMock.mock.calls[0][0]).toMatchObject({ title: 'deprecation.switchConfirmTitle:openimageio' })
    expect(confirmMock.mock.calls[1][0]).toMatchObject({ title: 'deprecation.removeOldTitle:oiio', danger: true })
    await waitFor(() => expect(api.uninstall).toHaveBeenCalledWith('oiio', false, false, undefined))
  })

  it('keeps the old package when the user says to keep both', async () => {
    await open()
    confirmMock.mockResolvedValueOnce({ ok: true, checked: [] }).mockResolvedValueOnce({ ok: false, checked: [] })
    fireEvent.click(screen.getByText('deprecation.switchTo:openimageio'))
    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(2))
    expect(api.install).toHaveBeenCalledWith('openimageio', false)
    expect(api.uninstall).not.toHaveBeenCalled()
  })

  it('installs nothing when the first question is declined', async () => {
    await open()
    confirmMock.mockResolvedValueOnce({ ok: false, checked: [] })
    fireEvent.click(screen.getByText('deprecation.switchTo:openimageio'))
    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(1))
    expect(api.install).not.toHaveBeenCalled()
  })

  it('says to install the replacement when the old one is not installed, and asks nothing more', async () => {
    await open({ installed: false })
    fireEvent.click(screen.getByText('deprecation.installReplacement:openimageio'))
    await waitFor(() => expect(api.install).toHaveBeenCalledWith('openimageio', false))
    expect(confirmMock).toHaveBeenCalledTimes(1)
  })
})

describe('installing from the details', () => {
  const notInstalled = () => getInfo.mockResolvedValue(fakePackage('zbar', false, { installed: false }))

  it('shows what installing would download and take', async () => {
    notInstalled()
    render(<PackageDetailModal target={{ name: 'zbar', isCask: false }} onClose={() => {}} onChanged={() => {}} />)
    await screen.findByText(/installPreview.sizeLine(?!Loading)/)
    expect(previewInstall).toHaveBeenCalledWith('zbar', false)
  })

  it('has no size line for a package that is installed', async () => {
    getInfo.mockResolvedValue(fakePackage('zbar', false, { installed: true }))
    render(<PackageDetailModal target={{ name: 'zbar', isCask: false }} onClose={() => {}} onChanged={() => {}} />)
    await screen.findByText('common.uninstall')
    expect(previewInstall).not.toHaveBeenCalled()
  })

  it('asks the install preview first and installs when it is confirmed', async () => {
    notInstalled()
    render(<PackageDetailModal target={{ name: 'zbar', isCask: false }} onClose={() => {}} onChanged={() => {}} />)
    fireEvent.click(await screen.findByText('common.install'))
    await waitFor(() => expect(api.installWith).toHaveBeenCalledWith('zbar', false, []))
    expect(confirmInstallMock).toHaveBeenCalledWith('zbar', false)
  })

  it('installs nothing when the preview is cancelled', async () => {
    notInstalled()
    confirmInstallMock.mockResolvedValue(null)
    render(<PackageDetailModal target={{ name: 'zbar', isCask: false }} onClose={() => {}} onChanged={() => {}} />)
    fireEvent.click(await screen.findByText('common.install'))
    await waitFor(() => expect(confirmInstallMock).toHaveBeenCalled())
    expect(api.installWith).not.toHaveBeenCalled()
    expect((screen.getByText('common.install') as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('reinstalling from the details', () => {
  const installed = () => getInfo.mockResolvedValue(fakePackage('wget', false, { installed: true }))
  const reinstallButton = async () => screen.findByText('common.reinstall')

  it('asks for options first and reinstalls with the ones chosen', async () => {
    installed()
    confirmInstallMock.mockResolvedValue({ options: ['build-from-source'] })
    render(<PackageDetailModal target={{ name: 'wget', isCask: false }} onClose={() => {}} onChanged={() => {}} />)
    fireEvent.click(await reinstallButton())
    await waitFor(() => expect(api.reinstallWith).toHaveBeenCalledWith('wget', false, ['build-from-source']))
    expect(confirmInstallMock).toHaveBeenCalledWith('wget', false, 'reinstall')
  })

  it('reinstalls nothing when the confirm is cancelled', async () => {
    installed()
    confirmInstallMock.mockResolvedValue(null)
    render(<PackageDetailModal target={{ name: 'wget', isCask: false }} onClose={() => {}} onChanged={() => {}} />)
    fireEvent.click(await reinstallButton())
    await waitFor(() => expect(confirmInstallMock).toHaveBeenCalled())
    expect(api.reinstallWith).not.toHaveBeenCalled()
    expect((screen.getByText('common.reinstall') as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('Try it', () => {
  const open = async (name: string, isCask: boolean, over = {}) => {
    getInfo.mockResolvedValue(fakePackage(name, isCask, over))
    render(<PackageDetailModal target={{ name, isCask }} onClose={vi.fn()} />)
    await screen.findByText('common.install', {}, { timeout: 2000 }).catch(() => screen.findByText('common.uninstall'))
  }

  it('opens the panel for a formula, with whether it is installed', async () => {
    await open('jq', false, { installed: false })
    expect(screen.queryByTestId('try-dialog')).toBeNull()
    fireEvent.click(screen.getByText('tryTool.tryIt'))
    const dialog = await screen.findByTestId('try-dialog')
    expect(dialog.textContent).toContain('jq')
    expect(dialog.getAttribute('data-installed')).toBe('false')
  })

  it('says the formula is installed when it is, and goes away on close', async () => {
    await open('jq', false, { installed: true })
    fireEvent.click(screen.getByText('tryTool.tryIt'))
    expect((await screen.findByTestId('try-dialog')).getAttribute('data-installed')).toBe('true')
    fireEvent.click(screen.getByText('close-try'))
    await waitFor(() => expect(screen.queryByTestId('try-dialog')).toBeNull())
  })

  it('is not offered for a cask, or a disabled formula that is not installed', async () => {
    await open('firefox', true)
    expect(screen.queryByText('tryTool.tryIt')).toBeNull()
    cleanup()
    await open('gone', false, { installed: false, disabled: true })
    expect(screen.queryByText('tryTool.tryIt')).toBeNull()
  })
})

describe('PackageDetailModal when the tap is not trusted', () => {
  const refusal =
    'Error: Refusing to load formula hashicorp/tap/terraform from untrusted tap hashicorp/tap.\n' +
    'Run `brew trust --formula hashicorp/tap/terraform` or `brew trust hashicorp/tap` to trust it.'

  beforeEach(() => {
    vi.mocked(api.trustAdd).mockClear()
  })

  it('offers to trust just that formula, or its whole tap', async () => {
    getInfo.mockRejectedValueOnce(new Error(refusal))
    render(<PackageDetailModal target={{ name: 'hashicorp/tap/terraform', isCask: false }} onClose={vi.fn()} />)
    expect(await screen.findByText('security.trust.refused')).toBeTruthy()
    expect(screen.getByText('security.trust.trustWholeTap')).toBeTruthy()
    expect(screen.getByText('security.trust.trustNamed')).toBeTruthy()
  })

  it('trusts the formula after asking, then loads it again', async () => {
    getInfo.mockRejectedValueOnce(new Error(refusal))
    getInfo.mockResolvedValue(fakePackage('terraform', false))
    render(<PackageDetailModal target={{ name: 'hashicorp/tap/terraform', isCask: false }} onClose={vi.fn()} />)
    fireEvent.click(await screen.findByText('security.trust.trustNamed'))
    await waitFor(() => expect(api.trustAdd).toHaveBeenCalledWith('formula', 'hashicorp/tap/terraform'))
    expect(confirmMock).toHaveBeenCalled()
    await waitFor(() => expect(getInfo).toHaveBeenCalledTimes(2))
  })
})

describe('Commands', () => {
  const open = async (name: string, isCask: boolean, over = {}) => {
    getInfo.mockResolvedValue(fakePackage(name, isCask, over))
    render(<PackageDetailModal target={{ name, isCask }} onClose={vi.fn()} />)
    await screen.findByText('common.install', {}, { timeout: 2000 }).catch(() => screen.findByText('common.uninstall'))
  }

  it('lists the commands of an installed formula and opens Try it on the one chosen', async () => {
    await open('ripgrep', false, { installed: true })
    expect(screen.getByTestId('commands-panel').getAttribute('data-name')).toBe('ripgrep')
    fireEvent.click(screen.getByText('try-rg'))
    expect((await screen.findByTestId('try-dialog')).getAttribute('data-command')).toBe('rg')
    fireEvent.click(screen.getByText('close-try'))
    await waitFor(() => expect(screen.queryByTestId('try-dialog')).toBeNull())
    // The main Try it button starts from the formula's own program again.
    fireEvent.click(screen.getByText('tryTool.tryIt'))
    expect((await screen.findByTestId('try-dialog')).getAttribute('data-command')).toBe('')
  })

  it('is not shown for a formula that is not installed, or a cask', async () => {
    await open('jq', false, { installed: false })
    expect(screen.queryByTestId('commands-panel')).toBeNull()
    cleanup()
    await open('firefox', true, { installed: true })
    expect(screen.queryByTestId('commands-panel')).toBeNull()
  })
})
