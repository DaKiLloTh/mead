// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, string>) => (o ? `${key}${Object.values(o).filter(Boolean).join('|')}` : key),
  }),
}))
const m = vi.hoisted(() => ({ open: vi.fn(), copyText: vi.fn(async () => true) }))
vi.mock('@wailsio/runtime', () => ({ Browser: { OpenURL: m.open } }))
vi.mock('../lib/api', () => ({ api: { copyText: m.copyText } }))

import FailExplainCard from './FailExplainCard'
import { viewRequestSignal } from '../context/NavigationSignal'
import { settingsTargetSignal } from '../context/SettingsSignal'
import { privacyUrl, type FailExplanation } from '../lib/failExplain'

afterEach(cleanup)

const base: FailExplanation = { kind: 'offline', summary: 's', cause: 'c', nextStep: 'n' }

describe('FailExplainCard', () => {
  it('is a named region with the plain sentence, the cause and the next step', () => {
    render(<FailExplainCard explanation={base} />)
    const card = screen.getByRole('region', { name: 'failExplain.heading' })
    expect(card.getAttribute('data-kind')).toBe('offline')
    expect(card.textContent).toContain('failExplain.offline.summary')
    expect(card.textContent).toContain('failExplain.offline.cause')
    expect(card.textContent).toContain('failExplain.offline.step')
  })

  it('opens System Settings from the App Management card, and offers Retry only when it can', () => {
    const x: FailExplanation = {
      ...base,
      kind: 'appManagement',
      action: 'openPrivacy',
      retry: true,
      params: { app: '/Applications/X.app' },
    }
    const onRetry = vi.fn()
    const { rerender } = render(<FailExplainCard explanation={x} onRetry={onRetry} />)
    const link = screen.getByRole('link', { name: /failExplain.openPrivacy/ })
    expect(link.getAttribute('href')).toBe(privacyUrl)
    expect(privacyUrl.startsWith('x-apple.systempreferences:')).toBe(true)
    fireEvent.click(link)
    expect(m.open).toHaveBeenCalledWith(privacyUrl)
    expect(screen.getByText(/failExplain.appDetail/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /failExplain.retry/ }))
    expect(onRetry).toHaveBeenCalledOnce()
    rerender(<FailExplainCard explanation={x} />)
    expect(screen.queryByRole('button', { name: /failExplain.retry/ })).toBeNull()
  })

  it('does not offer Retry for a failure where running it again would not help', () => {
    render(<FailExplainCard explanation={{ ...base, kind: 'groupLookup', retry: false }} onRetry={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /failExplain.retry/ })).toBeNull()
  })

  it('goes to Maintenance for a full disk and shows the free space', () => {
    viewRequestSignal.value = null
    render(
      <FailExplainCard
        explanation={{ ...base, kind: 'diskFull', action: 'openMaintenance', freeBytes: 2_500_000_000 }}
      />
    )
    expect(screen.getByText(/failExplain.freeSpace2.5 GB/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'failExplain.openMaintenance' }))
    expect((viewRequestSignal.value as { view: string } | null)?.view).toBe('maintenance')
  })

  it('goes to Settings for a rate limit, where the GitHub token is', () => {
    viewRequestSignal.value = null
    render(<FailExplainCard explanation={{ ...base, kind: 'rateLimit', action: 'openGitHubToken' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'failExplain.openGitHubToken' }))
    expect((viewRequestSignal.value as { view: string } | null)?.view).toBe('settings')
    expect(settingsTargetSignal.value?.id).toBe('settings-github-token')
  })

  it('goes to Security for an untrusted tap', () => {
    viewRequestSignal.value = null
    render(
      <FailExplainCard explanation={{ ...base, kind: 'untrustedTap', action: 'openTrust', params: { tap: 'a/b' } }} />
    )
    fireEvent.click(screen.getByRole('button', { name: 'failExplain.openTrust' }))
    expect((viewRequestSignal.value as { view: string } | null)?.view).toBe('security')
  })

  it('shows a command to copy, and never runs anything', async () => {
    render(<FailExplainCard explanation={{ ...base, kind: 'groupLookup', command: 'brew update' }} />)
    expect(screen.getByText('brew update')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /setup.copy/ }))
    await vi.waitFor(() => expect(m.copyText).toHaveBeenCalledWith('brew update'))
  })

  it('says how long Homebrew wants waiting for a rate limit', () => {
    render(<FailExplainCard explanation={{ ...base, kind: 'rateLimit', params: { wait: '43 minutes' } }} />)
    expect(screen.getByText(/failExplain.waitDetail43 minutes/)).toBeTruthy()
  })

  it('has no buttons for a failure with nothing to offer', () => {
    render(<FailExplainCard explanation={{ ...base, kind: 'notFound', params: { name: 'x' } }} />)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })
})
