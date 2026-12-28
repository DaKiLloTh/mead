// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/preact'

const state = vi.hoisted(() => ({
  value: { toasts: [] as { id: string; type: string; message: string; explanation?: unknown }[] },
}))
const fns = vi.hoisted(() => ({ dismissToast: vi.fn(), pauseToast: vi.fn(), resumeToast: vi.fn() }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ ...state.value, ...fns }) }))

import Toasts from './Toasts'
import { consoleHeightSignal } from '../context/ConsoleHeightSignal'
import { chatEnabledSignal, panelOpenSignal } from '../context/AssistantChatSignal'
import { projectSetupSignal } from '../context/ProjectSetupSignal'
import { readFileSync } from 'node:fs'

afterEach(() => {
  cleanup()
  consoleHeightSignal.value = 0
  panelOpenSignal.value = false
  chatEnabledSignal.value = false
  projectSetupSignal.value = null
})

const toast = { id: '1', type: 'success', message: 'wget installed' }

const css = readFileSync('src/style.css', 'utf8')

describe('Toasts', () => {
  it('adds the plain reason under a failed job toast once it is known', () => {
    state.value = {
      toasts: [
        {
          id: 'e',
          type: 'error',
          message: 'Upgrade x failed',
          explanation: { kind: 'diskFull', summary: '', cause: '', nextStep: '' },
        },
      ],
    }
    const { container } = render(<Toasts />)
    expect(container.querySelector('[data-testid="toast-explanation"]')?.textContent).toBe(
      'failExplain.diskFull.summary'
    )
  })

  it('is one named region landmark that stays mounted, with a role on each toast', () => {
    state.value = { toasts: [] }
    const empty = render(<Toasts />)
    expect(empty.container.querySelectorAll('[role="region"][aria-label="toasts.label"]')).toHaveLength(1)
    cleanup()
    state.value = { toasts: [toast, { ...toast, id: '2', type: 'error' }] }
    const { container } = render(<Toasts />)
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1)
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1)
    expect(container.querySelector('[aria-live]')).toBeNull()
  })

  it('marks errors as alerts', () => {
    state.value = { toasts: [{ ...toast, type: 'error' }] }
    const { container } = render(<Toasts />)
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('wget installed')
  })

  it('shows at most three, newest on top, and counts the rest', () => {
    state.value = {
      toasts: ['a', 'b', 'c', 'd', 'e'].map((m, i) => ({ id: String(i), type: 'info', message: m })),
    }
    const { container } = render(<Toasts />)
    const texts = [...container.querySelectorAll('.alert')].map((el) => el.textContent)
    expect(texts).toEqual(['e', 'd', 'c'])
    expect(container.textContent).toContain('toasts.more')
  })

  it('shows no count when everything fits', () => {
    state.value = { toasts: [toast, { ...toast, id: '2' }, { ...toast, id: '3' }] }
    const { container } = render(<Toasts />)
    expect(container.querySelectorAll('.alert')).toHaveLength(3)
    expect(container.textContent).not.toContain('toasts.more')
  })

  it.each([
    ['chat on', () => ((chatEnabledSignal.value = true), (panelOpenSignal.value = true))],
    ['project setup', () => ((projectSetupSignal.value = { path: '/x' } as never), (panelOpenSignal.value = true))],
  ])('moves left of the Meadow panel when it is open (%s)', (_n, open) => {
    state.value = { toasts: [toast] }
    open()
    const { container } = render(<Toasts />)
    expect((container.querySelector('.toast') as HTMLElement).style.insetInlineEnd).toBe('24rem')
  })

  it('stays at the edge when the panel is closed or has nothing to show', () => {
    state.value = { toasts: [toast] }
    panelOpenSignal.value = true
    const { container } = render(<Toasts />)
    expect((container.querySelector('.toast') as HTMLElement).style.insetInlineEnd).toBe('0px')
  })

  it('only animates when motion is not reduced', () => {
    const rule = css.match(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.toast-card \{[^}]*animation/)
    expect(rule).toBeTruthy()
    expect(css.replace(/@media[^{]*\{[^{}]*\{[^}]*\}\s*\}/g, '')).not.toMatch(/\.toast-card\s*\{[^}]*animation/)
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

describe('Toasts flags', () => {
  it('shows install flags in the mono font so "--" is not drawn as one dash', () => {
    state.value = { toasts: [{ ...toast, message: 'Installed ripgrep-all (--build-from-source)' }] }
    const { container } = render(<Toasts />)
    expect(container.querySelector('code.font-mono')?.textContent).toBe('--build-from-source')
  })
})
