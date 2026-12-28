// @vitest-environment happy-dom
import { describe, expect, it, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const enabledMock = vi.fn()
const setMock = vi.fn()
vi.mock('../lib/api', () => ({
  api: { previewLookupsEnabled: () => enabledMock(), setPreviewLookupsEnabled: (on: boolean) => setMock(on) },
}))

describe('PreviewLookupsSetting', () => {
  afterEach(() => {
    cleanup()
    enabledMock.mockReset()
    setMock.mockReset()
  })

  it('shows the saved state and saves a change', async () => {
    enabledMock.mockResolvedValue(true)
    setMock.mockResolvedValue(null)
    const PreviewLookupsSetting = (await import('./PreviewLookupsSetting')).default
    render(<PreviewLookupsSetting />)
    const toggle = (await screen.findByLabelText('settings.previewLookupsToggle')) as HTMLInputElement
    expect(toggle.checked).toBe(true)
    fireEvent.click(toggle)
    await waitFor(() => expect(setMock).toHaveBeenCalledWith(false))
    await waitFor(() => expect(toggle.checked).toBe(false))
  })

  it('puts the switch back when saving fails', async () => {
    enabledMock.mockResolvedValue(true)
    setMock.mockRejectedValue('disk full')
    const PreviewLookupsSetting = (await import('./PreviewLookupsSetting')).default
    render(<PreviewLookupsSetting />)
    const toggle = (await screen.findByLabelText('settings.previewLookupsToggle')) as HTMLInputElement
    fireEvent.click(toggle)
    await waitFor(() => expect(setMock).toHaveBeenCalledWith(false))
    await waitFor(() => expect(toggle.checked).toBe(true))
  })

  it('assumes on when the setting cannot be read', async () => {
    enabledMock.mockRejectedValue('nope')
    const PreviewLookupsSetting = (await import('./PreviewLookupsSetting')).default
    render(<PreviewLookupsSetting />)
    expect(((await screen.findByLabelText('settings.previewLookupsToggle')) as HTMLInputElement).checked).toBe(true)
  })
})
