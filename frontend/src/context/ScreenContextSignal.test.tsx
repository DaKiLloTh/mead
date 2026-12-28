// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/preact'
import {
  captureScreen,
  chipText,
  describeScreen,
  resetScreenForTests,
  screenFiltersSignal,
  screenForMessage,
  screenPackageSignal,
  screenSharingSignal,
  screenViewSignal,
  setScreenSharing,
  useScreenReport,
} from './ScreenContextSignal'
import { signal } from '@preact/signals'

beforeEach(() => {
  resetScreenForTests()
  localStorage.clear()
})
afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

const t = ((key: string, o?: Record<string, unknown>) => `${key}${o ? JSON.stringify(o) : ''}`) as never

describe('screen context', () => {
  it('starts on the dashboard with nothing selected', () => {
    const c = captureScreen()
    expect(c).toMatchObject({
      view: 'dashboard',
      viewTitle: 'Dashboard',
      pkg: null,
      dialog: '',
      errors: [],
      filters: [],
    })
    expect(describeScreen(c)).toBe('view: Dashboard')
  })

  it('describes the view, package, dialog, filters and errors it is showing', () => {
    document.body.innerHTML = `
      <dialog open aria-label="Package details"></dialog>
      <div role="alert">Could not load  the
        list</div>`
    // happy-dom has no layout, so give the alert a box.
    document.querySelector('[role="alert"]')!.getBoundingClientRect = () => ({ width: 10, height: 10 }) as DOMRect
    screenViewSignal.value = 'installed'
    screenPackageSignal.value = { name: 'wget', isCask: false }
    screenFiltersSignal.value = { installed: ['tab: outdated', 'search: “pdf”'] }
    expect(describeScreen(captureScreen())).toBe(
      [
        'view: Installed',
        'selected package: wget (formula)',
        'open dialog: Package details',
        'filters: tab: outdated; search: “pdf”',
        'errors showing:',
        '- Could not load the list',
      ].join('\n')
    )
  })

  it('names the dialog from aria-labelledby, and takes the one on top', () => {
    document.body.innerHTML = `<dialog open aria-label="Bottom"></dialog><h3 id="x">Upgrade preview</h3><dialog open aria-labelledby="x"></dialog>`
    expect(captureScreen().dialog).toBe('Upgrade preview')
  })

  it('leaves out hidden alerts, the chat panel own alerts, repeats and more than three', () => {
    const box = () => ({ width: 5, height: 5 }) as DOMRect
    document.body.innerHTML = `
      <div role="alert" id="hidden">Hidden</div>
      <aside class="assistant-panel"><div role="alert" id="chat">Chat failed</div></aside>
      <div role="alert" id="a">A</div><div role="alert" id="a2">A</div>
      <div role="alert" id="b">B</div><div role="alert" id="c">C</div><div role="alert" id="d">D</div>`
    for (const id of ['chat', 'a', 'a2', 'b', 'c', 'd']) document.getElementById(id)!.getBoundingClientRect = box
    expect(captureScreen().errors).toEqual(['A', 'B', 'C'])
  })

  it('cuts a long error', () => {
    document.body.innerHTML = `<div role="alert">${'x'.repeat(500)}</div>`
    document.querySelector('[role="alert"]')!.getBoundingClientRect = () => ({ width: 5, height: 5 }) as DOMRect
    const [e] = captureScreen().errors
    expect(e.length).toBeLessThanOrEqual(241)
    expect(e.endsWith('…')).toBe(true)
  })

  it('says it in plain words for the chip', () => {
    const words = chipText(
      {
        view: 'installed',
        viewTitle: 'Installed',
        pkg: { name: 'wget', isCask: false },
        dialog: 'D',
        errors: ['e', 'f'],
        filters: ['tab: all'],
      },
      t
    )
    expect(words).toContain('assistant.ctxView{"view":"Installed"}')
    expect(words).toContain('assistant.ctxPackage{"name":"wget"}')
    expect(words).toContain('assistant.ctxDialog{"name":"D"}')
    expect(words).toContain('tab: all')
    expect(words).toContain('assistant.ctxErrors{"count":2}')
  })

  it('reports nothing about notes or tags, only what the view reports', () => {
    screenFiltersSignal.value = {}
    const text = describeScreen(captureScreen())
    expect(text).not.toMatch(/note|tag/i)
  })
})

describe('sharing', () => {
  it('is on by default and remembers the choice', () => {
    expect(screenSharingSignal.value).toBe(true)
    expect(screenForMessage()).toContain('view: ')
    setScreenSharing(false)
    expect(localStorage.getItem('meadowScreenContext')).toBe('off')
    expect(screenForMessage()).toBe('')
    setScreenSharing(true)
    expect(screenForMessage()).toContain('view: ')
  })

  it('follows a change made in another window', () => {
    localStorage.setItem('meadowScreenContext', 'off')
    window.dispatchEvent(new StorageEvent('storage', { key: 'meadowScreenContext' }))
    expect(screenSharingSignal.value).toBe(false)
    localStorage.setItem('meadowScreenContext', 'on')
    window.dispatchEvent(new StorageEvent('storage', { key: 'meadowScreenContext' }))
    expect(screenSharingSignal.value).toBe(true)
  })
})

describe('useScreenReport', () => {
  it('reports while mounted, follows its signals and is gone with the view', async () => {
    const tab = signal('all')
    function View() {
      useScreenReport('demo', () => [`tab: ${tab.value}`, ''])
      return null
    }
    const v = render(<View />)
    expect(screenFiltersSignal.value).toEqual({ demo: ['tab: all'] })
    act(() => {
      tab.value = 'cask'
    })
    expect(screenFiltersSignal.value).toEqual({ demo: ['tab: cask'] })
    act(() => v.unmount())
    await waitFor(() => expect(screenFiltersSignal.value).toEqual({}))
  })
})
