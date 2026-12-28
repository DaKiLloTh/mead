// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/preact'
import { installedPackagesSignal } from '../context/InstalledPackagesSignal'
import { capabilitiesSignal } from '../context/CapabilitiesSignal'
import { openMoveTabSignal } from '../context/MoveSignal'
import { dialogOpenSignal } from '../context/ToolbarSignal'
import { chatEnabledSignal, panelOpenSignal, resetChatForTests } from '../context/AssistantChatSignal'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: { name?: string }) => (o?.name ? `${key}|${o.name}` : key),
    i18n: { language: 'en' },
  }),
}))
vi.mock('./PackageDetailModal', () => ({ default: () => null }))
const chooseProjectFolder = vi.hoisted(() => vi.fn())
vi.mock('../context/ProjectSetupSignal', () => ({ chooseProjectFolder }))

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
    const active = () => [...container.querySelectorAll('li[data-active="true"]')]

    expect(active()).toHaveLength(1)
    expect(active()[0].className).toContain('nav-active')

    const second = container.querySelectorAll('li[role="option"]')[1]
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

describe('CommandPalette combobox semantics', () => {
  it('names the dialog and wires the input to the listbox through aria-activedescendant', async () => {
    capabilitiesSignal.value = { caps: macCaps, loading: false, error: null }
    const { container } = render(<CommandPalette defaultOpen onNavigate={vi.fn()} />)
    const input = container.querySelector('[role="combobox"]')!
    const list = container.querySelector('[role="listbox"]')!
    expect(container.querySelector('dialog')?.getAttribute('aria-label')).toBe('commandPalette.dialogLabel')
    expect(input.getAttribute('aria-controls')).toBe(list.id)
    expect(input.getAttribute('aria-label')).toBeTruthy()
    const options = container.querySelectorAll('[role="option"]')
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id)
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    await vi.waitFor(() => expect(input.getAttribute('aria-activedescendant')).toBe(options[1].id))
    expect(options[1].getAttribute('aria-selected')).toBe('true')
    expect(options[0].getAttribute('aria-selected')).toBe('false')
  })

  it('hides the backdrop close button from the tab order and the accessibility tree', () => {
    const { container } = render(<CommandPalette defaultOpen onNavigate={vi.fn()} />)
    const backdrop = container.querySelector('.modal-backdrop button')!
    expect(backdrop.getAttribute('tabindex')).toBe('-1')
    expect(backdrop.getAttribute('aria-hidden')).toBe('true')
  })
})

describe('CommandPalette chat command', () => {
  beforeEach(resetChatForTests)

  it('lists no chat command until the chat is turned on', () => {
    capabilitiesSignal.value = { caps: macCaps, loading: false, error: null }
    const { queryByText } = render(<CommandPalette defaultOpen onNavigate={vi.fn()} />)
    expect(queryByText('assistant.paletteLabel|Meadow')).toBeNull()
  })

  it('lists it once on, finds it by typing, and opens the panel from it', async () => {
    capabilitiesSignal.value = { caps: macCaps, loading: false, error: null }
    chatEnabledSignal.value = true
    const { getByText, container } = render(<CommandPalette defaultOpen onNavigate={vi.fn()} />)
    expect(getByText('assistant.paletteLabel|Meadow')).toBeTruthy()
    fireEvent.input(container.querySelector('input')!, { target: { value: 'assistant' } })
    await vi.waitFor(() => expect(container.querySelectorAll('li[role="option"]')).toHaveLength(1))
    fireEvent.click(getByText('assistant.paletteLabel|Meadow'))
    await vi.waitFor(() => expect(panelOpenSignal.value).toBe(true))
  })
})

describe('CommandPalette move to a new Mac command', () => {
  it('is listed, found by words people type, and opens the Maintenance tab', async () => {
    capabilitiesSignal.value = { caps: macCaps, loading: false, error: null }
    openMoveTabSignal.value = false
    const onNavigate = vi.fn()
    const { getByText, container } = render(<CommandPalette defaultOpen onNavigate={onNavigate} />)
    expect(getByText('moveMac.title')).toBeTruthy()
    for (const word of ['migrate', 'new mac', 'export']) {
      fireEvent.input(container.querySelector('input')!, { target: { value: word } })
      await vi.waitFor(() => expect(container.textContent).toContain('moveMac.title'))
    }
    fireEvent.input(container.querySelector('input')!, { target: { value: 'zzzz' } })
    await vi.waitFor(() => expect(container.textContent).not.toContain('moveMac.title'))
    fireEvent.input(container.querySelector('input')!, { target: { value: 'move' } })
    await vi.waitFor(() => expect(container.textContent).toContain('moveMac.title'))
    fireEvent.click(getByText('moveMac.title'))
    expect(onNavigate).toHaveBeenCalledWith('maintenance')
    expect(openMoveTabSignal.value).toBe(true)
  })
})

describe('CommandPalette set up a project command', () => {
  it('is there with Meadow off, is found by words people type, and starts the project card', async () => {
    capabilitiesSignal.value = { caps: macCaps, loading: false, error: null }
    chatEnabledSignal.value = false
    const { getByText, container } = render(<CommandPalette defaultOpen onNavigate={vi.fn()} />)
    expect(getByText('projectSetup.paletteLabel')).toBeTruthy()
    for (const word of ['project', 'folder', 'repo']) {
      fireEvent.input(container.querySelector('input')!, { target: { value: word } })
      await vi.waitFor(() => expect(container.textContent).toContain('projectSetup.paletteLabel'))
    }
    fireEvent.input(container.querySelector('input')!, { target: { value: 'zzzz' } })
    await vi.waitFor(() => expect(container.textContent).not.toContain('projectSetup.paletteLabel'))
    fireEvent.input(container.querySelector('input')!, { target: { value: 'project' } })
    await vi.waitFor(() => expect(container.textContent).toContain('projectSetup.paletteLabel'))
    fireEvent.click(getByText('projectSetup.paletteLabel'))
    await vi.waitFor(() => expect(chooseProjectFolder).toHaveBeenCalledTimes(1))
    expect(container.querySelector('dialog')!.open).toBe(false)
  })
})
