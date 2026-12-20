// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import type { Tap } from '../lib/api'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts?.name ? `${key}:${String(opts.name)}` : key),
  }),
}))

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(),
  bump: vi.fn(),
  jobs: [] as unknown[],
  status: 'success',
  taps: vi.fn(),
  tapAdd: vi.fn(),
  tapRemove: vi.fn(),
  tapRemoveForce: vi.fn(),
  tapTrust: vi.fn(),
  tapUntrust: vi.fn(),
}))

vi.mock('../context/JobsContext', async () => {
  const { signal } = await import('@preact/signals')
  const jobsSignal = signal<unknown[]>([])
  return {
    jobsSignal,
    selectedJobIdSignal: signal(null),
    useJobs: () => ({
      jobs: jobsSignal.value,
      activeCount: 0,
      consoleOpen: true,
      runAction: async (action: () => Promise<string>) => {
        await action()
        return { status: mocks.status, error: 'exit status 1' }
      },
    }),
  }
})
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => mocks.confirm }))
vi.mock('../context/RefreshSignal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../context/RefreshSignal')>()),
  bump: mocks.bump,
}))
vi.mock('../lib/api', () => ({ api: mocks }))

import JobConsole from '../components/JobConsole'
import { jobsSignal } from '../context/JobsContext'
import { tapsSignal } from '../context/TapsSignal'
import Taps from './Taps'

function tap(name: string, trust: string): Tap {
  return {
    name,
    trust,
    remote: `https://github.com/${name}`,
    formulaCount: 1,
    caskCount: 2,
    lastCommit: 'today',
  } as Tap
}

const official = tap('homebrew/core', 'official')
const trusted = tap('dakilloth/mead', 'trusted')
const untrusted = tap('hashicorp/tap', 'untrusted')

beforeEach(() => {
  mocks.status = 'success'
  mocks.confirm.mockResolvedValue({ ok: true, checked: [] })
  mocks.taps.mockResolvedValue([official, trusted, untrusted])
  tapsSignal.value = { taps: [], loading: true, error: null }
  jobsSignal.value = []
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('Taps', () => {
  it('labels each tap, and offers trust only where it applies', async () => {
    render(<Taps />)
    await screen.findByText('hashicorp/tap')
    expect(screen.getAllByText('taps.badgeOfficial')).toHaveLength(1)
    expect(screen.getAllByText('taps.badgeTrusted')).toHaveLength(1)
    expect(screen.getAllByText('taps.badgeUntrusted')).toHaveLength(1)
    expect(screen.getAllByText('taps.trustButton')).toHaveLength(1)
    expect(screen.getAllByText('taps.untrustButton')).toHaveLength(1)
  })

  it('shows no trust controls on a Homebrew without tap trust', async () => {
    mocks.taps.mockResolvedValue([tap('a/b', '')])
    render(<Taps />)
    await screen.findByText('a/b')
    expect(screen.queryByText(/badge|trustButton/)).toBeNull()
  })

  it('trusts a tap after asking', async () => {
    render(<Taps />)
    fireEvent.click(await screen.findByText('taps.trustButton'))
    await waitFor(() => expect(mocks.tapTrust).toHaveBeenCalledWith('hashicorp/tap'))
    expect(mocks.confirm.mock.calls[0][0].body).toBe('taps.confirmTrustBody')
    await waitFor(() => expect(mocks.bump).toHaveBeenCalled())
  })

  it('does nothing when the user says not now', async () => {
    mocks.confirm.mockResolvedValue({ ok: false, checked: [] })
    render(<Taps />)
    fireEvent.click(await screen.findByText('taps.trustButton'))
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalled())
    expect(mocks.tapTrust).not.toHaveBeenCalled()
  })

  it('stops trusting a tap after asking', async () => {
    render(<Taps />)
    fireEvent.click(await screen.findByText('taps.untrustButton'))
    await waitFor(() => expect(mocks.tapUntrust).toHaveBeenCalledWith('dakilloth/mead'))
  })

  it('offers to trust a tap that was just added, under the name Homebrew gave it', async () => {
    mocks.taps.mockResolvedValue([trusted])
    render(<Taps />)
    await screen.findByText('dakilloth/mead')
    fireEvent.change(screen.getByPlaceholderText('taps.addPlaceholder'), {
      target: { value: 'HashiCorp/homebrew-tap' },
    })
    mocks.taps.mockResolvedValue([trusted, untrusted])
    fireEvent.click(screen.getByText('taps.addButton'))
    await waitFor(() => expect(mocks.tapTrust).toHaveBeenCalledWith('hashicorp/tap'))
    expect(mocks.tapAdd).toHaveBeenCalledWith('HashiCorp/homebrew-tap')
  })

  it('keeps the typed name and asks nothing when adding fails', async () => {
    mocks.status = 'error'
    render(<Taps />)
    await screen.findByText('hashicorp/tap')
    const input = screen.getByPlaceholderText<HTMLInputElement>('taps.addPlaceholder')
    fireEvent.change(input, { target: { value: 'no/such' } })
    fireEvent.click(screen.getByText('taps.addButton'))
    await waitFor(() => expect(mocks.taps).toHaveBeenCalledTimes(2))
    expect(input.value).toBe('no/such')
    expect(mocks.confirm).not.toHaveBeenCalled()
  })

  it('expands to show the details it already has', async () => {
    render(<Taps />)
    fireEvent.click(await screen.findByText('hashicorp/tap'))
    expect(screen.getByText('https://github.com/hashicorp/tap')).toBeTruthy()
    fireEvent.click(screen.getByText('hashicorp/tap'))
    expect(screen.queryByText('https://github.com/hashicorp/tap')).toBeNull()
  })

  it('offers a forced removal when removing fails', async () => {
    mocks.status = 'error'
    render(<Taps />)
    await screen.findByText('hashicorp/tap')
    fireEvent.click(screen.getAllByTitle('taps.untapTooltip')[2])
    fireEvent.click(await screen.findByText('taps.forceUntap'))
    await waitFor(() => expect(mocks.tapRemoveForce).toHaveBeenCalledWith('hashicorp/tap'))
  })

  it('shows an error with a retry', async () => {
    mocks.taps.mockRejectedValueOnce(new Error('brew broke'))
    render(<Taps />)
    await screen.findByText(/brew broke/)
    fireEvent.click(screen.getByText('common.tryAgain'))
    await screen.findByText('hashicorp/tap')
  })
})

describe('JobConsole', () => {
  const refused = {
    id: '1',
    title: 'Install x',
    status: 'error',
    startedAt: 0,
    lines: [{ stream: 'stderr', text: 'Error: Refusing to load cask x from untrusted tap hashicorp/tap.' }],
  }

  it('offers to trust the tap that blocked a job, then stops offering', async () => {
    jobsSignal.value = [refused] as never
    render(<JobConsole />)
    mocks.taps.mockResolvedValue([tap('hashicorp/tap', 'trusted')])
    fireEvent.click(screen.getByText('taps.trustNamed:hashicorp/tap'))
    await waitFor(() => expect(mocks.tapTrust).toHaveBeenCalledWith('hashicorp/tap'))
    await waitFor(() => expect(screen.queryByText('taps.trustNamed:hashicorp/tap')).toBeNull())
  })

  it('says nothing about trust for other failures', () => {
    jobsSignal.value = [{ ...refused, lines: [{ stream: 'stderr', text: 'Error: no space left' }] }] as never
    render(<JobConsole />)
    expect(screen.queryByText('taps.untrustedNotice')).toBeNull()
  })
})
