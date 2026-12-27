// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const vulnWatch = vi.fn()
const setVulnWatch = vi.fn()
vi.mock('../lib/api', () => ({
  api: { vulnWatch: () => vulnWatch(), setVulnWatch: (on: boolean, h: number) => setVulnWatch(on, h) },
}))

import VulnWatchSetting from './VulnWatchSetting'

const choices = [6, 12, 24, 168]
beforeEach(() => {
  vulnWatch.mockReset()
  setVulnWatch.mockReset()
})
afterEach(cleanup)

const toggle = () => screen.getByRole('checkbox') as HTMLInputElement

describe('VulnWatchSetting', () => {
  it('starts off, says what goes over the network and hides the interval', async () => {
    vulnWatch.mockResolvedValue({ on: false, hours: 24, choices })
    render(<VulnWatchSetting />)
    await waitFor(() => expect(toggle().disabled).toBe(false))
    expect(toggle().checked).toBe(false)
    expect(screen.getByTestId('vuln-watch-privacy').textContent).toBe('settings.vulnWatchPrivacy')
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('turns on with the saved interval and then offers the intervals', async () => {
    vulnWatch.mockResolvedValue({ on: false, hours: 12, choices })
    setVulnWatch.mockResolvedValue(undefined)
    render(<VulnWatchSetting />)
    await waitFor(() => expect(toggle().disabled).toBe(false))
    fireEvent.click(toggle())
    await waitFor(() => expect(setVulnWatch).toHaveBeenCalledExactlyOnceWith(true, 12))
    const select = (await screen.findByRole('combobox')) as HTMLSelectElement
    expect([...select.options].map((o) => o.value)).toEqual(['6', '12', '24', '168'])
    expect(select.options[2].textContent).toBe('settings.vulnWatchDaily')
    expect(select.options[3].textContent).toBe('settings.vulnWatchWeekly')
    expect(select.options[0].textContent).toBe('settings.vulnWatchSixHours')
    expect(select.options[1].textContent).toBe('settings.vulnWatchTwelveHours')
  })

  it('saves a new interval', async () => {
    vulnWatch.mockResolvedValue({ on: true, hours: 24, choices })
    setVulnWatch.mockResolvedValue(undefined)
    render(<VulnWatchSetting />)
    const select = (await screen.findByRole('combobox')) as HTMLSelectElement
    fireEvent.change(select, { target: { value: '168' } })
    await waitFor(() => expect(setVulnWatch).toHaveBeenCalledExactlyOnceWith(true, 168))
  })

  it('puts the switch back and says why when saving fails', async () => {
    vulnWatch.mockResolvedValue({ on: false, hours: 24, choices })
    setVulnWatch.mockRejectedValue(new Error('disk full'))
    render(<VulnWatchSetting />)
    await waitFor(() => expect(toggle().disabled).toBe(false))
    fireEvent.click(toggle())
    expect(await screen.findByText(/disk full/)).toBeTruthy()
    expect(toggle().checked).toBe(false)
  })

  it('says when the setting could not be read', async () => {
    vulnWatch.mockRejectedValue(new Error('no store'))
    render(<VulnWatchSetting />)
    expect(await screen.findByText(/no store/)).toBeTruthy()
    expect(toggle().disabled).toBe(true)
  })
})
