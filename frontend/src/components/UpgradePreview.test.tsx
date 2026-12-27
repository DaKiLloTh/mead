// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, opts?: { size?: string }) => (opts ? `${key}:${opts.size}` : key) }),
}))
const { api } = vi.hoisted(() => ({ api: { previewUpgradeAll: vi.fn(), cancelUpgradePreview: vi.fn() } }))
vi.mock('../lib/api', () => ({ api }))

import UpgradePreview from './UpgradePreview'

const node = { name: 'node', from: '24.1', to: '24.2', size: '19MB', snoozed: false }
const icu = { name: 'icu4c', from: '78.1', to: '78.2', size: '', snoozed: true }
const onClose = vi.fn()
const onUpgrade = vi.fn()
const off = { autoUpdates: false, latest: false }
const show = (greedy = off) => render(<UpgradePreview greedy={greedy} onClose={onClose} onUpgrade={onUpgrade} />)
const upgrade = () => screen.getByText('common.upgrade') as HTMLButtonElement

beforeEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('UpgradePreview', () => {
  it('lists the packages, what else they need and the download size', async () => {
    api.previewUpgradeAll.mockResolvedValue({ packages: [node], needed: [icu], download: '19MB', raw: '' })
    const { container, unmount } = show({ autoUpdates: true, latest: true })
    await screen.findByText('node')
    expect(api.previewUpgradeAll).toHaveBeenCalledWith({ autoUpdates: true, latest: true })
    const [asked, needed] = [...container.querySelectorAll('table')].map((el) => el.textContent)
    expect(asked).toBe('node24.1 → 24.219MB')
    expect(needed).toContain('icu4cupdates.previewSnoozed')
    screen.getByText('updates.previewDownload:19MB')
    fireEvent.click(upgrade())
    expect(onUpgrade).toHaveBeenCalledOnce()
    unmount()
    expect(api.cancelUpgradePreview).not.toHaveBeenCalled()
  })

  it('leaves out the second list when nothing else is needed', async () => {
    api.previewUpgradeAll.mockResolvedValue({ packages: [node], needed: [], download: '', raw: '' })
    show()
    await screen.findByText('node')
    expect(screen.queryByText('updates.previewNeeded')).toBeNull()
    expect(screen.queryByText(/previewDownload/)).toBeNull()
  })

  it('can be cancelled while Homebrew is still working', async () => {
    api.previewUpgradeAll.mockReturnValue(new Promise(() => {}))
    const { unmount } = show()
    screen.getByText('updates.previewWorking')
    expect(upgrade().disabled).toBe(true)
    fireEvent.click(screen.getByText('common.cancel'))
    expect(onClose).toHaveBeenCalledOnce()
    unmount()
    await waitFor(() => expect(api.cancelUpgradePreview).toHaveBeenCalledOnce())
  })

  it('opens as a modal and cancels on Escape', async () => {
    api.previewUpgradeAll.mockReturnValue(new Promise(() => {}))
    const { container } = show()
    const dialog = container.querySelector('dialog')!
    expect(dialog.open).toBe(true)
    const cancel = new Event('cancel', { cancelable: true })
    fireEvent(dialog, cancel)
    expect(cancel.defaultPrevented).toBe(true)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it("shows Homebrew's own text when the plan can't be read", async () => {
    api.previewUpgradeAll.mockResolvedValue({ packages: [], needed: [], download: '', raw: 'Upgrading soon: node' })
    show()
    await screen.findByText('Upgrading soon: node')
    expect(upgrade().disabled).toBe(false)
  })

  it('shows an error and keeps Upgrade disabled', async () => {
    api.previewUpgradeAll.mockRejectedValue('no network')
    show()
    await waitFor(() => screen.getByText('no network'))
    expect(upgrade().disabled).toBe(true)
  })
})
