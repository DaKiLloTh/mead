// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { fakeCaskPreview, fakeInstallPreview, previewItem } from '../test/installPreviewFixtures'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts && Object.keys(opts).length ? `${key}:${Object.values(opts).join('|')}` : key,
  }),
}))
const { api } = vi.hoisted(() => ({
  api: { previewInstall: vi.fn(), previewInstallVulns: vi.fn(), cancelInstallPreview: vi.fn() },
}))
vi.mock('../lib/api', () => ({ api }))

import { InstallPreviewDialog, InstallPreviewHost, InstallSizeLine } from './InstallPreview'
import { confirmInstall, forgetInstallPreviews, pendingInstall } from '../context/InstallPreviewSignal'

const onCancel = vi.fn()
const onInstall = vi.fn()
const show = (name = 'zbar', isCask = false) =>
  render(<InstallPreviewDialog name={name} isCask={isCask} onCancel={onCancel} onInstall={onInstall} />)
const installButton = () => screen.getByText('common.install') as HTMLButtonElement

beforeEach(() => {
  cleanup()
  vi.resetAllMocks()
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

describe('InstallPreviewHost', () => {
  it('draws nothing until an install waits, then answers it', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    const { container } = render(<InstallPreviewHost />)
    expect(container.querySelector('dialog')).toBeNull()
    let asked: Promise<boolean> = Promise.resolve(false)
    act(() => {
      asked = confirmInstall('zbar', false)
    })
    await screen.findByText('liblqr')
    fireEvent.click(installButton())
    await expect(asked).resolves.toBe(true)
    await waitFor(() => expect(container.querySelector('dialog')).toBeNull())
  })

  it('answers no on cancel', async () => {
    api.previewInstall.mockResolvedValue(fakeInstallPreview())
    render(<InstallPreviewHost />)
    let asked: Promise<boolean> = Promise.resolve(true)
    act(() => {
      asked = confirmInstall('zbar', false)
    })
    await screen.findByText('liblqr')
    fireEvent.click(screen.getByText('common.cancel'))
    await expect(asked).resolves.toBe(false)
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
