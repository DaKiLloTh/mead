// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import type { Tap, TrustList } from '../lib/api'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      const extra = opts ? Object.values(opts).join('|') : ''
      return extra ? `${key}:${extra}` : key
    },
    i18n: { language: 'en' },
  }),
}))

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(),
  bump: vi.fn(),
  status: 'success',
  listTrust: vi.fn(),
  trustAdd: vi.fn(),
  trustRemove: vi.fn(),
  tapTrust: vi.fn(),
  tapUntrust: vi.fn(),
  taps: vi.fn(),
}))

vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({
    runAction: async (action: () => Promise<string>) => {
      await action()
      return { status: mocks.status, error: 'exit status 1', lines: [] }
    },
  }),
}))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => mocks.confirm }))
vi.mock('../context/RefreshSignal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../context/RefreshSignal')>()),
  bump: mocks.bump,
}))
vi.mock('../lib/api', () => ({ api: mocks }))

import { tapsSignal } from '../context/TapsSignal'
import { trustSignal } from '../context/TrustSignal'
import TrustTab from './TrustTab'

const tap = (name: string, trust: string): Tap =>
  ({ name, trust, remote: `https://github.com/${name}`, formulaCount: 3, caskCount: 1, lastCommit: 'today' }) as Tap

const list = (): TrustList =>
  ({
    supported: true,
    entries: [
      {
        kind: 'tap',
        name: 'dakilloth/mead',
        tap: 'dakilloth/mead',
        item: '',
        byRemote: false,
        trustedAt: '2026-12-10T09:30:00Z',
      },
      { kind: 'formula', name: 'hashicorp/tap/terraform', tap: 'hashicorp/tap', item: 'terraform', byRemote: false },
      { kind: 'cask', name: 'acme/tools/console', tap: 'acme/tools', item: 'console', byRemote: false },
      { kind: 'command', name: 'acme/tools/deploy', tap: 'acme/tools', item: 'deploy', byRemote: false },
      { kind: 'tap', name: 'github.com/x/homebrew-odd', tap: 'github.com/x/homebrew-odd', item: '', byRemote: true },
    ],
  }) as TrustList

beforeEach(() => {
  mocks.status = 'success'
  mocks.listTrust.mockResolvedValue(list())
  mocks.taps.mockResolvedValue([tap('homebrew/core', 'official'), tap('dakilloth/mead', 'trusted')])
  mocks.confirm.mockResolvedValue({ ok: true, checked: [] })
  trustSignal.value = { list: null, loading: true, error: null }
  tapsSignal.value = { taps: [], loading: true, error: null }
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('TrustTab', () => {
  it('lists everything trusted with its kind, what it allows and when', async () => {
    render(<TrustTab />)
    const row = (await screen.findByText('hashicorp/tap/terraform')).closest('tr')!
    // Once as a column, and once beside the name for a narrow table.
    expect(within(row).getAllByText('security.trust.kind.formula')).toHaveLength(2)
    expect(within(row).getAllByText(/security.trust.allows.formula:hashicorp\/tap\|terraform/).length).toBeGreaterThan(
      0
    )
    expect(screen.getAllByRole('row')).toHaveLength(6) // header and five entries
    // Only what mead trusted has a date.
    expect(
      within(screen.getByText('dakilloth/mead').closest('tr')!).queryByText('security.trust.notRecorded')
    ).toBeNull()
    expect(within(row).getByText('security.trust.notRecorded')).toBeTruthy()
    expect(
      within(screen.getByText('github.com/x/homebrew-odd').closest('tr')!).getByText('security.trust.byRemote')
    ).toBeTruthy()
  })

  it('says nothing is waiting when every tap is official or trusted', async () => {
    render(<TrustTab />)
    await screen.findByText('hashicorp/tap/terraform')
    expect(await screen.findByText(/security.trust.bannerOk/)).toBeTruthy()
    expect(screen.queryByText('security.trust.waitingHeading')).toBeNull()
  })

  it('does not say nothing is waiting before the taps have loaded', async () => {
    mocks.taps.mockReturnValue(new Promise(() => {}))
    render(<TrustTab />)
    await screen.findByText('hashicorp/tap/terraform')
    expect(screen.getByText('security.trust.bannerChecking')).toBeTruthy()
    expect(screen.queryByText(/security.trust.bannerOk/)).toBeNull()
  })

  it('lists untrusted taps as waiting, and trusts one after asking', async () => {
    mocks.taps.mockResolvedValue([tap('homebrew/core', 'official'), tap('hashicorp/tap', 'untrusted')])
    render(<TrustTab />)
    expect(await screen.findByText('security.trust.waitingHeading')).toBeTruthy()
    expect(screen.getByText(/security.trust.bannerWaiting:1/)).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: /security.trust.trustNamed:hashicorp\/tap/ }))
    await waitFor(() => expect(mocks.tapTrust).toHaveBeenCalledWith('hashicorp/tap'))
    // A tap goes through the same confirm as the Taps page, which names its address.
    expect(mocks.confirm.mock.calls[0][0].body).toContain('https://github.com/hashicorp/tap')
    await waitFor(() => expect(mocks.bump).toHaveBeenCalled())
  })

  it('stops trusting a formula only after a confirm that says nothing is uninstalled', async () => {
    render(<TrustTab />)
    fireEvent.click(await screen.findByRole('button', { name: 'security.trust.revokeNamed:hashicorp/tap/terraform' }))
    await waitFor(() => expect(mocks.trustRemove).toHaveBeenCalledWith('formula', 'hashicorp/tap/terraform'))
    const asked = mocks.confirm.mock.calls[0][0]
    expect(asked.title).toBe('security.trust.confirmUntrustTitle:hashicorp/tap/terraform')
    expect(asked.body).toBe('security.trust.confirmUntrustBody:hashicorp/tap')
    expect(asked.danger).toBe(true)
    await waitFor(() => expect(mocks.bump).toHaveBeenCalled())
  })

  it('stops trusting a tap with the warning that its single entries go too', async () => {
    render(<TrustTab />)
    fireEvent.click(await screen.findByRole('button', { name: 'security.trust.revokeNamed:dakilloth/mead' }))
    await waitFor(() => expect(mocks.tapUntrust).toHaveBeenCalledWith('dakilloth/mead'))
    expect(mocks.confirm.mock.calls[0][0].body).toBe('security.trust.confirmUntrustTapBody')
    expect(mocks.trustRemove).not.toHaveBeenCalled()
  })

  it('changes nothing when the user cancels', async () => {
    mocks.confirm.mockResolvedValue({ ok: false, checked: [] })
    render(<TrustTab />)
    fireEvent.click(await screen.findByRole('button', { name: 'security.trust.revokeNamed:acme/tools/console' }))
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalled())
    expect(mocks.trustRemove).not.toHaveBeenCalled()
    expect(mocks.bump).not.toHaveBeenCalled()
  })

  it('does not bump when the job failed, and reads the list again', async () => {
    mocks.status = 'error'
    render(<TrustTab />)
    fireEvent.click(await screen.findByRole('button', { name: 'security.trust.revokeNamed:acme/tools/deploy' }))
    await waitFor(() => expect(mocks.trustRemove).toHaveBeenCalledWith('command', 'acme/tools/deploy'))
    await waitFor(() => expect(mocks.listTrust).toHaveBeenCalledTimes(2))
    expect(mocks.bump).not.toHaveBeenCalled()
  })

  it('shows an empty message when nothing is trusted', async () => {
    mocks.listTrust.mockResolvedValue({ supported: true, entries: [] })
    render(<TrustTab />)
    expect(await screen.findByText('security.trust.empty')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('explains a Homebrew without a trust list', async () => {
    mocks.listTrust.mockResolvedValue({ supported: false, entries: [] })
    render(<TrustTab />)
    expect(await screen.findByText('security.trust.unsupported')).toBeTruthy()
  })

  it('shows an error with a retry', async () => {
    mocks.listTrust.mockRejectedValueOnce(new Error('trust.json is insecure'))
    render(<TrustTab />)
    await screen.findByText(/trust.json is insecure/)
    fireEvent.click(screen.getByText('common.tryAgain'))
    await screen.findByText('hashicorp/tap/terraform')
  })
})
