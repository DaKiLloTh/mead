// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/preact'

vi.mock('../lib/api', () => ({ api: {} }))
vi.mock('@wailsio/runtime', () => ({ Events: { On: () => () => {} } }))

import GuideCursor from './GuideCursor'
import { dismissPointer, pointAt, pointingSignal, resetGuideCursorForTests } from '../context/GuideCursorSignal'
import { resetScreenForTests, screenViewSignal } from '../context/ScreenContextSignal'

const rect = { left: 300, top: 200, width: 100, height: 30 }

function target(id = 'nav-updates') {
  const el = document.createElement('button')
  el.setAttribute('data-guide', id)
  el.textContent = 'Updates'
  el.getBoundingClientRect = () => ({ ...rect, right: 400, bottom: 230 }) as DOMRect
  el.scrollIntoView = vi.fn()
  document.body.append(el)
  return el
}

function reduceMotion(on: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: on && q.includes('reduce'),
    addEventListener() {},
    removeEventListener() {},
  })) as never
}

beforeEach(() => {
  resetGuideCursorForTests()
  resetScreenForTests()
  screenViewSignal.value = 'updates'
  Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: 700, configurable: true })
  reduceMotion(false)
})
afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

/** Points, then lets Preact run the effects it schedules (they wait for a frame or a timer). */
async function show(id: string, tip: string, holdMs?: number) {
  await act(async () => {
    await pointAt(id, tip, holdMs)
  })
  await waitFor(() => expect(document.querySelector('[data-testid="guide-ring"]')).not.toBeNull())
}
const flush = () => new Promise((r) => setTimeout(r, 60))
const px = (el: HTMLElement, prop: 'left' | 'top') => parseFloat(el.style[prop])

describe('GuideCursor', () => {
  it('draws nothing until Meadow points', () => {
    const v = render(<GuideCursor />)
    expect(v.queryByTestId('guide-ring')).toBeNull()
    expect(v.getByTestId('guide-live').textContent).toBe('')
  })

  it('rings the control, shows the tip and announces it, without taking focus', async () => {
    const el = target()
    const v = render(<GuideCursor />)
    await show('nav-updates', 'Updates are here')
    const ring = v.getByTestId('guide-ring')
    expect(px(ring, 'left')).toBe(rect.left - 4)
    expect(px(ring, 'top')).toBe(rect.top - 4)
    expect(ring.style.width).toBe('108px')
    expect(v.getByTestId('guide-tip').textContent).toBe('Updates are here')
    expect(v.getByTestId('guide-live').textContent).toBe('Updates are here')
    expect(v.getByTestId('guide-live').getAttribute('aria-live')).toBe('polite')
    // The drawing is hidden from assistive tech, so the tip is spoken once, by the live region.
    expect(v.getByTestId('guide-cursor').getAttribute('aria-hidden')).toBe('true')
    expect(el.scrollIntoView).toHaveBeenCalled()
    expect(document.activeElement).not.toBe(el)
    expect(v.getByTestId('guide-cursor').className).toContain('pointer-events-none')
  })

  it('flies the bee from where it starts to the control', async () => {
    target()
    const v = render(<GuideCursor />)
    await show('nav-updates', 'Here')
    const bee = v.getByTestId('guide-bee')
    const start = bee.style.transform
    expect(bee.className).not.toContain('guide-bee-flying')
    await act(async () => {
      await flush()
      await flush()
    })
    expect(bee.className).toContain('guide-bee-flying')
    expect(bee.style.transform).not.toBe(start)
    // It lands beside the control, not on top of it.
    const m = /translate\(([\d.]+)px, ([\d.]+)px\)/.exec(bee.style.transform)!
    expect(parseFloat(m[2])).toBeGreaterThan(rect.top + rect.height)
  })

  it('does not fly with reduced motion: ring and tip, the bee already in place', async () => {
    reduceMotion(true)
    target()
    const v = render(<GuideCursor />)
    await show('nav-updates', 'Here')
    const bee = v.getByTestId('guide-bee')
    expect(bee.className).not.toContain('guide-bee-flying')
    expect(v.getByTestId('guide-ring')).toBeTruthy()
    expect(v.getByTestId('guide-tip').textContent).toBe('Here')
    expect(bee.style.transform).toMatch(/translate\(/)
  })

  it('goes after its hold time', async () => {
    target()
    const v = render(<GuideCursor />)
    await show('nav-updates', 'Short', 150)
    expect(v.queryByTestId('guide-ring')).not.toBeNull()
    await waitFor(() => expect(v.queryByTestId('guide-ring')).toBeNull())
  })

  it('goes on a click, which is not stopped', async () => {
    const el = target()
    const click = vi.fn()
    el.addEventListener('pointerdown', click)
    const v = render(<GuideCursor />)
    await show('nav-updates', 'Here')
    await act(async () => {
      el.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(v.queryByTestId('guide-ring')).toBeNull()
    expect(click).toHaveBeenCalled()
  })

  it('goes on Escape before Escape reaches anything else', async () => {
    target()
    const elsewhere = vi.fn()
    document.body.addEventListener('keydown', elsewhere)
    const v = render(<GuideCursor />)
    await show('nav-updates', 'Here')
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(v.queryByTestId('guide-ring')).toBeNull()
    expect(elsewhere).not.toHaveBeenCalled()
    // With nothing showing, Escape is left alone.
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(elsewhere).toHaveBeenCalledTimes(1)
  })

  it('rings the label around an input, and stays at the edge of the window', async () => {
    const label = document.createElement('label')
    label.getBoundingClientRect = () =>
      ({ left: 900, top: 650, width: 90, height: 40, right: 990, bottom: 690 }) as DOMRect
    const input = document.createElement('input')
    input.setAttribute('data-guide', 'installed-filter')
    input.getBoundingClientRect = () =>
      ({ left: 930, top: 655, width: 50, height: 30, right: 980, bottom: 685 }) as DOMRect
    label.append(input)
    document.body.append(label)
    screenViewSignal.value = 'installed'
    const v = render(<GuideCursor />)
    await show('installed-filter', 'A long tip that is wide enough to need room beside the bee')
    expect(px(v.getByTestId('guide-ring'), 'left')).toBe(896)
    const tip = v.getByTestId('guide-tip')
    expect(px(tip, 'left') + 256).toBeLessThanOrEqual(1000)
    expect(px(tip, 'top')).toBeLessThan(650)
  })

  it('puts itself in the top layer, so it shows over dialogs', async () => {
    target()
    const show = vi.fn()
    ;(HTMLElement.prototype as unknown as { showPopover: () => void }).showPopover = show
    const v = render(<GuideCursor />)
    expect(v.getByTestId('guide-cursor').hasAttribute('popover')).toBe(true)
    await show('nav-updates', 'Here')
    expect(show).toHaveBeenCalled()
    delete (HTMLElement.prototype as unknown as { showPopover?: () => void }).showPopover
  })

  it('drops the pointer when the control goes away', async () => {
    const el = target()
    render(<GuideCursor />)
    await show('nav-updates', 'Here')
    expect(pointingSignal.value).not.toBeNull()
    el.remove()
    await act(async () => {
      pointingSignal.value = { ...pointingSignal.value!, n: 99 }
    })
    expect(pointingSignal.value).toBeNull()
    dismissPointer()
  })
})
