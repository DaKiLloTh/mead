// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/preact'
import type { DiscoverResult, SearchResult } from '../lib/api'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
    i18n: { language: 'en' },
  }),
}))

const runAction = vi.fn()
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ runAction, notify: vi.fn() }) }))
vi.mock('../components/PackageDetailModal', () => ({ default: () => null }))
vi.mock('../context/RefreshSignal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../context/RefreshSignal')>()),
  bump: vi.fn(),
}))

const discoverMock = vi.fn()
const enabledMock = vi.fn()
const setEnabledMock = vi.fn()
const installMock = vi.fn()
const confirmInstallMock = vi.fn()
vi.mock('../context/InstallPreviewSignal', () => ({
  confirmInstall: (...a: unknown[]) => confirmInstallMock(...a),
}))
vi.mock('../lib/api', () => ({
  api: {
    discover: (kind: string) => discoverMock(kind),
    discoverEnabled: () => enabledMock(),
    setDiscoverEnabled: (on: boolean) => setEnabledMock(on),
    listInstalled: async () => [{ name: 'jq', isCask: false }],
    installWith: (...a: unknown[]) => installMock(...a),
  },
}))

function item(name: string, isCask = false, extra: Partial<SearchResult> = {}): SearchResult {
  return {
    name,
    isCask,
    desc: '',
    homepage: '',
    version: '',
    tap: 'homebrew/core',
    deprecated: false,
    disabled: false,
    autoUpdates: false,
    installs: 100,
    growth: 0,
    ...extra,
  }
}
const popular: DiscoverResult = {
  items: [item('wget'), item('jq'), item('firefox', true)],
  stale: false,
  fetchedAt: '2026-12-27T00:00:00Z',
}
const trending: DiscoverResult = { items: [item('risingtool', false, { growth: 300 })], stale: false, fetchedAt: '' }

describe('Discover', () => {
  beforeEach(() => {
    discoverMock.mockReset()
    discoverMock.mockImplementation(async (kind: string) => (kind === 'popular' ? popular : trending))
    enabledMock.mockReset()
    enabledMock.mockResolvedValue(true)
    setEnabledMock.mockReset()
    setEnabledMock.mockResolvedValue(null)
    installMock.mockReset()
    confirmInstallMock.mockReset().mockResolvedValue({ options: [] })
    runAction.mockReset()
    runAction.mockImplementation(async (fn: () => Promise<string>) => {
      await fn()
      return { status: 'success' }
    })
  })
  afterEach(cleanup)

  it('lists popular packages, marks installed ones and fetches each tab once', async () => {
    const Discover = (await import('./Discover')).default
    render(<Discover />)
    expect(await screen.findByText('wget')).toBeTruthy()
    expect(screen.getByText('common.badgeInstalled')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'discover.tabTrending' }))
    expect(await screen.findByText('risingtool')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'discover.tabPopular' }))
    expect(await screen.findByText('wget')).toBeTruthy()
    expect(discoverMock.mock.calls.map((c) => c[0])).toEqual(['popular', 'trending'])
  })

  it('filters by type', async () => {
    const Discover = (await import('./Discover')).default
    render(<Discover />)
    await screen.findByText('wget')
    fireEvent.click(screen.getByRole('tab', { name: 'discover.kindCasks' }))
    expect(screen.queryByText('wget')).toBeNull()
    expect(screen.getByText('firefox')).toBeTruthy()
  })

  it('installs through the shared job runner', async () => {
    const Discover = (await import('./Discover')).default
    render(<Discover />)
    await screen.findByText('wget')
    fireEvent.click(screen.getAllByText('common.install')[0])
    await waitFor(() => expect(installMock).toHaveBeenCalledWith('wget', false, []))
    expect(confirmInstallMock).toHaveBeenCalledWith('wget', false)
    expect(runAction).toHaveBeenCalledTimes(1)
  })

  it('installs with the options that were chosen in the confirm', async () => {
    confirmInstallMock.mockResolvedValue({ options: ['build-from-source', 'verbose'] })
    const Discover = (await import('./Discover')).default
    render(<Discover />)
    await screen.findByText('wget')
    fireEvent.click(screen.getAllByText('common.install')[0])
    await waitFor(() => expect(installMock).toHaveBeenCalledWith('wget', false, ['build-from-source', 'verbose']))
  })

  it('installs nothing when the install preview is cancelled', async () => {
    confirmInstallMock.mockResolvedValue(null)
    const Discover = (await import('./Discover')).default
    render(<Discover />)
    await screen.findByText('wget')
    fireEvent.click(screen.getAllByText('common.install')[0])
    await waitFor(() => expect(confirmInstallMock).toHaveBeenCalledWith('wget', false))
    expect(installMock).not.toHaveBeenCalled()
    expect(runAction).not.toHaveBeenCalled()
  })

  it('shows an error with retry when offline, then recovers', async () => {
    discoverMock.mockRejectedValueOnce('no network')
    const Discover = (await import('./Discover')).default
    render(<Discover />)
    expect(await screen.findByText('discover.offlineTitle')).toBeTruthy()
    fireEvent.click(screen.getByText('common.tryAgain'))
    expect(await screen.findByText('wget')).toBeTruthy()
    expect(screen.queryByText('discover.offlineTitle')).toBeNull()
  })

  it('warns when showing a stale copy', async () => {
    discoverMock.mockResolvedValue({ ...popular, stale: true })
    const Discover = (await import('./Discover')).default
    render(<Discover />)
    expect((await screen.findByRole('status')).textContent).toContain('discover.stale')
  })

  it('does not fetch while turned off, and fetches after turning on', async () => {
    enabledMock.mockResolvedValue(false)
    const Discover = (await import('./Discover')).default
    render(<Discover />)
    fireEvent.click(await screen.findByText('discover.turnOn'))
    expect(await screen.findByText('wget')).toBeTruthy()
    expect(setEnabledMock).toHaveBeenCalledWith(true)
    expect(discoverMock).toHaveBeenCalledTimes(1)
  })

  it('shows the real error and stays off when turning on fails to save', async () => {
    enabledMock.mockResolvedValue(false)
    setEnabledMock.mockRejectedValue(new Error('disk is full'))
    const Discover = (await import('./Discover')).default
    render(<Discover />)
    fireEvent.click(await screen.findByText('discover.turnOn'))
    expect(await screen.findByText(/disk is full/)).toBeTruthy()
    expect(screen.getByText('discover.turnOn')).toBeTruthy()
    expect(discoverMock).not.toHaveBeenCalled()
  })

  it('fetches once per tab when switching quickly, and keeps loading until the last one lands', async () => {
    const pending: Record<string, (r: DiscoverResult) => void> = {}
    discoverMock.mockImplementation((kind: string) => new Promise<DiscoverResult>((res) => (pending[kind] = res)))
    const Discover = (await import('./Discover')).default
    render(<Discover />)
    await waitFor(() => expect(discoverMock).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('tab', { name: 'discover.tabTrending' }))
    fireEvent.click(screen.getByRole('tab', { name: 'discover.tabPopular' }))
    fireEvent.click(screen.getByRole('tab', { name: 'discover.tabTrending' }))
    fireEvent.click(screen.getByRole('tab', { name: 'discover.tabPopular' }))
    await waitFor(() => expect(discoverMock).toHaveBeenCalledTimes(2))
    expect(discoverMock.mock.calls.map((c) => c[0])).toEqual(['popular', 'trending'])
    // Trending lands first; Popular (the tab shown) is still loading.
    pending.trending(trending)
    await waitFor(() => expect(screen.getByText('discover.loading')).toBeTruthy())
    pending.popular(popular)
    expect(await screen.findByText('wget')).toBeTruthy()
    expect(screen.queryByText('discover.loading')).toBeNull()
    expect(discoverMock).toHaveBeenCalledTimes(2)
  })

  it('never fetches when off', async () => {
    enabledMock.mockResolvedValue(false)
    const Discover = (await import('./Discover')).default
    render(<Discover />)
    await screen.findByText('discover.disabled')
    expect(discoverMock).not.toHaveBeenCalled()
  })
})
