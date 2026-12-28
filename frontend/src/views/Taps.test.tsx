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
  output: '',
  checkTapUrl: vi.fn(),
  tapAddFrom: vi.fn(),
  taps: vi.fn(),
  tapAdd: vi.fn(),
  tapRemove: vi.fn(),
  tapRemoveForce: vi.fn(),
  tapTrust: vi.fn(),
  tapUntrust: vi.fn(),
  trustAdd: vi.fn(),
  listTrust: vi.fn(),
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
        return { status: mocks.status, error: 'exit status 1', lines: [{ stream: 'stderr', text: mocks.output }] }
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
import { trustSignal } from '../context/TrustSignal'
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
  mocks.output = ''
  mocks.checkTapUrl.mockResolvedValue('')
  mocks.confirm.mockResolvedValue({ ok: true, checked: [] })
  mocks.taps.mockResolvedValue([official, trusted, untrusted])
  tapsSignal.value = { taps: [], loading: true, error: null }
  jobsSignal.value = []
  trustSignal.value = { list: null, loading: true, error: null }
  mocks.listTrust.mockResolvedValue({ supported: true, entries: [] })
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
    expect(mocks.confirm.mock.calls[0][0].body).toBe('https://github.com/hashicorp/tap\n\ntaps.confirmTrustBody')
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
    fireEvent.input(screen.getByPlaceholderText('taps.addPlaceholder'), {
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
    fireEvent.input(input, { target: { value: 'no/such' } })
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

describe('adding a tap from an address', () => {
  const gitlab = 'https://gitlab.com/acme/tools.git'

  async function add(name: string, address: string) {
    render(<Taps />)
    await screen.findByText('hashicorp/tap')
    fireEvent.input(screen.getByPlaceholderText('taps.addPlaceholder'), { target: { value: name } })
    fireEvent.click(screen.getByLabelText('taps.addressToggle'))
    fireEvent.input(await screen.findByLabelText('taps.addressLabel'), { target: { value: address } })
    const button = screen.getByText<HTMLButtonElement>('taps.addButton')
    await waitFor(() => expect(button.disabled).toBe(false))
    fireEvent.click(button)
  }

  it('adds it, and shows the address when asking about trust', async () => {
    const added = { ...tap('acme/tools', 'untrusted'), remote: gitlab }
    mocks.tapAddFrom.mockImplementation(() => mocks.taps.mockResolvedValue([untrusted, added]))
    await add('acme/tools', ` ${gitlab} `)
    await waitFor(() => expect(mocks.tapTrust).toHaveBeenCalledWith('acme/tools'))
    expect(mocks.tapAddFrom).toHaveBeenCalledExactlyOnceWith('acme/tools', gitlab, false)
    expect(mocks.confirm).toHaveBeenCalledOnce()
    expect(mocks.confirm.mock.calls[0][0].body).toContain(gitlab)
    expect(screen.queryByLabelText('taps.addressLabel')).toBeNull()
  })

  it.each([
    ['invalid', 'taps.addressInvalid'],
    ['password', 'taps.addressPassword'],
  ])('says why an address is refused (%s) without running brew', async (reason, message) => {
    mocks.checkTapUrl.mockResolvedValue(reason)
    await add('acme/tools', 'nope')
    await screen.findByText(message)
    expect(mocks.tapAddFrom).not.toHaveBeenCalled()
  })

  it('warns about http', async () => {
    await add('acme/tools', 'http://example.com/tools.git')
    expect(screen.getByText('taps.addressHttp')).toBeTruthy()
  })

  it('asks before changing the address of a tap, then asks about trust again', async () => {
    mocks.tapAddFrom.mockImplementation(() => mocks.taps.mockResolvedValue([{ ...untrusted, remote: gitlab }]))
    await add('HashiCorp/homebrew-tap', gitlab)
    await waitFor(() => expect(mocks.tapTrust).toHaveBeenCalledWith('hashicorp/tap'))
    expect(mocks.tapAddFrom).toHaveBeenCalledWith('HashiCorp/homebrew-tap', gitlab, true)
    expect(mocks.confirm.mock.calls[0][0].title).toBe('taps.confirmAddressTitle:hashicorp/tap')
  })

  it('leaves the address alone when the answer is no', async () => {
    mocks.confirm.mockResolvedValue({ ok: false, checked: [] })
    await add('hashicorp/tap', gitlab)
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalled())
    expect(mocks.tapAddFrom).not.toHaveBeenCalled()
  })

  it('explains a failed sign in and keeps what was typed', async () => {
    mocks.status = 'error'
    mocks.output = 'git@gitlab.com: Permission denied (publickey).'
    await add('acme/tools', 'git@gitlab.com:acme/tools.git')
    await screen.findByText('taps.addressSignIn')
    expect(screen.getByLabelText<HTMLInputElement>('taps.addressLabel').value).toBe('git@gitlab.com:acme/tools.git')
  })

  it('shows an ssh address as plain text', async () => {
    mocks.taps.mockResolvedValue([{ ...untrusted, remote: 'git@gitlab.com:acme/tools.git' }])
    render(<Taps />)
    fireEvent.click(await screen.findByText('hashicorp/tap'))
    expect((await screen.findByText('git@gitlab.com:acme/tools.git')).closest('a')).toBeNull()
  })
})

describe('JobConsole', () => {
  const refused = {
    id: '1',
    title: 'Install x',
    status: 'error',
    startedAt: 0,
    lines: [
      {
        stream: 'stderr',
        text: 'Error: Refusing to load cask hashicorp/tap/x from untrusted tap hashicorp/tap.',
      },
    ],
  }

  it('says which item Homebrew refused, and offers to trust the whole tap', async () => {
    jobsSignal.value = [refused] as never
    render(<JobConsole />)
    expect(screen.getByText('security.trust.refused:hashicorp/tap/x')).toBeTruthy()
    mocks.taps.mockResolvedValue([tap('hashicorp/tap', 'trusted')])
    fireEvent.click(screen.getByText('security.trust.trustWholeTap:hashicorp/tap'))
    await waitFor(() => expect(mocks.tapTrust).toHaveBeenCalledWith('hashicorp/tap'))
    await waitFor(() => expect(screen.queryByText('security.trust.trustWholeTap:hashicorp/tap')).toBeNull())
  })

  it('offers to trust only the refused item, after asking what that lets in', async () => {
    jobsSignal.value = [refused] as never
    tapsSignal.value = { taps: [untrusted], loading: false, error: null }
    render(<JobConsole />)
    mocks.listTrust.mockResolvedValue({
      supported: true,
      entries: [{ kind: 'cask', name: 'hashicorp/tap/x', tap: 'hashicorp/tap', item: 'x', byRemote: false }],
    })
    fireEvent.click(screen.getByText('security.trust.trustNamed:hashicorp/tap/x'))
    await waitFor(() => expect(mocks.trustAdd).toHaveBeenCalledWith('cask', 'hashicorp/tap/x'))
    const asked = mocks.confirm.mock.calls[0][0]
    expect(asked.title).toBe('security.trust.confirmTrustTitle:hashicorp/tap/x')
    expect(asked.body).toContain('security.trust.allows.cask')
    expect(asked.body).toContain('https://github.com/hashicorp/tap')
    expect(mocks.tapTrust).not.toHaveBeenCalled()
    // Trusting the item is enough for the refusal to go, though the tap is still untrusted.
    await waitFor(() => expect(screen.queryByText('security.trust.trustNamed:hashicorp/tap/x')).toBeNull())
  })

  it('does not trust the item when the user says not now', async () => {
    mocks.confirm.mockResolvedValue({ ok: false, checked: [] })
    jobsSignal.value = [refused] as never
    render(<JobConsole />)
    fireEvent.click(screen.getByText('security.trust.trustNamed:hashicorp/tap/x'))
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalled())
    expect(mocks.trustAdd).not.toHaveBeenCalled()
  })

  it('offers only the tap for a refusal that names no item', async () => {
    jobsSignal.value = [
      { ...refused, lines: [{ stream: 'stderr', text: 'Skipping x because from untrusted tap hashicorp/tap.' }] },
    ] as never
    render(<JobConsole />)
    fireEvent.click(screen.getByText('taps.trustNamed:hashicorp/tap'))
    await waitFor(() => expect(mocks.tapTrust).toHaveBeenCalledWith('hashicorp/tap'))
  })

  it('says nothing about trust for other failures', () => {
    jobsSignal.value = [{ ...refused, lines: [{ stream: 'stderr', text: 'Error: no space left' }] }] as never
    render(<JobConsole />)
    expect(screen.queryByText('taps.untrustedNotice')).toBeNull()
  })
})
