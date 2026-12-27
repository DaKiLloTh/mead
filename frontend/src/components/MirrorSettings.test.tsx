// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: { path?: string }) => (o?.path ? `${key}:${o.path}` : key) }),
  Trans: ({ i18nKey, values }: { i18nKey: string; values: { path: string } }) => `${i18nKey}:${values.path}`,
}))

const m = vi.hoisted(() => ({
  api: { brewSettings: vi.fn(), setBrewSetting: vi.fn(), resetBrewSetting: vi.fn() },
}))
vi.mock('../lib/api', () => ({ api: m.api }))

import MirrorSettings from './MirrorSettings'

const NAMES = ['HOMEBREW_BOTTLE_DOMAIN', 'HOMEBREW_API_DOMAIN', 'HOMEBREW_BREW_GIT_REMOTE', 'https_proxy', 'all_proxy']
const settings = (over: Record<string, object> = {}) => ({
  path: '~/.homebrew/brew.env',
  settings: NAMES.map((name) => ({ name, value: '', enabled: false, inUserFile: false, lockedBy: '', ...over[name] })),
})

const bottles = () => screen.getByLabelText('settings.mirrorBottles') as HTMLInputElement
const proxy = () => screen.getByLabelText('settings.proxyHttps') as HTMLInputElement
const save = () => screen.getByText('common.save') as HTMLButtonElement
const show = async (over?: Record<string, object>) => {
  m.api.brewSettings.mockResolvedValue(settings(over))
  render(<MirrorSettings />)
  await waitFor(() => expect(bottles()).toBeTruthy())
}

beforeEach(() => {
  vi.resetAllMocks()
  m.api.setBrewSetting.mockResolvedValue(undefined)
  m.api.resetBrewSetting.mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('MirrorSettings', () => {
  it('shows empty defaults, the warning and a disabled save', async () => {
    await show()
    expect(bottles().value).toBe('')
    expect(screen.getByText('settings.mirrorWarning')).toBeTruthy()
    expect(screen.getByText('settings.mirrorDescription:~/.homebrew/brew.env')).toBeTruthy()
    expect(save().disabled).toBe(true)
  })

  it('fills all three mirror fields from a preset and saves them', async () => {
    await show()
    fireEvent.change(screen.getByLabelText('settings.mirrorPreset'), { target: { value: 'ustc' } })
    expect(bottles().value).toBe('https://mirrors.ustc.edu.cn/homebrew-bottles')
    expect(m.api.setBrewSetting).not.toHaveBeenCalled()
    fireEvent.click(save())
    await waitFor(() => expect(m.api.setBrewSetting).toHaveBeenCalledTimes(3))
    expect(m.api.setBrewSetting).toHaveBeenCalledWith(
      'HOMEBREW_BREW_GIT_REMOTE',
      'https://mirrors.ustc.edu.cn/brew.git'
    )
  })

  it('refuses an http mirror before saving', async () => {
    await show()
    fireEvent.input(bottles(), { target: { value: 'http://mirror.example' } })
    expect(screen.getByText('settings.mirrorInvalid')).toBeTruthy()
    expect(save().disabled).toBe(true)
  })

  it('saves a proxy, and a cleared field resets the setting', async () => {
    await show({ HOMEBREW_API_DOMAIN: { value: 'https://m.example/api', inUserFile: true } })
    fireEvent.input(proxy(), { target: { value: ' http://127.0.0.1:7890 ' } })
    fireEvent.input(screen.getByLabelText('settings.mirrorApi'), { target: { value: '' } })
    fireEvent.click(save())
    await waitFor(() => expect(m.api.setBrewSetting).toHaveBeenCalledWith('https_proxy', 'http://127.0.0.1:7890'))
    expect(m.api.resetBrewSetting).toHaveBeenCalledWith('HOMEBREW_API_DOMAIN')
  })

  it('refuses a bad proxy', async () => {
    await show()
    fireEvent.input(proxy(), { target: { value: '127.0.0.1:7890' } })
    expect(screen.getByText('settings.proxyInvalid')).toBeTruthy()
    expect(save().disabled).toBe(true)
  })

  it('cancels edits', async () => {
    await show()
    fireEvent.input(proxy(), { target: { value: 'http://p.example' } })
    fireEvent.click(screen.getByText('common.cancel'))
    expect(proxy().value).toBe('')
  })

  it('shows an error from saving and keeps going', async () => {
    m.api.setBrewSetting.mockRejectedValue('nope')
    await show()
    fireEvent.input(proxy(), { target: { value: 'http://p.example' } })
    fireEvent.click(save())
    await waitFor(() => expect(screen.getByText('settings.mirrorFailedTitle')).toBeTruthy())
  })

  it('keeps what was typed when saving fails, so it can be fixed and retried', async () => {
    m.api.setBrewSetting.mockRejectedValueOnce('nope')
    await show()
    fireEvent.input(proxy(), { target: { value: 'http://p.example' } })
    fireEvent.click(save())
    await waitFor(() => expect(screen.getByText('settings.mirrorFailedTitle')).toBeTruthy())
    expect(proxy().value).toBe('http://p.example')
    expect(save().disabled).toBe(false)
    fireEvent.click(save())
    await waitFor(() => expect(m.api.setBrewSetting).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByText('settings.mirrorFailedTitle')).toBeNull())
  })

  it('keeps the draft of a field that failed but not one that saved', async () => {
    m.api.setBrewSetting.mockImplementation(async (name: string) => {
      if (name === 'https_proxy') throw 'nope'
    })
    await show()
    fireEvent.input(screen.getByLabelText('settings.mirrorApi'), { target: { value: 'https://m.example/api' } })
    fireEvent.input(proxy(), { target: { value: 'http://p.example' } })
    m.api.brewSettings.mockResolvedValue(
      settings({ HOMEBREW_API_DOMAIN: { value: 'https://m.example/api', inUserFile: true } })
    )
    fireEvent.click(save())
    await waitFor(() => expect(screen.getByText('settings.mirrorFailedTitle')).toBeTruthy())
    expect(proxy().value).toBe('http://p.example')
    expect((screen.getByLabelText('settings.mirrorApi') as HTMLInputElement).value).toBe('https://m.example/api')
  })

  it('disables a field that a system file locks', async () => {
    await show({ HOMEBREW_BOTTLE_DOMAIN: { value: 'https://corp.example', lockedBy: '/etc/homebrew/brew.env' } })
    expect(bottles().disabled).toBe(true)
    expect(screen.getByText('settings.homebrewLocked:/etc/homebrew/brew.env')).toBeTruthy()
  })

  it('recognises the current mirror as a preset', async () => {
    await show({
      HOMEBREW_BOTTLE_DOMAIN: { value: 'https://mirrors.ustc.edu.cn/homebrew-bottles' },
      HOMEBREW_API_DOMAIN: { value: 'https://mirrors.ustc.edu.cn/homebrew-bottles/api' },
      HOMEBREW_BREW_GIT_REMOTE: { value: 'https://mirrors.ustc.edu.cn/brew.git' },
    })
    expect((screen.getByLabelText('settings.mirrorPreset') as HTMLSelectElement).value).toBe('ustc')
  })
})
