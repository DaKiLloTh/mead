// @vitest-environment happy-dom
import { describe, expect, it, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const enabledMock = vi.fn()
const setMock = vi.fn()
vi.mock('../lib/api', () => ({
  api: { discoverEnabled: () => enabledMock(), setDiscoverEnabled: (on: boolean) => setMock(on) },
}))

describe('DiscoverSetting', () => {
  afterEach(() => {
    cleanup()
    enabledMock.mockReset()
    setMock.mockReset()
  })

  it('shows the saved state and saves a change', async () => {
    enabledMock.mockResolvedValue(true)
    setMock.mockResolvedValue(null)
    const DiscoverSetting = (await import('./DiscoverSetting')).default
    render(<DiscoverSetting />)
    const toggle = (await screen.findByLabelText('settings.discoverToggle')) as HTMLInputElement
    expect(toggle.checked).toBe(true)
    fireEvent.click(toggle)
    await waitFor(() => expect(setMock).toHaveBeenCalledWith(false))
    await waitFor(() => expect(toggle.checked).toBe(false))
  })

  it('puts the switch back when saving fails', async () => {
    enabledMock.mockResolvedValue(true)
    setMock.mockRejectedValue('disk full')
    const DiscoverSetting = (await import('./DiscoverSetting')).default
    render(<DiscoverSetting />)
    const toggle = (await screen.findByLabelText('settings.discoverToggle')) as HTMLInputElement
    fireEvent.click(toggle)
    await waitFor(() => expect(setMock).toHaveBeenCalledWith(false))
    await waitFor(() => expect(toggle.checked).toBe(true))
  })

  it('assumes on when the setting cannot be read', async () => {
    enabledMock.mockRejectedValue('nope')
    const DiscoverSetting = (await import('./DiscoverSetting')).default
    render(<DiscoverSetting />)
    expect(((await screen.findByLabelText('settings.discoverToggle')) as HTMLInputElement).checked).toBe(true)
  })
})
