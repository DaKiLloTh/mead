// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/preact'

const state = vi.hoisted(() => ({
  value: { toasts: [] as { id: string; type: string; message: string }[] },
}))
const fns = vi.hoisted(() => ({ dismissToast: vi.fn(), pauseToast: vi.fn(), resumeToast: vi.fn() }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ ...state.value, ...fns }) }))

import Toasts from './Toasts'
import { consoleHeightSignal } from '../context/ConsoleHeightSignal'

afterEach(() => {
  cleanup()
  consoleHeightSignal.value = 0
})

const toast = { id: '1', type: 'success', message: 'wget installed' }

describe('Toasts', () => {
  it('is a polite live region that stays mounted so announcements are heard', () => {
    state.value = { toasts: [] }
    const { container } = render(<Toasts />)
    expect(container.querySelector('[aria-live="polite"]')).toBeTruthy()
  })

  it('marks errors as alerts', () => {
    state.value = { toasts: [{ ...toast, type: 'error' }] }
    const { container } = render(<Toasts />)
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('wget installed')
  })

  it.each([
    ['success', 'border-l-success'],
    ['error', 'border-l-error'],
    ['info', 'border-l-primary'],
  ])('marks a %s toast with the honey surface and a %s edge', (type, edge) => {
    state.value = { toasts: [{ ...toast, type }] }
    const { container } = render(<Toasts />)
    const el = container.querySelector('.alert') as HTMLElement
    expect(el.className).toContain('bg-surface-hi')
    expect(el.className).toContain(edge)
  })

  it.each([[0], [40], [280], [333]])('sits above a job console measured at %ipx', (height) => {
    state.value = { toasts: [toast] }
    consoleHeightSignal.value = height
    const { container } = render(<Toasts />)
    expect((container.querySelector('.toast') as HTMLElement).style.bottom).toBe(`${height}px`)
  })

  it('moves when the console is resized', async () => {
    state.value = { toasts: [toast] }
    consoleHeightSignal.value = 40
    const { container } = render(<Toasts />)
    act(() => {
      consoleHeightSignal.value = 90
    })
    await vi.waitFor(() => expect((container.querySelector('.toast') as HTMLElement).style.bottom).toBe('90px'))
  })

  it('has a real dismiss button that works from the keyboard', () => {
    state.value = { toasts: [toast] }
    const { container } = render(<Toasts />)
    const button = container.querySelector('button')!
    expect(button.getAttribute('type')).toBe('button')
    expect(button.getAttribute('aria-label')).toBe('common.dismiss')
    fireEvent.click(button)
    expect(fns.dismissToast).toHaveBeenCalledWith('1')
  })

  it('holds a toast while the pointer or focus is on it', () => {
    state.value = { toasts: [toast] }
    const { container } = render(<Toasts />)
    const el = container.querySelector('.alert')!
    fireEvent.mouseEnter(el)
    expect(fns.pauseToast).toHaveBeenCalledWith('1')
    fireEvent.mouseLeave(el)
    expect(fns.resumeToast).toHaveBeenCalledWith('1')
    fns.pauseToast.mockClear()
    fireEvent.focusIn(el)
    expect(fns.pauseToast).toHaveBeenCalledWith('1')
    fireEvent.focusOut(el)
    expect(fns.resumeToast).toHaveBeenCalledTimes(2)
  })
})
