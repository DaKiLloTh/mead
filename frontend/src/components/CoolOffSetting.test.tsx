// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: { count?: number }) => (o?.count ? `${key}:${o.count}` : key) }),
}))

const coolOffDays = vi.fn()
const setCoolOffDays = vi.fn()
vi.mock('../lib/api', () => ({
  api: { coolOffDays: () => coolOffDays(), setCoolOffDays: (d: number) => setCoolOffDays(d) },
}))
const bump = vi.fn()
vi.mock('../context/RefreshSignal', () => ({ bump: () => bump() }))

import CoolOffSetting from './CoolOffSetting'

beforeEach(() => {
  coolOffDays.mockReset()
  setCoolOffDays.mockReset()
  bump.mockReset()
})
afterEach(cleanup)

const select = () => screen.getByRole('combobox') as HTMLSelectElement

describe('CoolOffSetting', () => {
  it('offers off and a few waits once the saved one is loaded', async () => {
    coolOffDays.mockResolvedValue(3)
    render(<CoolOffSetting />)
    await waitFor(() => expect(select().disabled).toBe(false))
    expect([...select().options].map((o) => o.value)).toEqual(['0', '1', '3', '7', '14'])
    expect(select().options[0].textContent).toBe('settings.coolOffOff')
  })

  it('saves a choice and refreshes what counts as ready', async () => {
    coolOffDays.mockResolvedValue(0)
    setCoolOffDays.mockResolvedValue(undefined)
    render(<CoolOffSetting />)
    await waitFor(() => expect(select().disabled).toBe(false))
    fireEvent.change(select(), { target: { value: '7' } })
    await waitFor(() => expect(setCoolOffDays).toHaveBeenCalledExactlyOnceWith(7))
    await waitFor(() => expect(bump).toHaveBeenCalledOnce())
  })

  it('says when the wait could not be saved, and keeps the old one', async () => {
    coolOffDays.mockResolvedValue(1)
    setCoolOffDays.mockRejectedValue(new Error('disk full'))
    render(<CoolOffSetting />)
    await waitFor(() => expect(select().disabled).toBe(false))
    fireEvent.change(select(), { target: { value: '14' } })
    expect(await screen.findByText(/disk full/)).toBeTruthy()
    expect(bump).not.toHaveBeenCalled()
  })
})
