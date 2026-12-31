// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  uiReport: vi.fn(),
  handler: null as null | ((e: { data: unknown }) => void),
}))
vi.mock('../lib/api', () => ({ api: { uiReport: m.uiReport } }))
vi.mock('@wailsio/runtime', () => ({
  Events: {
    On: (_n: string, fn: (e: { data: unknown }) => void) => {
      m.handler = fn
      return () => {}
    },
  },
}))

import {
  handleUIEvent,
  pointAt,
  pointingSignal,
  pointerAnnouncementSignal,
  resetGuideCursorForTests,
  startGuideEvents,
} from './GuideCursorSignal'
import { viewRequestSignal } from './NavigationSignal'
import { chatEnabledSignal, panelOpenSignal, resetChatForTests } from './AssistantChatSignal'
import { resetScreenForTests, screenViewSignal } from './ScreenContextSignal'
import { resetSettingsForTests, settingsTabSignal } from './SettingsSignal'

function addGuide(id: string) {
  const el = document.createElement('button')
  el.setAttribute('data-guide', id)
  el.getBoundingClientRect = () => ({ left: 10, top: 10, width: 80, height: 30 }) as DOMRect
  document.body.append(el)
  return el
}

beforeEach(() => {
  vi.useFakeTimers()
  m.uiReport.mockReset().mockResolvedValue(undefined)
  resetGuideCursorForTests()
  resetScreenForTests()
  resetChatForTests()
  viewRequestSignal.value = null
})
afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('pointAt', () => {
  it('shows the pointer at a control that is on screen', async () => {
    addGuide('updates-upgrade-all')
    screenViewSignal.value = 'updates'
    const r = await pointAt('updates-upgrade-all', 'Review first')
    expect(r.ok).toBe(true)
    expect(r.message).toContain('Upgrade all')
    expect(r.message).toContain('not clicked')
    expect(pointingSignal.value).toMatchObject({ id: 'updates-upgrade-all', tip: 'Review first' })
    expect(pointerAnnouncementSignal.value).toBe('Review first')
    expect(viewRequestSignal.value).toBeNull()
  })

  it('uses the control name when there is no tip, and gives longer tips longer to be read', async () => {
    addGuide('nav-updates')
    await pointAt('nav-updates')
    expect(pointingSignal.value?.tip).toBe('Updates')
    expect(pointingSignal.value?.holdMs).toBe(5000 + 'Updates'.length * 50)
    await pointAt('nav-updates', 'x', 1234)
    expect(pointingSignal.value?.holdMs).toBe(1234)
  })

  it('opens the control view first when it is in another one, then points', async () => {
    screenViewSignal.value = 'dashboard'
    const p = pointAt('maintenance-doctor', 'Run it here')
    // The view appears a moment after it is asked for.
    setTimeout(() => addGuide('maintenance-doctor'), 120)
    await vi.advanceTimersByTimeAsync(300)
    const r = await p
    expect(viewRequestSignal.value?.view).toBe('maintenance')
    expect(r.ok).toBe(true)
    expect(r.message).toContain('Maintenance view')
  })

  it('says what a control needs when it is not on screen', async () => {
    const p = pointAt('detail-install', 'x')
    await vi.advanceTimersByTimeAsync(2000)
    const r = await p
    expect(r.ok).toBe(false)
    expect(r.message).toContain("isn't on screen")
    expect(r.message).toContain('a package dialog open, not installed')
    expect(pointingSignal.value).toBeNull()
  })

  it('refuses an id it does not know', async () => {
    const r = await pointAt('made-up')
    expect(r.ok).toBe(false)
    expect(r.message).toContain('ui_map')
  })

  it('opens the chat panel for its own controls', async () => {
    chatEnabledSignal.value = true
    addGuide('assistant-input')
    await pointAt('assistant-input')
    expect(panelOpenSignal.value).toBe(true)
  })

  it('does not point at a control behind an open modal dialog', async () => {
    addGuide('nav-updates')
    const d = document.createElement('dialog')
    d.setAttribute('aria-labelledby', 'dlg-t')
    d.innerHTML = '<h3 id="dlg-t">First-run setup</h3><button>Close</button>'
    document.body.append(d)
    d.setAttribute('open', '')
    const isModal = (q: string): boolean => q === ':modal'
    d.matches = isModal as unknown as typeof d.matches // happy-dom has no :modal
    const r = await pointAt('nav-updates', 'here')
    expect(r.ok).toBe(false)
    expect(r.message).toContain('behind an open dialog ("First-run setup")')
    expect(r.message).toContain('close the dialog')
    expect(pointingSignal.value).toBeNull()
    expect(pointerAnnouncementSignal.value).toBe('')
  })

  it('ignores a dialog that is open but not modal', async () => {
    addGuide('nav-updates')
    const d = document.createElement('dialog')
    d.setAttribute('open', '')
    document.body.append(d)
    expect((await pointAt('nav-updates', 'here')).ok).toBe(true)
  })

  it('still points at a control inside the open dialog', async () => {
    const d = document.createElement('dialog')
    document.body.append(d)
    const el = addGuide('detail-close')
    d.append(el)
    d.setAttribute('open', '')
    const isModal = (q: string): boolean => q === ':modal'
    d.matches = isModal as unknown as typeof d.matches // happy-dom has no :modal
    const r = await pointAt('detail-close', 'here')
    expect(r.ok).toBe(true)
  })

  it('does not point at a control the chat panel covers', async () => {
    const el = addGuide('nav-updates')
    const panel = document.createElement('div')
    panel.id = 'assistant-panel'
    document.body.append(panel)
    const at = vi.fn(() => panel)
    document.elementFromPoint = at
    const r = await pointAt('nav-updates', 'here')
    expect(at).toHaveBeenCalledWith(50, 25)
    expect(r.ok).toBe(false)
    expect(r.message).toContain('covered by the chat panel')
    expect(pointingSignal.value).toBeNull()
    // Nothing on top of it: it is shown.
    document.elementFromPoint = vi.fn(() => el)
    expect((await pointAt('nav-updates', 'here')).ok).toBe(true)
  })

  it('never clicks or focuses the control', async () => {
    const el = addGuide('nav-installed')
    const click = vi.fn()
    el.addEventListener('click', click)
    el.addEventListener('focus', click)
    await pointAt('nav-installed', 'here')
    expect(click).not.toHaveBeenCalled()
    expect(document.activeElement).not.toBe(el)
  })
})

describe('pointing into Settings', () => {
  it('shows the tab the control is on', async () => {
    resetSettingsForTests()
    screenViewSignal.value = 'settings'
    addGuide('settings-mirrors')
    expect((await pointAt('settings-mirrors', 'here')).ok).toBe(true)
    expect(settingsTabSignal.value).toBe('advanced')
  })
})

describe('handleUIEvent', () => {
  it('opens a view for ui_open_view and says so', async () => {
    await handleUIEvent({ id: 7, action: 'ui_open_view', target: 'security' })
    expect(viewRequestSignal.value?.view).toBe('security')
    expect(m.uiReport).toHaveBeenCalledWith(7, true, 'Opened the Security view.')
  })

  it('points for ui_point and reports success or the reason', async () => {
    addGuide('nav-history')
    await handleUIEvent({ id: 8, action: 'ui_point', target: 'nav-history', tip: 'Here' })
    expect(m.uiReport).toHaveBeenLastCalledWith(8, true, expect.stringContaining('History'))
    const p = handleUIEvent({ id: 9, action: 'ui_point', target: 'detail-close' })
    await vi.advanceTimersByTimeAsync(2000)
    await p
    expect(m.uiReport).toHaveBeenLastCalledWith(9, false, expect.stringContaining("isn't on screen"))
  })

  it('follows the assistant:ui event once started', async () => {
    startGuideEvents()
    startGuideEvents()
    expect(m.handler).not.toBeNull()
    m.handler!({ data: { id: 3, action: 'ui_open_view', target: 'taps' } })
    await vi.advanceTimersByTimeAsync(0)
    expect(viewRequestSignal.value?.view).toBe('taps')
  })

  it('survives a failure to answer', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    m.uiReport.mockRejectedValue(new Error('gone'))
    await handleUIEvent({ id: 1, action: 'ui_open_view', target: 'taps' })
    expect(err).toHaveBeenCalled()
    err.mockRestore()
  })
})
