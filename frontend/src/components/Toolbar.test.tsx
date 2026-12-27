// @vitest-environment happy-dom
import { signal } from '@preact/signals'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { capabilitiesSignal } from '../context/CapabilitiesSignal'
import { defaultCapabilities } from '../context/capabilitiesCache'
import { systemInfoSignal } from '../context/SystemInfoSignal'
import { HoldToolbar } from '../context/ToolbarSignal'
import { languageSignal } from '../i18n'
import type { SystemInfo, ToolbarState } from '../lib/api'

const handlers = new Map<string, () => void>()
vi.mock('@wailsio/runtime', () => ({
  Events: {
    On: (name: string, fn: () => void) => {
      handlers.set(name, fn)
      return () => handlers.delete(name)
    },
  },
}))

let language = 'en'
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => `${language}:${key}` }),
}))

const setToolbar = vi.fn<(state: ToolbarState) => Promise<void>>()
vi.mock('../lib/api', () => ({ api: { setToolbar: (state: ToolbarState) => setToolbar(state) } }))

import Toolbar from './Toolbar'

let left = 248
let resized = () => {}
vi.stubGlobal(
  'ResizeObserver',
  class {
    constructor(callback: () => void) {
      resized = callback
    }
    observe() {
      resized()
    }
    disconnect() {}
  }
)

const titleKey = signal('dashboard')
const updating = signal(false)
const onUpdate = vi.fn()
const sent = () => setToolbar.mock.lastCall?.[0]

function setCaps(hasNativeToolbar: boolean) {
  capabilitiesSignal.value = { caps: { ...defaultCapabilities, hasNativeToolbar }, loading: false, error: null }
}

beforeEach(() => {
  left = 248
  language = 'en'
  languageSignal.value = 'en'
  titleKey.value = 'dashboard'
  updating.value = false
  setToolbar.mockReset().mockResolvedValue(undefined)
  onUpdate.mockReset()
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(left, 0, 100, 0))
  systemInfoSignal.value = { info: null, loading: true, error: null }
})
afterEach(cleanup)

describe("Toolbar in the window's own toolbar", () => {
  it('sends the title, labels and where the title starts', async () => {
    setCaps(true)
    render(<Toolbar titleKey={titleKey} updating={updating} onUpdate={onUpdate} />)
    await vi.waitFor(() => expect(sent()).toBeTruthy())
    expect(sent()).toEqual({
      title: 'en:dashboard',
      subtitle: '',
      searchLabel: 'en:app.viewTitles.search',
      searchHint: 'en:commandPalette.placeholder (⌘K)',
      updateLabel: 'en:common.updateHomebrew',
      updating: false,
      enabled: true,
      titleLeft: 248,
    })
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('follows the page, the Homebrew version, an update, the language and the text size', async () => {
    setCaps(true)
    render(<Toolbar titleKey={titleKey} updating={updating} onUpdate={onUpdate} />)
    act(() => {
      titleKey.value = 'installed'
    })
    await vi.waitFor(() => expect(sent()?.title).toBe('en:installed'))

    const info = { brewVersion: 'Homebrew 7.0.21', homebrewLastUpdated: '' } as SystemInfo
    act(() => {
      systemInfoSignal.value = { info, loading: false, error: null }
    })
    await vi.waitFor(() =>
      expect(sent()?.subtitle).toBe('Homebrew 7.0.21 · en:common.lastUpdatedLabel en:common.lastUpdatedUnknown')
    )

    act(() => {
      updating.value = true
    })
    await vi.waitFor(() => expect(sent()?.updating).toBe(true))

    language = 'de'
    act(() => {
      languageSignal.value = 'de'
    })
    await vi.waitFor(() => expect(sent()?.updateLabel).toBe('de:common.updateHomebrew'))

    left = 310
    act(() => resized())
    await vi.waitFor(() => expect(sent()?.titleLeft).toBe(310))
  })

  it('turns the buttons off while any dialog is open', async () => {
    setCaps(true)
    render(<Toolbar titleKey={titleKey} updating={updating} onUpdate={onUpdate} />)
    const first = render(<HoldToolbar />)
    const second = render(<HoldToolbar />)
    await vi.waitFor(() => expect(sent()?.enabled).toBe(false))
    act(() => first.unmount())
    await vi.waitFor(() => expect(sent()?.enabled).toBe(false))
    act(() => second.unmount())
    await vi.waitFor(() => expect(sent()?.enabled).toBe(true))
  })

  it('updates Homebrew when its button is clicked', async () => {
    setCaps(true)
    const { unmount } = render(<Toolbar titleKey={titleKey} updating={updating} onUpdate={onUpdate} />)
    await vi.waitFor(() => expect(handlers.has('toolbar:update')).toBe(true))
    handlers.get('toolbar:update')!()
    expect(onUpdate).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(document.documentElement.dataset.nativeToolbar).toBe(''))
    unmount()
    await vi.waitFor(() => expect(handlers.has('toolbar:update')).toBe(false))
    await vi.waitFor(() => expect(document.documentElement.dataset.nativeToolbar).toBeUndefined())
  })

  it('sends nothing until it knows there is a toolbar', async () => {
    capabilitiesSignal.value = { caps: null, loading: true, error: null }
    render(<Toolbar titleKey={titleKey} updating={updating} onUpdate={onUpdate} />)
    expect(setToolbar).not.toHaveBeenCalled()
    act(() => setCaps(true))
    await vi.waitFor(() => expect(setToolbar).toHaveBeenCalled())
  })

  it('logs a failure and carries on', async () => {
    setCaps(true)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    setToolbar.mockRejectedValue(new Error('nope'))
    render(<Toolbar titleKey={titleKey} updating={updating} onUpdate={onUpdate} />)
    await vi.waitFor(() => expect(log).toHaveBeenCalled())
    log.mockRestore()
  })
})

describe('Toolbar drawn on the page', () => {
  it('has the title and a button that updates Homebrew', () => {
    setCaps(false)
    render(<Toolbar titleKey={titleKey} updating={updating} onUpdate={onUpdate} />)
    expect(screen.getByText('en:dashboard')).toBeTruthy()
    expect(screen.getByRole('banner').className).toContain('bg-floor')
    const button = screen.getByRole('button') as HTMLButtonElement
    fireEvent.click(button)
    expect(onUpdate).toHaveBeenCalledOnce()
    act(() => {
      updating.value = true
    })
    expect(button.disabled).toBe(true)
    expect(setToolbar).not.toHaveBeenCalled()
  })

  it('shows the shortcut as two readable keycaps', () => {
    setCaps(false)
    render(<Toolbar titleKey={titleKey} updating={updating} onUpdate={onUpdate} />)
    const keys = Array.from(document.querySelectorAll('kbd'))
    expect(keys.map((k) => k.textContent)).toEqual(['\u2318', 'K'])
    for (const k of keys) expect(k.className).toContain('keycap')
  })
})
