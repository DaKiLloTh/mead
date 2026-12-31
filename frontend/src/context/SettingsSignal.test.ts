// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  emit: vi.fn(),
  focus: vi.fn(),
  requestView: vi.fn(),
  window: { kind: 'main' } as { kind: string },
}))
vi.mock('@wailsio/runtime', () => ({
  Events: { Emit: m.emit },
  Window: { Get: (name: string) => ({ Focus: () => m.focus(name) }) },
}))
vi.mock('./NavigationSignal', () => ({ requestView: m.requestView }))
vi.mock('../lib/thisWindow', () => ({ thisWindow: m.window }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.resetModules()
  localStorage.clear()
  m.window.kind = 'main'
})
afterEach(() => vi.restoreAllMocks())

const load = () => import('./SettingsSignal')

describe('the last tab', () => {
  it('starts on General, and on the saved tab after that', async () => {
    expect((await load()).settingsTabSignal.value).toBe('general')
    ;(await load()).setSettingsTab('data')
    expect(localStorage.getItem('mead.settingsTab')).toBe('data')
    vi.resetModules()
    expect((await load()).settingsTabSignal.value).toBe('data')
  })

  it('ignores a saved value that is not a tab', async () => {
    localStorage.setItem('mead.settingsTab', 'nonsense')
    expect((await load()).settingsTabSignal.value).toBe('general')
  })

  it('works where nothing can be stored', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('sandboxed')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('sandboxed')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('sandboxed')
    })
    const s = await load()
    expect(s.settingsTabSignal.value).toBe('general')
    s.setSettingsTab('meadow')
    expect(s.settingsTabSignal.value).toBe('meadow')
    s.resetSettingsForTests()
    expect(s.settingsTabSignal.value).toBe('general')
  })
})

describe('showSetting', () => {
  it('asks for Settings and remembers what to show, each time it is asked', async () => {
    const s = await load()
    s.showSetting('settings-github-token')
    const first = s.settingsTargetSignal.value
    s.showSetting('settings-github-token')
    expect(s.settingsTargetSignal.value?.id).toBe('settings-github-token')
    expect(s.settingsTargetSignal.value).not.toEqual(first)
    expect(m.requestView).toHaveBeenCalledWith('settings')
    expect(m.emit).not.toHaveBeenCalled()
  })

  it('hands the request to the main window from a package window', async () => {
    m.window.kind = 'package'
    const s = await load()
    s.showSetting('settings-github-token')
    expect(m.emit).toHaveBeenCalledWith('menu:command', 'setting:settings-github-token')
    expect(m.focus).toHaveBeenCalledWith('main')
    expect(m.requestView).not.toHaveBeenCalled()
  })
})
