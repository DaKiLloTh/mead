// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: { error?: string }) => (o?.error ? `${key}:${o.error}` : key),
    i18n: { resolvedLanguage: 'en' },
  }),
}))
const releaseNotes = vi.fn()
const tokenStatus = vi.fn()
vi.mock('../lib/api', () => ({
  api: { releaseNotes: (...a: unknown[]) => releaseNotes(...a), githubTokenStatus: () => tokenStatus() },
}))
const showSetting = vi.fn()
vi.mock('../context/SettingsSignal', () => ({ showSetting: (id: string) => showSetting(id) }))
vi.mock('@wailsio/runtime', () => ({ Browser: { OpenURL: vi.fn() } }))

import ReleaseNotes, { releaseDate } from './ReleaseNotes'

const release = (over = {}) => ({
  tag: 'v2',
  name: 'Two',
  body: 'Fixes a bug',
  url: 'u',
  published: '2026-12-02T10:00:00Z',
  ...over,
})

beforeEach(() => {
  releaseNotes.mockReset()
  tokenStatus.mockReset()
  showSetting.mockReset()
})
afterEach(cleanup)

describe('releaseDate', () => {
  it('formats a date and ignores nonsense', () => {
    expect(releaseDate('2026-12-02T10:00:00Z', 'en')).toBe('Dec 2, 2026')
    expect(releaseDate('', 'en')).toBe('')
    expect(releaseDate('not a date')).toBe('')
  })
})

describe('ReleaseNotes', () => {
  it('asks for the package it was given, and shows the releases with a link out', async () => {
    releaseNotes.mockResolvedValue({
      repo: 'o/r',
      url: 'https://github.com/o/r/releases',
      releases: [release(), release({ tag: 'v1.9', name: 'v1.9', body: '', published: '' })],
    })
    render(<ReleaseNotes name="jq" isCask={true} />)
    expect(screen.getByText('releaseNotes.loading')).toBeTruthy()
    expect(await screen.findByText('Fixes a bug')).toBeTruthy()
    expect(releaseNotes).toHaveBeenCalledExactlyOnceWith('jq', true)
    expect(screen.getByText('Two')).toBeTruthy()
    expect(screen.getByText('v2')).toBeTruthy() // the tag, as it isn't the title
    expect(screen.getByText('releaseNotes.noText')).toBeTruthy()
    expect((screen.getByText('releaseNotes.openOnGitHub').closest('a') as HTMLAnchorElement).href).toBe(
      'https://github.com/o/r/releases'
    )
  })

  it('shows notes as text and never as HTML', async () => {
    releaseNotes.mockResolvedValue({
      repo: 'o/r',
      url: '',
      releases: [release({ body: '<img src=x onerror=alert(1)>' })],
    })
    const { container } = render(<ReleaseNotes name="jq" isCask={false} />)
    await screen.findByText('<img src=x onerror=alert(1)>')
    expect(container.querySelector('img')).toBeNull()
  })

  it('says when there are no releases, with a link to the repository', async () => {
    releaseNotes.mockResolvedValue({ repo: 'o/r', url: 'https://github.com/o/r/releases', releases: [] })
    render(<ReleaseNotes name="jq" isCask={false} />)
    expect(await screen.findByText('releaseNotes.none')).toBeTruthy()
    expect(screen.getByText('releaseNotes.openOnGitHub')).toBeTruthy()
  })

  it('links to the homepage when the package is not on GitHub', async () => {
    releaseNotes.mockResolvedValue({ repo: '', url: 'https://example.com', releases: [] })
    render(<ReleaseNotes name="x" isCask={false} />)
    expect(await screen.findByText('releaseNotes.notOnGitHub')).toBeTruthy()
    expect(screen.getByText('releaseNotes.openHomepage')).toBeTruthy()
  })

  it('has no link when there is nowhere to send them', async () => {
    releaseNotes.mockResolvedValue({ repo: '', url: '', releases: [] })
    render(<ReleaseNotes name="x" isCask={false} />)
    await screen.findByText('releaseNotes.notOnGitHub')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('points to the GitHub token setting when GitHub has limited requests and none is saved', async () => {
    releaseNotes.mockResolvedValue({
      repo: 'o/r',
      url: 'https://github.com/o/r/releases',
      releases: [],
      rateLimited: true,
    })
    tokenStatus.mockResolvedValue({ saved: false, last4: '' })
    render(<ReleaseNotes name="jq" isCask={false} />)
    const note = await screen.findByTestId('release-notes-limited')
    expect(note.textContent).toContain('releaseNotes.rateLimited')
    expect(note.textContent).toContain('releaseNotes.rateLimitedAddToken')
    fireEvent.click(screen.getByRole('button', { name: 'releaseNotes.rateLimitedSettings' }))
    expect(showSetting).toHaveBeenCalledExactlyOnceWith('settings-github-token')
    expect(screen.getByRole('link', { name: /releaseNotes.openOnGitHub/ })).toBeTruthy()
  })

  it('says to try later, with no link to Settings, when a token is saved and GitHub still limits', async () => {
    releaseNotes.mockResolvedValue({ repo: 'o/r', url: 'u', releases: [], rateLimited: true })
    tokenStatus.mockResolvedValue({ saved: true, last4: 'ab12' })
    render(<ReleaseNotes name="jq" isCask={false} />)
    await waitFor(() =>
      expect(screen.getByTestId('release-notes-limited').textContent).toContain('rateLimitedWithToken')
    )
    expect(screen.queryByRole('button', { name: 'releaseNotes.rateLimitedSettings' })).toBeNull()
  })

  it('still shows the limit message when the token status cannot be read', async () => {
    releaseNotes.mockResolvedValue({ repo: 'o/r', url: 'u', releases: [], rateLimited: true })
    tokenStatus.mockRejectedValue('no keychain')
    render(<ReleaseNotes name="jq" isCask={false} />)
    expect(await screen.findByTestId('release-notes-limited')).toBeTruthy()
  })
})
