// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/preact'
import { installedPackagesSignal } from '../context/InstalledPackagesSignal'
import { capabilitiesSignal } from '../context/CapabilitiesSignal'
import { dialogOpenSignal } from '../context/ToolbarSignal'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))
vi.mock('./PackageDetailModal', () => ({ default: () => null }))

const handlers = new Map<string, () => void>()
vi.mock('@wailsio/runtime', () => ({
  Events: {
    On: (name: string, fn: () => void) => {
      handlers.set(name, fn)
      return () => handlers.delete(name)
    },
  },
}))

import CommandPalette from './CommandPalette'

const macCaps = {
  hasGatekeeper: true,
  hasAppStore: true,
  hasTimeMachine: true,
  hasTouchID: true,
  hasAppAdoption: true,
  hasAppBundles: true,
  hasFinder: true,
  hasFloatingTitleBar: true,
  hasNativeToolbar: true,
  hasNativeMenus: true,
  hasSeparateWindows: true,
  hasCmdModifierKey: true,
}
const linuxCaps = {
  ...macCaps,
  hasAppStore: false,
  hasAppAdoption: false,
  hasAppBundles: false,
  hasFinder: false,
  hasFloatingTitleBar: false,
  hasNativeToolbar: false,
  hasNativeMenus: false,
  hasSeparateWindows: false,
  hasCmdModifierKey: false,
}

beforeEach(() => {
  installedPackagesSignal.value = { packages: [], loading: false, error: null }
})
afterEach(cleanup)

describe('CommandPalette from the window toolbar', () => {
  it('opens on its search button, and turns the toolbar off until it closes', async () => {
    capabilitiesSignal.value = { caps: macCaps, loading: false, error: null }
    const { container, unmount } = render(<CommandPalette onNavigate={vi.fn()} />)
    await vi.waitFor(() => expect(dialogOpenSignal.value).toBe(false))

    await vi.waitFor(() => expect(handlers.has('toolbar:search')).toBe(true))
    act(() => handlers.get('toolbar:search')!())
    expect(container.querySelector('dialog')!.open).toBe(true)
    await vi.waitFor(() => expect(dialogOpenSignal.value).toBe(true))

    fireEvent.keyDown(window, { key: 'Escape' })
    await vi.waitFor(() => expect(dialogOpenSignal.value).toBe(false))

    unmount()
    await vi.waitFor(() => expect(handlers.has('toolbar:search')).toBe(false))
  })
})

describe('CommandPalette keyboard shortcut (issue #192)', () => {
  it('on a platform with a Cmd key, Cmd+K opens and toggles it, Ctrl+K does nothing', async () => {
    capabilitiesSignal.value = { caps: macCaps, loading: false, error: null }
    const { container } = render(<CommandPalette onNavigate={vi.fn()} />)
    const isOpen = () => container.querySelector('dialog')!.open
    expect(isOpen()).toBe(false)

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(isOpen()).toBe(false)

    fireEvent.keyDown(window, { key: 'k', metaKey: true })
    await vi.waitFor(() => expect(isOpen()).toBe(true))

    fireEvent.keyDown(window, { key: 'k', metaKey: true })
    await vi.waitFor(() => expect(isOpen()).toBe(false))
  })

  it('on a platform with no Cmd key, Ctrl+K opens it and Cmd+K does nothing', async () => {
    capabilitiesSignal.value = { caps: linuxCaps, loading: false, error: null }
    const { container } = render(<CommandPalette onNavigate={vi.fn()} />)
    const isOpen = () => container.querySelector('dialog')!.open

    fireEvent.keyDown(window, { key: 'k', metaKey: true })
    expect(isOpen()).toBe(false)

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await vi.waitFor(() => expect(isOpen()).toBe(true))
  })

  it('shows the Cmd glyph in App.tsx-style hints only on a platform with a Cmd key', async () => {
    // The hint itself lives in App.tsx, not here; this covers the shared
    // helper it and CommandPalette both call, via its real export, so a
    // future change to one can't drift from the other undetected.
    const { primaryShortcutModifierLabel } = await import('../lib/navCapabilities')
    expect(primaryShortcutModifierLabel(macCaps)).toBe('⌘')
    expect(primaryShortcutModifierLabel(linuxCaps)).toBe('Ctrl')
  })
})

describe('CommandPalette selected row (issue #354)', () => {
  it('marks the selected row, and scrolls it into view on ArrowDown and ArrowUp only', async () => {
    capabilitiesSignal.value = { caps: macCaps, loading: false, error: null }
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const { container } = render(<CommandPalette defaultOpen onNavigate={vi.fn()} />)
    const input = container.querySelector('input')!
    const active = () => [...container.querySelectorAll('button[data-active="true"]')]

    expect(active()).toHaveLength(1)
    expect(active()[0].className).toContain('bg-primary')

    const second = container.querySelectorAll('li button')[1]
    fireEvent.mouseEnter(second)
    await vi.waitFor(() => expect(active()[0]).toBe(second))
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    expect(scroll).not.toHaveBeenCalled()

    fireEvent.keyDown(input, { key: 'ArrowDown' })
    await vi.waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: 'nearest' }))
    scroll.mockClear()
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    await vi.waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: 'nearest' }))
  })
})

describe('CommandPalette as a modal dialog (issue #388)', () => {
  it('opens with showModal so focus is trapped, and Escape asks it to close', async () => {
    capabilitiesSignal.value = { caps: macCaps, loading: false, error: null }
    const { container } = render(<CommandPalette defaultOpen onNavigate={vi.fn()} />)
    const dialog = container.querySelector('dialog')!
    await vi.waitFor(() => expect(dialog.open).toBe(true))
    expect(dialog.className).not.toContain('modal-open')

    const cancel = new Event('cancel', { cancelable: true })
    fireEvent(dialog, cancel)
    expect(cancel.defaultPrevented).toBe(true)
    await vi.waitFor(() => expect(dialog.open).toBe(false))
  })
})
