// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: { path?: string }) => (o?.path ? `${key}:${o.path}` : key) }),
  Trans: ({ i18nKey, values }: { i18nKey: string; values: { path: string } }) => `${i18nKey}:${values.path}`,
}))

const m = vi.hoisted(() => ({
  capabilities: { hasAppBundles: true },
  api: { brewSettings: vi.fn(), setBrewSetting: vi.fn(), resetBrewSetting: vi.fn() },
}))
vi.mock('../context/CapabilitiesSignal', () => ({ useCapabilities: () => m.capabilities }))
vi.mock('../lib/api', () => ({ api: m.api }))

import HomebrewSettings from './HomebrewSettings'

const KEEP = 'HOMEBREW_NO_INSTALL_CLEANUP'
const DAYS = 'HOMEBREW_CLEANUP_MAX_AGE_DAYS'
const QUIT = 'HOMEBREW_NO_UPGRADE_QUIT_CASKS'

const settings = (over: Record<string, object> = {}) => ({
  path: '~/.homebrew/brew.env',
  settings: [KEEP, DAYS, QUIT].map((name) => ({
    name,
    value: '',
    enabled: false,
    inUserFile: false,
    lockedBy: '',
    ...over[name],
  })),
})

const days = () => screen.getByLabelText('settings.homebrewCacheDays') as HTMLInputElement
const keep = () => screen.getByLabelText('settings.homebrewKeepOldVersions') as HTMLInputElement
const show = async (over?: Record<string, object>) => {
  m.api.brewSettings.mockResolvedValue(settings(over))
  render(<HomebrewSettings />)
  await waitFor(() => expect(days()).toBeTruthy())
}

beforeEach(() => {
  vi.resetAllMocks()
  m.capabilities.hasAppBundles = true
  m.api.setBrewSetting.mockResolvedValue(undefined)
  m.api.resetBrewSetting.mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('HomebrewSettings', () => {
  it('shows the defaults and the file they are saved in', async () => {
    await show()
    expect(days().value).toBe('120')
    expect(keep().checked).toBe(false)
    expect(screen.getByText('settings.homebrewDescription:~/.homebrew/brew.env')).toBeTruthy()
    expect(screen.queryByText('settings.homebrewReset')).toBeNull()
    expect(screen.queryByText('common.save')).toBeNull()
  })

  it('shows the current values', async () => {
    await show({ [DAYS]: { value: '30', inUserFile: true }, [KEEP]: { value: '1', enabled: true } })
    expect(days().value).toBe('30')
    expect(keep().checked).toBe(true)
  })

  it('turns a setting on and off', async () => {
    await show()
    fireEvent.click(keep())
    await waitFor(() => expect(m.api.setBrewSetting).toHaveBeenCalledWith(KEEP, '1'))
    cleanup()
    await show({ [KEEP]: { value: '1', enabled: true } })
    fireEvent.click(keep())
    await waitFor(() => expect(m.api.setBrewSetting).toHaveBeenLastCalledWith(KEEP, ''))
  })

  it('saves the number of days', async () => {
    await show()
    fireEvent.input(days(), { target: { value: ' 030 ' } })
    m.api.brewSettings.mockResolvedValue(settings({ [DAYS]: { value: '30', inUserFile: true } }))
    fireEvent.click(screen.getByText('common.save'))
    await waitFor(() => expect(screen.queryByText('common.save')).toBeNull())
    expect(m.api.setBrewSetting).toHaveBeenCalledWith(DAYS, '30')
    expect(days().value).toBe('30')
  })

  it.each(['-5', '0', '', 'ten', '1.5'])('does not save %j days', async (value) => {
    await show()
    fireEvent.input(days(), { target: { value } })
    fireEvent.keyDown(days(), { key: 'Enter' })
    await waitFor(() => expect(screen.getByText('settings.homebrewDaysInvalid')).toBeTruthy())
    expect(m.api.setBrewSetting).not.toHaveBeenCalled()
  })

  it('goes back to the default', async () => {
    await show({ [DAYS]: { value: '30', inUserFile: true } })
    fireEvent.click(screen.getByText('settings.homebrewReset'))
    await waitFor(() => expect(m.api.resetBrewSetting).toHaveBeenCalledWith(DAYS))
  })

  it('is read-only when a system file takes priority', async () => {
    await show({ [DAYS]: { value: '10', inUserFile: true, lockedBy: '/etc/homebrew/brew.env' } })
    expect(days().disabled).toBe(true)
    expect(keep().disabled).toBe(false)
    expect(screen.getByText('settings.homebrewLocked:/etc/homebrew/brew.env')).toBeTruthy()
    expect(screen.queryByText('settings.homebrewReset')).toBeNull()
  })

  it('shows the error and the old value when saving fails', async () => {
    await show({ [DAYS]: { value: '30' } })
    m.api.setBrewSetting.mockRejectedValue('permission denied')
    fireEvent.input(days(), { target: { value: '60' } })
    fireEvent.keyDown(days(), { key: 'Enter' })
    await waitFor(() => expect(screen.getByText('permission denied')).toBeTruthy())
    await waitFor(() => expect(days().value).toBe('30'))
  })

  it('shows an error when the settings cannot be read', async () => {
    m.api.brewSettings.mockRejectedValue('no brew')
    render(<HomebrewSettings />)
    await waitFor(() => expect(screen.getByText('no brew')).toBeTruthy())
  })

  it('leaves out the app setting where there are no Mac apps', async () => {
    m.capabilities.hasAppBundles = false
    await show()
    expect(screen.queryByLabelText('settings.homebrewDontQuitApps')).toBeNull()
  })
})
