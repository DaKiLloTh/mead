// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, string>) => (o?.last4 ? `${key}:${o.last4}` : key),
    i18n: { resolvedLanguage: 'en' },
  }),
}))
const m = vi.hoisted(() => ({
  status: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  test: vi.fn(),
  confirm: vi.fn(),
}))
vi.mock('../lib/api', () => ({
  api: {
    githubTokenStatus: () => m.status(),
    saveGithubToken: (t: string) => m.save(t),
    removeGithubToken: () => m.remove(),
    testGithubToken: (t: string) => m.test(t),
  },
}))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))

import GitHubTokenSetting from './GitHubTokenSetting'

const none = { saved: false, last4: '' }
const saved = { saved: true, last4: 'ab12' }
const field = () => screen.getByLabelText('settings.githubTokenLabel') as HTMLInputElement
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset()
})
afterEach(cleanup)

describe('GitHubTokenSetting', () => {
  it('starts empty, with a password field and nothing to save or test', async () => {
    m.status.mockResolvedValue(none)
    render(<GitHubTokenSetting />)
    await screen.findByText('settings.githubTokenNone')
    expect(field().type).toBe('password')
    expect(field().value).toBe('')
    expect((screen.getByRole('button', { name: 'settings.githubTokenSave' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'settings.githubTokenTest' }) as HTMLButtonElement).disabled).toBe(true)
    expect(m.save).not.toHaveBeenCalled()
    expect(m.test).not.toHaveBeenCalled()
  })

  it('saves what was typed, then forgets it: only the end of the token comes back', async () => {
    m.status.mockResolvedValueOnce(none).mockResolvedValue(saved)
    m.save.mockResolvedValue(saved)
    render(<GitHubTokenSetting />)
    await screen.findByText('settings.githubTokenNone')
    fireEvent.input(field(), { target: { value: 'github_pat_secretsecretsecret' } })
    click('settings.githubTokenSave')
    expect(await screen.findByTestId('github-token-saved')).toBeTruthy()
    expect(m.save).toHaveBeenCalledExactlyOnceWith('github_pat_secretsecretsecret')
    expect(screen.getByTestId('github-token-saved').textContent).toBe('settings.githubTokenSaved:ab12')
    expect(screen.queryByLabelText('settings.githubTokenLabel')).toBeNull()
    expect(document.body.innerHTML).not.toContain('secretsecret')
  })

  it('saves on Enter, but not an empty field', async () => {
    m.status.mockResolvedValueOnce(none).mockResolvedValue(saved)
    m.save.mockResolvedValue(saved)
    render(<GitHubTokenSetting />)
    await screen.findByText('settings.githubTokenNone')
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(m.save).not.toHaveBeenCalled()
    fireEvent.input(field(), { target: { value: '  ghp_abcdefghijklmnopqrst ' } })
    fireEvent.keyDown(field(), { key: 'Enter' })
    await waitFor(() => expect(m.save).toHaveBeenCalledWith('  ghp_abcdefghijklmnopqrst '))
  })

  it('shows why a save failed and keeps what was typed', async () => {
    m.status.mockResolvedValue(none)
    m.save.mockRejectedValue("couldn't save the token in the Keychain: locked")
    render(<GitHubTokenSetting />)
    await screen.findByText('settings.githubTokenNone')
    fireEvent.input(field(), { target: { value: 'ghp_abcdefghijklmnopqrst' } })
    click('settings.githubTokenSave')
    expect((await screen.findByRole('alert')).textContent).toContain('Keychain: locked')
    expect(field().value).toBe('ghp_abcdefghijklmnopqrst')
  })

  it('tests a typed token and says what GitHub allows', async () => {
    m.status.mockResolvedValue(none)
    m.test.mockResolvedValue({ limit: 5000, remaining: 4999, resets: '2026-12-28T15:30:00Z', authenticated: true })
    render(<GitHubTokenSetting />)
    await screen.findByText('settings.githubTokenNone')
    fireEvent.input(field(), { target: { value: 'ghp_abcdefghijklmnopqrst' } })
    click('settings.githubTokenTest')
    const result = await screen.findByTestId('github-token-result')
    expect(result.textContent).toBe('settings.githubTokenResultAccepted')
    expect(m.test).toHaveBeenCalledExactlyOnceWith('ghp_abcdefghijklmnopqrst')
  })

  it('tests the saved token by sending nothing, so it never leaves the Mac for the window', async () => {
    m.status.mockResolvedValue(saved)
    m.test.mockResolvedValue({ limit: 60, remaining: 1, resets: '', authenticated: false })
    render(<GitHubTokenSetting />)
    await screen.findByTestId('github-token-saved')
    click('settings.githubTokenTest')
    expect((await screen.findByTestId('github-token-result')).textContent).toBe(
      'settings.githubTokenResultAnonymousNoTime'
    )
    expect(m.test).toHaveBeenCalledExactlyOnceWith('')
  })

  it('says when GitHub refuses the token', async () => {
    m.status.mockResolvedValue(saved)
    m.test.mockRejectedValue("GitHub doesn't accept this token")
    render(<GitHubTokenSetting />)
    await screen.findByTestId('github-token-saved')
    click('settings.githubTokenTest')
    expect((await screen.findByRole('alert')).textContent).toContain("doesn't accept")
    expect(screen.queryByTestId('github-token-result')).toBeNull()
  })

  it('replaces a saved token, and cancelling drops what was typed', async () => {
    m.status.mockResolvedValue(saved)
    render(<GitHubTokenSetting />)
    await screen.findByTestId('github-token-saved')
    click('settings.githubTokenReplace')
    fireEvent.input(field(), { target: { value: 'half typed' } })
    click('common.cancel')
    expect(screen.queryByLabelText('settings.githubTokenLabel')).toBeNull()
    click('settings.githubTokenReplace')
    expect(field().value).toBe('')
  })

  it('removes the token only after a confirmation', async () => {
    m.status.mockResolvedValueOnce(saved).mockResolvedValue(none)
    m.remove.mockResolvedValue(none)
    m.confirm.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true })
    render(<GitHubTokenSetting />)
    await screen.findByTestId('github-token-saved')
    click('settings.githubTokenRemove')
    await waitFor(() => expect(m.confirm).toHaveBeenCalledTimes(1))
    expect(m.remove).not.toHaveBeenCalled()
    expect(m.confirm.mock.calls[0][0]).toMatchObject({ danger: true, title: 'settings.githubTokenRemoveTitle' })
    click('settings.githubTokenRemove')
    await screen.findByText('settings.githubTokenNone')
    expect(m.remove).toHaveBeenCalledTimes(1)
  })

  it('shows an error when removing fails', async () => {
    m.status.mockResolvedValue(saved)
    m.remove.mockRejectedValue('Keychain locked')
    m.confirm.mockResolvedValue({ ok: true })
    render(<GitHubTokenSetting />)
    await screen.findByTestId('github-token-saved')
    click('settings.githubTokenRemove')
    expect((await screen.findByRole('alert')).textContent).toContain('Keychain locked')
  })

  it('shows an error when the status cannot be read', async () => {
    m.status.mockRejectedValue('no keychain')
    render(<GitHubTokenSetting />)
    expect((await screen.findByRole('alert')).textContent).toContain('no keychain')
  })

  it('says where the token goes', async () => {
    m.status.mockResolvedValue(none)
    render(<GitHubTokenSetting />)
    expect(screen.getByText('settings.githubTokenNetwork')).toBeTruthy()
    await screen.findByText('settings.githubTokenNone')
  })
})
