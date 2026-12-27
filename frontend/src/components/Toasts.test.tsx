// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/preact'

const state = vi.hoisted(() => ({
  value: { toasts: [] as { id: string; type: string; message: string }[], jobs: [] as unknown[], consoleOpen: false },
}))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ ...state.value, dismissToast: vi.fn() }) }))

import Toasts from './Toasts'

afterEach(cleanup)

const toast = { id: '1', type: 'success', message: 'wget installed' }

describe('Toasts', () => {
  it('is a polite live region that stays mounted so announcements are heard', () => {
    state.value = { toasts: [], jobs: [], consoleOpen: false }
    const { container } = render(<Toasts />)
    expect(container.querySelector('[aria-live="polite"]')).toBeTruthy()
  })

  it('marks errors as alerts', () => {
    state.value = { toasts: [{ ...toast, type: 'error' }], jobs: [], consoleOpen: false }
    const { container } = render(<Toasts />)
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('wget installed')
  })

  it.each([
    [[], false, '0px'],
    [[{}], false, '40px'],
    [[{}], true, '280px'],
  ])('sits above the job console (jobs %j, open %s)', (jobs, consoleOpen, bottom) => {
    state.value = { toasts: [toast], jobs, consoleOpen }
    const { container } = render(<Toasts />)
    expect((container.querySelector('.toast') as HTMLElement).style.bottom).toBe(bottom)
  })
})
