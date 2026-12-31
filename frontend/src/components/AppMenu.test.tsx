// @vitest-environment happy-dom
import { signal } from '@preact/signals'
import { act, cleanup, render } from '@testing-library/preact'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { capabilitiesSignal } from '../context/CapabilitiesSignal'
import { defaultCapabilities } from '../context/capabilitiesCache'
import { securityFocusSignal } from '../context/SecurityFocusSignal'
import { textSizeSignal } from '../context/TextSizeSignal'
import { languageSignal } from '../i18n'
import type { MenuItem } from '../lib/api'

const { handlers, openURL, focus, bump, setMenuBar, setMenuBarLabels, thisWindow } = vi.hoisted(() => ({
  handlers: new Map<string, (event: { data: string }) => void>(),
  openURL: vi.fn(),
  focus: vi.fn(),
  bump: vi.fn(),
  setMenuBarLabels: vi.fn(async (_labels: object) => {}),
  thisWindow: { kind: 'main', run: undefined as string | undefined },
  setMenuBar: vi.fn<(items: MenuItem[]) => Promise<void>>(),
}))
vi.mock('@wailsio/runtime', () => ({
  Browser: { OpenURL: openURL },
  Window: { Get: (name: string) => ({ Focus: () => focus(name) }) },
  Events: {
    On: (name: string, fn: (event: { data: string }) => void) => {
      handlers.set(name, fn)
      return () => handlers.delete(name)
    },
  },
}))
vi.mock('../context/RefreshSignal', () => ({ bump }))
let language = 'en'
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => `${language}:${key}` }),
}))
vi.mock('../lib/api', () => ({ api: { setMenuBar: (items: MenuItem[]) => setMenuBar(items), setMenuBarLabels } }))
vi.mock('../lib/thisWindow', () => ({ thisWindow }))
const showSetting = vi.hoisted(() => vi.fn())
vi.mock('../context/SettingsSignal', () => ({ SHOW_SETTING_COMMAND: 'setting:', showSetting }))

import AppMenu from './AppMenu'

const updating = signal(false)
const onUpdate = vi.fn()
const onNavigate = vi.fn()
const onUpgradeAll = vi.fn()
const onLink = vi.fn()
const sent = () => JSON.stringify(setMenuBar.mock.lastCall?.[0] ?? null)

async function show(hasNativeMenus = true) {
  capabilitiesSignal.value = { caps: { ...defaultCapabilities, hasNativeMenus }, loading: false, error: null }
  render(
    <AppMenu
      updating={updating}
      onUpdate={onUpdate}
      onUpgradeAll={onUpgradeAll}
      onNavigate={onNavigate}
      onLink={onLink}
    />
  )
  await vi.waitFor(() => expect(handlers.has('menu:command')).toBe(true))
}
const choose = (id: string) => act(() => handlers.get('menu:command')!({ data: id }))

beforeEach(() => {
  vi.clearAllMocks()
  setMenuBar.mockResolvedValue(undefined)
  language = 'en'
  languageSignal.value = 'en'
  textSizeSignal.value = 'md'
  updating.value = false
})
afterEach(cleanup)

it('sends the menu, and sends it again in a new language', async () => {
  await show()
  expect(sent()).toContain('en:menu.about')
  language = 'de'
  act(() => {
    languageSignal.value = 'de'
  })
  await vi.waitFor(() => expect(sent()).toContain('de:menu.about'))
})

it('sends nothing where there is no menu bar', async () => {
  await show(false)
  expect(setMenuBar).not.toHaveBeenCalled()
})

it('runs each command', async () => {
  await show()
  choose('go:taps')
  expect(onNavigate).toHaveBeenCalledExactlyOnceWith('taps')
  expect(focus).toHaveBeenCalledExactlyOnceWith('main')
  choose('go:settings')
  expect(onNavigate).toHaveBeenLastCalledWith('settings')
  expect(focus).toHaveBeenCalledTimes(2)
  choose('refresh')
  expect(bump).toHaveBeenCalledOnce()
  choose('update')
  expect(onUpdate).toHaveBeenCalledOnce()
  choose('website')
  expect(openURL).toHaveBeenLastCalledWith('https://getmead.app')
  choose('report')
  expect(openURL).toHaveBeenLastCalledWith('https://github.com/DaKiLloTh/mead/issues')
})

it('shows the setting another window asks for', async () => {
  await show()
  choose('setting:settings-github-token')
  expect(showSetting).toHaveBeenCalledExactlyOnceWith('settings-github-token')
})

it('opens Settings with Command or Control and comma where there is no menu bar', async () => {
  await show(false)
  const press = (init: KeyboardEventInit) => window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ...init }))
  press({})
  press({ metaKey: true, shiftKey: true })
  expect(onNavigate).not.toHaveBeenCalled()
  press({ metaKey: true })
  press({ ctrlKey: true })
  expect(onNavigate.mock.calls).toEqual([['settings'], ['settings']])
})

it('leaves the comma to the menu bar where there is one', async () => {
  await show()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', metaKey: true }))
  expect(onNavigate).not.toHaveBeenCalled()
})

it('changes the text size and stops at the largest', async () => {
  await show()
  choose('textSmaller')
  expect(textSizeSignal.value).toBe('sm')
  for (let i = 0; i < 5; i++) choose('textBigger')
  expect(textSizeSignal.value).toBe('xl')
  choose('textDefault')
  expect(textSizeSignal.value).toBe('md')
})

it('logs a failure and carries on', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  setMenuBar.mockRejectedValue(new Error('nope'))
  await show()
  await vi.waitFor(() => expect(log).toHaveBeenCalled())
  log.mockRestore()
})

it("runs what the menu bar item opened the window for, and gives it the user's language", async () => {
  thisWindow.run = 'upgradeAll'
  await show()
  await vi.waitFor(() => expect(onUpgradeAll).toHaveBeenCalledOnce())
  await vi.waitFor(() => expect(setMenuBarLabels).toHaveBeenCalled())
  expect(setMenuBarLabels.mock.lastCall![0]).toMatchObject({ open: 'en:menu.openMead', quit: 'en:menu.quit' })
  thisWindow.run = undefined
})

it('carries out a mead:// link and brings the window forward', async () => {
  await show()
  choose('link:search:wget')
  expect(onLink).toHaveBeenCalledExactlyOnceWith({ kind: 'search', query: 'wget' })
  expect(focus).toHaveBeenCalledExactlyOnceWith('main')
  choose('link:install:cask:firefox')
  expect(onLink).toHaveBeenLastCalledWith({ kind: 'install', name: 'firefox', type: 'cask' })
  expect(onNavigate).not.toHaveBeenCalled()
})

it('ignores a link command it does not know', async () => {
  await show()
  choose('link:install::--force')
  choose('link:uninstall::jq')
  expect(onLink).not.toHaveBeenCalled()
  expect(onNavigate).not.toHaveBeenCalled()
})

it('opens the link the window was made for', async () => {
  thisWindow.run = 'link:updates'
  await show()
  expect(onLink).toHaveBeenCalledExactlyOnceWith({ kind: 'updates' })
  thisWindow.run = undefined
})

it('opens Security on the package a vulnerability notification was about', async () => {
  await show()
  choose('security:wget')
  expect(securityFocusSignal.value).toBe('wget')
  expect(onNavigate).toHaveBeenLastCalledWith('security')
  expect(focus).toHaveBeenCalledWith('main')
  onNavigate.mockClear()
  choose('security:user/tap/wget') // not a name mead opens
  expect(onNavigate).not.toHaveBeenCalled()
  securityFocusSignal.value = null
})

it('gives the menu bar item its vulnerability texts', async () => {
  await show()
  await vi.waitFor(() => expect(setMenuBarLabels).toHaveBeenCalled())
  expect(setMenuBarLabels.mock.lastCall![0]).toMatchObject({
    vulnerabilities: 'en:menu.vulnerabilities',
    vulnSeverity: { critical: 'en:menu.vulnSeverityCritical', unknown: 'en:menu.vulnSeverityUnknown' },
  })
})
